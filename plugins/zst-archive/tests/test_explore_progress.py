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
