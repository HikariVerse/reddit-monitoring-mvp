from dataclasses import replace
from hashlib import sha256
import os

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from fixture_pkg import create_synthetic_package
from zst_archive import analytics, comment_lookup, post_lookup, query
from zst_archive.packages import discover_packages


def _fixture(tmp_path):
    create_synthetic_package(tmp_path)
    pkg, = discover_packages(tmp_path)
    posts = pq.read_table(pkg.posts_parquet)
    # Sparse post lookups require dense IDs; adding a non-matching zero does not change FTS references.
    dummy = dict(posts.to_pylist()[0], doc_id=0, title="", body="")
    pq.write_table(pa.concat_tables([pa.Table.from_pylist([dummy], schema=posts.schema), posts]), pkg.posts_parquet)
    comments = pq.read_table(pkg.comments_parquet)
    rows = comments.to_pylist()
    rows += [dict(rows[0], comment_id="add-%05d" % i, body="late special" if i==1141 else "ordinary",
                  score=i, post_doc_id=1) for i in range(1142)]
    pq.write_table(pa.Table.from_pylist(sorted(rows,key=lambda r:r["post_doc_id"]),schema=comments.schema),pkg.comments_parquet)
    files = {}
    for path in (pkg.posts_parquet,pkg.comments_parquet):
        files["corpus/"+path.name] = {"sha256":sha256(path.read_bytes()).hexdigest(),"bytes":path.stat().st_size}
    pkg.manifest["files"] = files
    post_lookup.build(pkg,tmp_path)
    comment_lookup.build(pkg,tmp_path)
    return pkg


def test_sparse_checks_and_ranked_replies_preserve_every_row(tmp_path, monkeypatch):
    pkg = _fixture(tmp_path)
    monkeypatch.delenv("ARCHIVE_POST_LOOKUP",raising=False)
    requests = [query.QuerySpec(query=t, include_comments=include, max_comments_per_post=5)
                for t in ("coding", '"coding"', 'throughput OR "invalid base36"', 'coding AND NOT "throughput"')
                for include in (True,False)]
    baseline = [query.select_archive_for_analysis([pkg], req) for req in requests]
    monkeypatch.setenv("ARCHIVE_POST_LOOKUP",str(tmp_path))
    assert len(comment_lookup.fetch({pkg.month:pkg},{pkg.month:[1]},2)) >= 1142
    assert comment_lookup.fetch({pkg.month:pkg},{pkg.month:[5000]},2).num_rows == 0
    for req,expected in zip(requests,baseline):
        actual = query.select_archive_for_analysis([pkg],req)
        assert actual == expected
        actual.comments.clear()
        assert query.select_archive_for_analysis([pkg],req) == expected
    # A new comments file timestamp invalidates the selection cache even with immutable FTS.
    count = len(query._SELECTIONS)
    stamp = pkg.comments_parquet.stat().st_mtime + 5
    os.utime(pkg.comments_parquet, (stamp,stamp))
    assert query.select_archive_for_analysis([pkg],requests[0]) == baseline[0]
    assert len(query._SELECTIONS) == min(count + 1,16)
    index = comment_lookup._filename(tmp_path,comment_lookup._identity(pkg))
    index.write_bytes(b"invalid")
    assert query._select_for_analysis([pkg],requests[0])==baseline[0]
    with pytest.raises(ValueError,match="checksum"):
        bad = replace(pkg,manifest={"files":{"corpus/comments.parquet":{"bytes":pkg.comments_parquet.stat().st_size,"sha256":"0"*64}}})
        comment_lookup.build(bad,tmp_path)


def test_trial_uses_exact_selection_or_requested_model_evidence():
    class Study:
        core = [0, 1, 2, 3]
        _evidence = {"ask": ([0, 1],), "width": ([2],), "wear": ([3],)}

        def run(self, metric):
            if metric == "PR02":
                return {"state": "ready", "data": {"selection_conditions": {
                    "method": "selection_conditions_v1", "total": 2, "evidence_ref": {"id": "ask", "member_count": 2}}}}
            assert metric == "MI19"
            return {"state": "ready", "data": {"feedback": [
                dict(attribute=name, brand="A", model=model, polarity="negative",
                     evidence_ref={"id": ref, "member_count": 1})
                for name, model, ref in (("鞋楦与宽度", "2", "width"), ("鞋楦与宽度", None, "missing"), ("耐用与磨损", "2", "wear"))
            ]}}

    study = Study()
    assert analytics._trial_target_indices(study, "selection") == {0, 1}
    assert analytics._trial_target_indices(study, "feedback", ["鞋楦与宽度"]) == {2}
    assert analytics._trial_target_indices(study, "feedback", ["音质表现"]) == set()
    assert analytics._trial_target_indices(study, "feedback") == {2, 3}


def test_trial_admission_does_not_run_panels_or_change_snapshot(monkeypatch):
    data = {"documents":[dict(source_id="local",source_type="web",dataset_id="db",document_id=str(i),
                               text=text,thread_id=str(i//2)) for i,text in enumerate([
        "The running shoes in my regular size felt comfortable on long runs.",
        "The running shoes in my regular size felt comfortable on long runs.",
        "I bought running shoes yesterday after a lot of research on trainers."])],
        "dataVersion":"trial-v1","seeds":["running shoes"],"identityOnly":True,"admissionVersion":5,
        "researchContext":{"query":"running shoes","rolesVersion":2,"anchors":["running shoes"]}}
    monkeypatch.setattr(analytics,"_get_encoder",lambda:None)
    def forbid(*args,**kw):
        pytest.fail("Trial must not compute panels or save a study")
    warm = analytics.analyze_documents_payload(data)
    monkeypatch.setattr(analytics,"_run_panels",forbid)
    monkeypatch.setattr(analytics,"_cache_study",forbid)
    original = list(analytics._RESULT_CACHE)
    for query in ("trainers","run","regular size"):
        trial = analytics.analyze_documents_payload(dict(data,trialTerm=query))
        core = [m for m in trial["members"] if m[1]=="core"]
        assert len(core) == warm["analyzedDocuments"] == 3
        assert sum(m[4] for m in core) == {"trainers":1,"run":0,"regular size":2}[query]
        assert len(set(m[0] for m in core))==3 and len(set(m[3] for m in core))==2
        assert "shoes" not in str(trial)
    uncached = analytics.analyze_documents_payload(dict(data,dataVersion="trial-fresh",trialTerm="size"))
    assert uncached["members"] == trial["members"]
    assert list(analytics._RESULT_CACHE) == original
