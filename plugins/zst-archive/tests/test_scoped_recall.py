from dataclasses import replace
from hashlib import sha256
from fixture_pkg import create_synthetic_package
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from zst_archive import post_lookup, query
from zst_archive.packages import discover_packages


def test_scope_before_budget_and_selection_isolation(tmp_path, monkeypatch):
    create_synthetic_package(tmp_path)
    packages = discover_packages(tmp_path)
    monkeypatch.setattr(query, "MAX_TOTAL_RECALL", 1)
    monkeypatch.setenv("ARCHIVE_POST_LOOKUP", str(tmp_path))
    spec = query.QuerySpec(query="coding", include_comments=False)
    with pytest.raises(ValueError, match="Total FTS recall"):
        query.select_archive_for_analysis(packages, spec)
    narrow = replace(spec, from_iso="2026-10-03T03:59:59Z", to_iso="2026-10-03T04:00:01Z")
    original = query.select_archive_for_analysis(packages, narrow)
    assert [p["doc_id"] for p in original.posts] == [1]
    original.posts.clear()
    original.stats.clear()
    assert query.select_archive_for_analysis(packages, narrow).stats["totalMatched"] == 1
    assert query.select_archive_for_analysis(packages, replace(narrow, subreddits=("other",))).posts == []



def test_mixed_or_does_not_remove_plain_matches_from_indexed_comments(tmp_path):
    create_synthetic_package(tmp_path)
    packages = discover_packages(tmp_path)
    def ids(text, **kwargs):
        req = query.QuerySpec(query=text, include_comments=False, **kwargs)
        result = query.select_archive_for_analysis(packages, req)
        return {p["doc_id"] for p in result.posts}
    assert ids("throughput") == {1}
    text = 'throughput OR "invalid base36"'
    assert ids(text) == {1, 3}
    assert ids(text, scopes=("title",)) == {3}
    assert ids(text, subreddits=("other",)) == set()
    assert ids('throughput AND "invalid base36"') == set()
    assert ids('(' + text + ') AND NOT benchmark') == {3}
    assert query.discover_archive_fast(packages, version="test", query=text,
                                       verify_exact=True)["matchedThreads"] == 2


def test_discovery_lookup_reuses_verified_rows_and_keeps_plain_or(tmp_path, monkeypatch):
    create_synthetic_package(tmp_path)
    pkg, = discover_packages(tmp_path)
    rows = pq.read_table(pkg.posts_parquet)
    # Production indexes address densely numbered records. Leave FTS ids 1..3 unchanged.
    zero = dict(rows.to_pylist()[0], doc_id=0, title="", body="")
    pq.write_table(pa.concat_tables([pa.Table.from_pylist([zero], schema=rows.schema), rows]), pkg.posts_parquet)
    pkg.manifest["files"] = {"corpus/posts.parquet": {
        "bytes": pkg.posts_parquet.stat().st_size, "sha256": sha256(pkg.posts_parquet.read_bytes()).hexdigest()}}
    post_lookup.build(pkg, tmp_path)
    original = post_lookup.fetch
    reads = []

    def spy(packages, keys, *args, **kwargs):
        reads.append(keys)
        return original(packages, keys, *args, **kwargs)

    def discover(text, **kwargs):
        result = query.discover_archive_fast([pkg], version="test", query=text, **kwargs)
        del result["elapsedMs"]
        return result

    monkeypatch.setattr(post_lookup, "fetch", spy)
    cases = [
        ('"coding agent"', dict(verify_exact=True)),
        ('"coding agent"', dict(sample_limit=1)),
        ('throughput OR "invalid base36"', dict(verify_exact=True)),
        ('coding AND NOT "invalid base36"', dict(verify_exact=True)),
        ('"coding agent"', dict(verify_exact=True, from_iso="2026-10-04T00:00:00Z", subreddits=("LocalLLama",))),
        ('"coding agent"', dict(verify_exact=True, include_samples=False, include_comments_count=False)),
        ('unrelated', dict(sample_limit=20)),
    ]
    monkeypatch.delenv("ARCHIVE_POST_LOOKUP", raising=False)
    baseline = [discover(text, **opts) for text, opts in cases]
    assert [r["matchedThreads"] for r in baseline] == [2, 2, 2, 1, 1, 2, 1]
    assert baseline[2]["associatedComments"] > 0
    assert len(baseline[-1]["samples"][0]["snippet"]) == 320
    monkeypatch.setenv("ARCHIVE_POST_LOOKUP", str(tmp_path))
    for (text, opts), expected in zip(cases, baseline, strict=True):
        reads.clear()
        assert discover(text, **opts) == expected
        if text == '"coding agent"' and opts.get("verify_exact"):
            assert len(reads) == 1  # Don't read sample text a second time.
    for stale in (False, True):
        index = post_lookup._filename(tmp_path, post_lookup._identity(pkg))
        if stale:
            index.unlink()
        else:
            index.write_bytes(b"bad arrow")
        assert discover(cases[0][0], **cases[0][1]) == baseline[0]


def test_selection_progress_counts_cache_hits_and_zero_results(tmp_path, monkeypatch):
    create_synthetic_package(tmp_path)
    packages = discover_packages(tmp_path)
    spec = query.QuerySpec(query='"coding agent"', limit=1, include_comments=True)
    progress = []

    def select(request):
        progress.clear()
        return query.select_archive_for_analysis(
            packages, request, progress=lambda stage, count: progress.append((stage, count)))

    monkeypatch.setenv("ARCHIVE_POST_LOOKUP", str(tmp_path))
    result = select(spec)
    assert progress == [("recall", None), ("recalled", 2), ("verify", 2), ("daily", 2),
                        ("sample", 2), ("posts", 1), ("comments", 1), ("selected", 1)]
    assert select(spec) == result
    assert progress == [("selected", 1)]
    monkeypatch.delenv("ARCHIVE_POST_LOOKUP")
    assert not select(replace(spec, query="skatinvisible")).posts
    assert progress == [("recall", None), ("recalled", 0), ("selected", 0)]
    assert len(select(replace(spec, query="coding", include_comments=False)).posts) == 1
    assert progress == [("recall", None), ("recalled", 2), ("daily", 2),
                        ("sample", 2), ("posts", 1), ("selected", 1)]
