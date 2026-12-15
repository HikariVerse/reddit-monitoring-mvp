"""Worker-side milestones from actual archive/online pipelines, without external models."""

from collections import OrderedDict

import pytest

from fixture_pkg import create_synthetic_package
from zst_archive import analytics, query
from zst_archive.packages import discover_packages


@pytest.fixture
def events(monkeypatch):
    for name in ("_RESULT_CACHE", "_STUDY_CACHE", "_PROGRESS_CACHE"):
        monkeypatch.setattr(analytics, name, OrderedDict())
    monkeypatch.delenv("ARCHIVE_POST_LOOKUP", raising=False)
    monkeypatch.setattr(analytics, "_get_encoder", lambda: None)
    observed = []
    original = analytics._update_progress

    def capture(run_id, **fields):
        original(run_id, **fields)
        if run_id:
            observed.append(analytics.get_analysis_progress(run_id))

    monkeypatch.setattr(analytics, "_update_progress", capture)
    return observed


def test_real_fts_phrase_filter_and_quota_keep_three_separate_counts(tmp_path, events):
    create_synthetic_package(tmp_path)
    spec = query.QuerySpec(query='"coding agent" OR (unrelated AND NOT "unrelated")',
                           limit=1, include_comments=False)
    result = query.select_archive_for_analysis(
        discover_packages(tmp_path), spec,
        progress=lambda stage, n: analytics._archive_progress("scope", stage, n))
    assert (result.stats["ftsCandidates"], result.stats["totalMatched"], len(result.posts)) == (3, 2, 1)
    assert [row["activity"] for row in events] == [
        "recall", "recalled", "verify", "daily", "sample", "posts", "selected"]
    assert "archiveMatches" not in events[3] and "selectedPosts" not in events[4]
    last = events[-1]
    assert (last["archiveCandidates"], last["archiveMatches"], last["selectedPosts"]) == (3, 2, 1)
    assert last["rawDocuments"] is None and last["analyzedDocuments"] is None
    assert analytics.get_analysis_progress("other-run") is None


def assert_worker_stages(events, result):
    assert [event["percent"] for event in events] == sorted(event["percent"] for event in events)
    assert all(event["percent"] < 100 for event in events[:-1])
    activities = [event["activity"] for event in events]
    assert activities.index("normalizing") < activities.index("admission") < activities.index("dedupe")
    panels = [p["panel_id"] for p in result["panels"]]
    started = [event for event in events if event["currentPanel"]]
    assert [event["currentPanel"] for event in started] == panels
    for index, event in enumerate(started):
        assert event["completedPanels"] == panels[:index]
        assert event["totalPanels"] == len(panels)
    assert events[-2]["stage"] == "finalizing" and events[-2]["completedPanels"] == panels
    assert events[-1]["stage"] == "completed" and events[-1]["percent"] == 100
    assert events[-1]["analyzedDocuments"] == result["analyzedDocuments"]


def test_archive_selection_ingestion_panels_and_cached_attempt_are_observable(tmp_path, events):
    create_synthetic_package(tmp_path)
    packages = discover_packages(tmp_path)
    options = dict(version="progress-v1", query="DuckDB", profile="fast", subreddits=(),
                   from_iso=None, to_iso=None, group_by="group", limit=25, duckdb_config={"threads": "2"},
                   include_comments=True, online_documents=[], scope_namespace="fixture",
                   accel_mode="off", use_v2_sentiment=False)
    result = analytics.analyze_archive_scope(packages, **options, run_id="first-run")
    assert_worker_stages(events, result)
    stages = [event["activity"] for event in events]
    assert stages.index("posts") < stages.index("comments") < stages.index("selected") < stages.index("admission")
    assert events[-1]["archiveMatches"] == result["archiveMatchedPosts"] == 1
    assert events[-1]["selectedPosts"] == 1 < events[-1]["rawDocuments"]
    assert events[-1]["rawDocuments"] == result["archiveRetrieved"]
    events.clear()
    cached = analytics.analyze_archive_scope(packages, **options, run_id="cached-run")
    assert cached["studyId"] == result["studyId"]
    assert len(events) == 1
    assert events[0]["runId"] == "cached-run" and events[0]["cached"] and events[0]["percent"] == 100
    assert "cached" not in analytics.get_analysis_progress("first-run")

    events.clear()
    focused = analytics.analyze_archive_scope(packages, **{**options, "scope_namespace": "events"},
        run_id="events-run", requested_panels=["P01", "P02", "P07", "P08"])
    assert [p["panel_id"] for p in focused["panels"]] == ["P01", "P02", "P07", "P08"]
    assert focused["studyId"] != result["studyId"]
    assert focused["analyzedDocuments"] == result["analyzedDocuments"]
    assert_worker_stages(events, focused)
    assert analytics.analyze_archive_scope(packages, **options)["studyId"] == result["studyId"]


def test_online_docs_report_the_requested_panels_without_archive_counts(events):
    payload = {
        "runId": "news-run", "dataVersion": "web-snapshot", "useV2Sentiment": False, "accelMode": "off",
        "documents": [{"document_id": "web-id", "source_id": "web", "source_type": "web", "kind": "article",
                       "dataset_id": "sample", "created_utc": 1791000000,
                       "text": "A local retailer released a new return policy for online purchases."}],
        "panels": ["P01", "P02"],
    }
    result = analytics.analyze_documents_payload(payload)
    assert_worker_stages(events, result)
    assert events[-1]["completedPanels"] == payload["panels"]
    assert all("archiveCandidates" not in row and "selectedPosts" not in row for row in events)
    events.clear()
    payload.pop("runId")
    analytics.analyze_documents_payload(payload)
    assert not events


def test_disconnect_skips_remaining_panels_and_does_not_cache_incomplete_result(events):
    def disconnected():
        if any(row["currentPanel"] == "P01" for row in events):
            raise ConnectionAbortedError

    payload = {
        "runId": "cancel", "dataVersion": "cancel-snapshot", "useV2Sentiment": False, "accelMode": "off",
        "documents": [{"document_id": "web-id", "source_id": "web", "source_type": "web", "kind": "article",
                       "dataset_id": "sample", "created_utc": 1791000000,
                       "text": "A local retailer released a new return policy for online purchases."}],
        "panels": ["P01", "P02"],
    }
    with pytest.raises(ConnectionAbortedError):
        analytics.analyze_documents_payload(payload, check_client=disconnected)
    assert not analytics._RESULT_CACHE and not analytics._STUDY_CACHE
    assert not any(row["currentPanel"] == "P02" for row in events)
    assert len(analytics.analyze_documents_payload(payload)["panels"]) == 2


@pytest.mark.parametrize("drop", ["leader", "follower", None])
def test_concurrent_snapshot_coalesces_without_tying_up_cpu_slots(monkeypatch, events, drop):
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from contextlib import contextmanager

    payload = {"documents":[{"document_id":"d","text":"An independent service test article."}],
               "panels":["P01"], "useV2Sentiment":False, "dataVersion":"snapshot"}
    seen = []
    waiting = threading.Event()
    started = threading.Event()
    proceed = threading.Event()
    active = threading.BoundedSemaphore(1)
    update = analytics._update_progress

    def progress(run_id, **fields):
        update(run_id, **fields)
        if run_id == "second" and fields.get("percent") == 5:
            waiting.set()

    monkeypatch.setattr(analytics, "_update_progress", progress)

    @contextmanager
    def slot():
        assert active.acquire(blocking=False)
        try:
            seen.append("started")
            started.set()
            assert proceed.wait(5)
            if drop == "leader" and len(seen) == 1:
                raise ConnectionAbortedError
            yield
        finally:
            active.release()

    def check():
        if waiting.is_set() and drop == "follower":
            raise ConnectionAbortedError

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(analytics.analyze_documents_payload, {**payload, "runId":"first"}, acquire_slot=slot)
        assert started.wait(5)
        second = pool.submit(analytics.analyze_documents_payload, {**payload, "runId":"second"},
                             acquire_slot=slot, check_client=check)
        assert waiting.wait(5)
        if drop == "follower":
            with pytest.raises(ConnectionAbortedError):
                second.result(4)
        proceed.set()
        if drop == "leader":
            with pytest.raises(ConnectionAbortedError):
                first.result(4)
            result = second.result(4)
        else:
            result = first.result(4)
            if not drop:
                assert second.result(4)["studyId"] == result["studyId"]
                assert analytics.get_analysis_progress("second")["cached"]
    with active:
        assert analytics.analyze_documents_payload(payload, acquire_slot=slot)["studyId"] == result["studyId"]
    assert len(seen) == (2 if drop == "leader" else 1)
    assert not analytics._ANALYSES


def test_eviction_and_full_document_identity(monkeypatch, events):
    monkeypatch.setattr(analytics, "MAX_STUDY_CACHE", 1)
    item = {"document_id":"row","text":"reading "*1000+"first","source_id":"source-a"}
    payload = {"documents":[item],"panels":["P01"],"dataVersion":"same","useV2Sentiment":False}
    original = analytics.analyze_documents_payload(payload)
    for changed in ({"text":"reading "*1000+"second"}, {"source_id":"source-b"}, {"title":"different title"}):
        current = analytics.analyze_documents_payload({**payload,"documents":[{**item, **changed}]})
        assert current["studyId"] != original["studyId"]
        assert analytics._load_cached_study(original["studyId"]) is None
        assert [v["studyId"] for v in analytics._RESULT_CACHE.values()] == [current["studyId"]]
    assert analytics.analyze_documents_payload(payload)["studyId"] == original["studyId"]


def test_fast_fingerprints_are_bit_identical_and_cancellable(events):
    import random
    analytics._ensure_core_path()
    from research import features
    import textproc

    rng = random.Random(123)
    terms = ["明明", "Good", "NOT", "café", "多次", "app", "x", "USB-C", "190", "unverified"]
    documents = ["", "AB cd", "ab ab CD", "花", "123 124", "中文 中文 ABC", "🙂", "go "*8192]
    documents += [" ".join(rng.choices(terms, k=i)) for i in range(256)]
    reference = [textproc.simhash([w.lower() for w in features.RE_WORD_LIGHT.findall(t)]) for t in documents]
    assert features._simhashes(documents) == reference
    def abort():
        raise ConnectionAbortedError
    with pytest.raises(ConnectionAbortedError):
        features._simhashes(documents, abort)


def test_study_cache_is_bounded_even_when_comments_expand_a_sample(events, monkeypatch):
    monkeypatch.setattr(analytics, "MAX_CACHED_ROWS", 3)
    monkeypatch.setattr(analytics, "MAX_STUDY_CACHE", 4)
    for length in (1, 2, 5):
        data = {"documents":[{"document_id":str(i), "text":"Independent review "+str(i)} for i in range(length)],
                "panels":["P01"], "useV2Sentiment":False}
        last = analytics.analyze_documents_payload(data)
        assert len(analytics._STUDY_CACHE) == (2 if length == 2 else 1)
    assert list(analytics._STUDY_CACHE) == [last["studyId"]]
    assert len(analytics._RESULT_CACHE) == 1


@pytest.mark.parametrize("include", [False, True])
def test_verified_row_reuse_matches_original_scan(tmp_path, events, monkeypatch, include):
    create_synthetic_package(tmp_path)
    packages = discover_packages(tmp_path)
    requests = [query.QuerySpec(query=text, include_comments=include, limit=limit)
                for text in ('"coding agent"', 'throughput OR "invalid base36"', 'coding AND NOT "throughput"')
                for limit in (1, 25)]
    rows = [query.select_archive_for_analysis(packages, request) for request in requests]
    monkeypatch.setattr(query, "_VERIFIED_POST_REUSE_LIMIT", 0)
    for expected, request in zip(rows, requests):
        assert query.select_archive_for_analysis(packages, request) == expected
