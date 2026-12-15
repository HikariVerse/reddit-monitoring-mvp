import json
import os
import sys
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Study, InputDocument, Config
from zst_archive import service, analytics

SENTENCE = "After three months of running I noticed the sole was starting to show wear on both shoes."


def group(monkeypatch, left, right):
    studies = {}
    refs = []
    for platform, docs in (("reddit", left), ("x", right)):
        study = Study.ingest([InputDocument(platform, platform, "local", str(i), text, thread_id=str(i))
                              for i, text in enumerate(docs)], data_version=platform,
                             config=Config(identity_only=True, admission_version=5))
        studies[study.id] = study
        ref = study.evidence(list(range(len(docs))))
        refs.append({"studyId": study.id, "evidenceId": ref["id"], "total": len(docs)})
    monkeypatch.setattr(analytics, "_load_cached_study", studies.get)
    return {"groups": [refs]}


def test_reposts_in_other_threads_do_not_inflate_independent_support(monkeypatch):
    body = group(monkeypatch, [SENTENCE, "RT @alias: " + SENTENCE],
                 ["I liked the running shoes on trails.", "This model was very reliable in the rain."])
    result = analytics.compare_study_sources(body)["groups"][0]
    assert result["checked"] == [2, 2] and result["complete"]
    assert result["threads"] == [1, 2] and result["exact"] == 0


def test_overlap_link_exact_and_quote(monkeypatch):
    body = group(monkeypatch, [SENTENCE, "Broken link https://twitter.com/user/status/123"],
                 ["> "+SENTENCE, "Another text https://x.com/other/status/123?x=1", SENTENCE+" I agree entirely."])
    result = analytics.compare_study_sources(body)
    assert result == {"method": "cross_source_v1", "groups": [{
        "exact": 1, "linked": 1, "near": 1, "checked": [2, 3], "threads": [2, 3], "complete": True}]}
    body["groups"][0][1]["evidenceId"] = "expired"
    assert analytics.compare_study_sources(body)["groups"][0]["checked"] == [2, 0]
    assert not analytics.compare_study_sources(body)["groups"][0]["complete"]


def test_bounded_incomplete_duplicate_study(monkeypatch):
    body = group(monkeypatch, [f"battery testing at {i} miles" for i in range(60)], [SENTENCE])
    result = analytics.compare_study_sources(body)["groups"][0]
    assert not result["complete"] and result["checked"] == [40, 1]
    body["groups"][0][1] = body["groups"][0][0]
    with pytest.raises(ValueError):
        analytics.compare_study_sources(body)


def test_private_service_roundtrip(tmp_path, monkeypatch):
    token = os.urandom(32).hex()
    body = group(monkeypatch, [SENTENCE], ["The upper is wide and the next size feels good."])
    with service.ArchiveServer(("127.0.0.1", 0), tmp_path, token.encode(), 5, 1, {}) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            url = "http://127.0.0.1:%s/analyze/overlap" % server.server_port
            data = json.dumps(body).encode()
            with pytest.raises(HTTPError) as failure:
                urlopen(Request(url, data=data), timeout=5)
            assert failure.value.code in (401, 403)
            request = Request(url, data=data, headers={"Authorization":"Bearer "+token, "Content-Type":"application/json"})
            with urlopen(request, timeout=5) as response:
                result = json.load(response)
                assert result["groups"][0] == {"complete":True, "checked":[1,1], "threads":[1,1],
                                                "exact":0, "linked":0, "near":0}
        finally:
            server.shutdown()
            thread.join()
