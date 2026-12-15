import json
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest

from fixture_pkg import create_synthetic_package
from zst_archive import service
from zst_archive.analytics import PANEL_IDS

TOKEN = b"archive-fixture-token-" + b"f" * 32
EMPTY = {"query": "", "subreddits": [], "from": None, "to": None}


@pytest.fixture
def archive(tmp_path, monkeypatch):
    for month in ("2026-09", "2026-10"):
        create_synthetic_package(tmp_path, month)
    monkeypatch.setattr(service, "PAGE_SIZE", 2)
    return tmp_path


def test_query_scope_cursor_version_and_evidence(archive):
    def run(operation, data=None):
        return service.execute(archive, operation, data, TOKEN, {})

    catalog = run("archives")
    assert [month["month"] for month in catalog["months"]] == ["2026-09", "2026-10"]
    request = {
        "archiveId": catalog["archiveId"], "version": catalog["version"], "reference": "first",
        "scope": {**EMPTY, "months": ["2026-09", "2026-10"], "query": "coding", "subreddits": ["LocalLLaMA"]},
        "filters": EMPTY,
    }
    first = run("search", request)
    assert first["totalMatches"] is None and first["isTruncated"] and first["sampleSize"] == 2
    assert [(p["month"], p["doc_id"]) for p in first["posts"]] == [("2026-09", 3), ("2026-10", 3)]
    cursor = first["nextCursor"]
    second = run("search", {**request, "cursor": cursor})
    assert [(p["month"], p["doc_id"]) for p in second["posts"]] == [("2026-09", 1), ("2026-10", 1)]
    assert second["nextCursor"] is None
    for change in ({"reference": "second"}, {"filters": {**EMPTY, "query": "DuckDB"}}):
        with pytest.raises(service.ServiceError, match="cursor_invalid"):
            run("search", {**request, "cursor": cursor, **change})

    narrowed = {**request, "filters": {
        **EMPTY, "query": '"DuckDB benchmark"', "from": "2026-10-03T03:59:59Z",
        "to": "2026-10-03T04:00:01Z",
    }}
    assert run("preview", narrowed)["totalMatches"] == 2
    assert run("preview", {**narrowed, "filters": {**narrowed["filters"], "from": "2026-10-03T04:00:00.001Z"}})["totalMatches"] == 0
    assert run("search", {**request, "filters": {**EMPTY, "subreddits": ["programming"]}})["posts"] == []
    thread = run("evidence", {**request, "month": "2026-10", "docId": 1, "commentId": "reddit:comment:com202"})
    assert thread["archivedComments"] == 3 and thread["post"]["reported_comments"] == 18
    assert thread["comment"]["parent_key"] == "reddit:comment:com201"
    with pytest.raises(service.ServiceError, match="evidence_not_found"):
        run("evidence", {**request, "month": "2026-10", "docId": 2})
    with pytest.raises(service.ServiceError, match="archive_not_found"):
        run("preview", {**request, "archiveId": "../archive"})
    manifest = archive / "2026-10" / "manifest.json"
    data = json.loads(manifest.read_text())
    data["version_marker"] = "new"
    manifest.write_text(json.dumps(data))
    with pytest.raises(service.ServiceError, match="archive_version_changed"):
        run("search", request)


def test_catalog_rejects_empty_or_incomplete_package(tmp_path):
    root = tmp_path / "empty"
    root.mkdir()
    with pytest.raises(service.ServiceError, match="archive_empty"):
        service.execute(root, "archives", None, TOKEN, {})
    package = create_synthetic_package(root)
    (package / "corpus" / "posts.parquet").unlink()
    with pytest.raises(service.ServiceError, match="package_invalid"):
        service.execute(root, "archives", None, TOKEN, {})


def test_archive_ledger_uses_the_same_half_open_utc_days_for_both_populations(archive, monkeypatch):
    from zst_archive.analytics import _build_archive_ledger_meta, _ensure_core_path
    _ensure_core_path()
    from research import populations

    _, packages = service._catalog(archive)
    monkeypatch.setattr(populations, "parquet_thread_total", lambda *_: (
        ("2026-10", "2026-10-03", 9), ("2026-10", "2026-10-04", 20)))
    records = [{"date": "2026-10-03", "count": 2}, {"date": "2026-10-04", "count": 6}]
    args = dict(version="fixture-version", query="DuckDB", subreddits=(),
                from_iso="2026-10-03T08:00:00+08:00", to_iso="2026-10-04T08:00:00+08:00", seeds=("DuckDB",))
    meta, coverage = _build_archive_ledger_meta(packages[-1:], records, **args)
    assert coverage == {"2026-10-03": "complete"}
    assert meta["populations"]["archive"]["size"] == 9
    assert meta["populations"]["retrieval"]["size"] == 2
    assert _build_archive_ledger_meta(packages[-1:], records, **{**args, "to_iso": "2026-10-04T12:00:00Z"}) == ({}, {})
    old_meta, _ = _build_archive_ledger_meta(packages[-1:], records, **args, legacy_dates=True)
    assert old_meta["populations"]["archive"]["size"] == 29


def test_reddit_pool_merges_identity_without_summing_observations(archive):
    from zst_archive.analytics import _merge_reddit_documents, _parse_input_documents, analyze_archive_scope

    catalog, packages = service._catalog(archive)
    args = {"version": catalog["version"], "query": "DuckDB", "profile": "fast", "subreddits": (),
            "from_iso": None, "to_iso": None, "group_by": "group", "limit": 25, "duckdb_config": {},
            "include_comments": True, "scope_namespace": "fixture-owner", "accel_mode": "off"}
    selected = [pkg for pkg in packages if pkg.month == "2026-10"]
    archive_only = analyze_archive_scope(selected, **args, online_documents=[])
    assert archive_only["archiveRetrieved"] >= 2
    assert archive_only["onlineRetrieved"] == 0
    common = {"source_type": "reddit", "source_id": "pg:reddit", "dataset_id": "fixture",
              "created_utc": 1791000000, "observed_at": 1791100000, "text": "DuckDB short text"}
    online = [
        {**common, "kind": "post", "source_document_id": "t3_abc101", "document_id": "online-a",
         "engagement_channels": {"score": 31, "reported_comments": 4}},
        {**common, "kind": "comment", "source_document_id": "t1_abc101", "document_id": "online-b",
         "thread_id": "t3_abc101"},
        {**common, "kind": "post", "source_document_id": "t3_abc999", "document_id": "online-c"},
        {**common, "kind": "post", "source_document_id": "t3_abc998", "document_id": "online-d",
         "source_type": "x"},
    ]
    pooled = analyze_archive_scope(selected, **args, online_documents=online)
    assert pooled["onlineRetrieved"] == 3
    assert pooled["duplicateIdentities"] == 1
    assert pooled["candidateCount"] == archive_only["candidateCount"] + 2
    assert pooled["analyzedDocuments"] == archive_only["analyzedDocuments"] + 2
    assert pooled["studyId"] != archive_only["studyId"]
    from analysis_core import InputDocument

    original = InputDocument(source_id="archive", source_type="reddit_archive", dataset_id="fixture",
                             document_id="2026-10:1", canonical_id="reddit:post:abc101",
                             thread_id="reddit:post:abc101", kind="post", text="Archived text with more context.",
                             engagement_channels={"score": 120, "reported_comments": 18})
    post, comment, other = _merge_reddit_documents([original], _parse_input_documents(online, reddit_only=True))
    assert (post.canonical_id, comment.canonical_id, other.canonical_id) == (
        "reddit:post:abc101", "reddit:comment:abc101", "reddit:post:abc999")
    assert post.thread_id == comment.thread_id == "reddit:post:abc101"
    assert post.engagement_channels == {"score": 31, "reported_comments": 4}
    assert post.text == original.text


def test_catalog_refuses_paths_that_escape_root(tmp_path):
    external = create_synthetic_package(tmp_path)
    root = tmp_path / "archive"
    root.mkdir()
    try:
        (root / "2026-10").symlink_to(external, target_is_directory=True)
    except OSError:
        # A missing Windows symlink privilege does not change the traversal predicate.
        from zst_archive.packages import _load_single_package
        with pytest.raises(ValueError, match="escapes"):
            _load_single_package(external, root)
    else:
        with pytest.raises(service.ServiceError, match="package_invalid"):
            service.execute(root, "archives", None, TOKEN, {})


def test_http_auth_timeout_and_recovery(archive: Path):
    with service.ArchiveServer(("127.0.0.1", 0), archive, TOKEN, 0.001, 1, {}) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()

        def get(operation, token=None):
            headers = {"Authorization": "Bearer " + token.decode()} if token else {}
            with urlopen(Request(f"http://127.0.0.1:{server.server_port}/{operation}", headers=headers)) as result:
                return json.load(result)

        try:
            for token in (None, b"wrong"):
                for operation in ("health", "archives"):
                    with pytest.raises(HTTPError) as denied:
                        get(operation, token)
                    assert denied.value.code == 401
            health = get("health", TOKEN)
            assert health["status"] == "ok"
            analytics = health["analytics"]
            for key in ("available", "balancedReady", "potionModelReady"):
                assert isinstance(analytics[key], bool)
            assert analytics["panels"] == list(PANEL_IDS)
            runtime = analytics["v2Runtime"]
            assert isinstance(runtime, dict)
            if analytics["balancedReady"]:
                assert runtime["spacyEnReady"] is True
            if runtime:
                assert runtime["accelMode"] in {"off", "auto", "prefer_gpu"}
                for key in ("spacyEnReady", "gpuAvailable", "cudaProviderAvailable", "v2SentimentReady"):
                    assert isinstance(runtime[key], bool)
                assert runtime["v2SentimentDevice"] in {"none", "cpu", "gpu"}
                if runtime["v2SentimentDevice"] == "gpu":
                    assert runtime["v2SentimentReady"] and runtime["gpuAvailable"] and runtime["cudaProviderAvailable"]
            with pytest.raises(HTTPError) as expired:
                get("archives", TOKEN)
            assert expired.value.code == 503
            assert json.load(expired.value)["code"] == "query_timeout"
            server.timeout = 10
            assert get("archives", TOKEN)["archiveId"] == service.ARCHIVE_ID
        finally:
            server.shutdown()
            thread.join()


def test_http_analytics_cache_hits_do_not_require_a_free_heavy_slot(archive, monkeypatch):
    from zst_archive import analytics
    monkeypatch.setattr(analytics, "_get_encoder", lambda: None)
    with service.ArchiveServer(("127.0.0.1", 0), archive, TOKEN, 10, 1, {"threads":"2"}) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()

        def analyze(scope):
            payload = {"query":'"coding agent"', "scopeNamespace":scope, "useV2Sentiment":False,
                       "panels":["P01","P02"], "admissionVersion":5, "windowVersion":2,
                       "researchContext":{"query":"coding agent","rolesVersion":2}}
            request = Request(f"http://127.0.0.1:{server.server_port}/analyze/archive",
                              headers={"Authorization":"Bearer "+TOKEN.decode()}, data=json.dumps(payload).encode())
            with urlopen(request, timeout=20) as response:
                return json.load(response)

        try:
            result = analyze("http-one")
            assert result["windowVersion"] == 2 and result["matchedPosts"] > 0
            with server.slots:
                assert analyze("http-one")["studyId"] == result["studyId"]
                with pytest.raises(HTTPError) as busy:
                    analyze("http-two")
                assert busy.value.code == 503 and json.load(busy.value)["code"] == "archive_busy"
            assert analyze("http-two")["studyId"] != result["studyId"]
            assert not analytics._ANALYSES
        finally:
            server.shutdown()
            thread.join()
