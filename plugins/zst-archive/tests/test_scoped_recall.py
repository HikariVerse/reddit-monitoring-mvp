from dataclasses import replace
from fixture_pkg import create_synthetic_package
import pytest

from zst_archive import query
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
