import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Config, Filters, InputDocument, Study
from analysis_core.semantic import passages


def evaluate(seed, lines):
    docs = [InputDocument("web", "web", "data", str(i), text, thread_id=thread,
                          created_utc=1785628800 + day * 86400 if day is not None else None)
            for i, (text, thread, day) in enumerate(lines)]
    study = Study.ingest(docs, data_version="test", config=Config(
        admission_version=5, seeds=(seed,), identity_only=True, use_v2_sentiment=False),
        admission_context={"query": seed, "width": "exact", "commerceVersion": 2, "targetFactsVersion": 2})
    assert len(study.core) == len(lines)
    groups = passages(study, "OD06", list(study.core), Filters())[2]["resolution_groups"]
    for row in groups:
        evidence = study.resolve_evidence(row["evidence_ref"])
        assert evidence["total"] == row["documents"]
        for item in evidence["items"]:
            hit, = item["claim"]["matches"]
            assert hit["raw"] == item["focus"][hit["start"]:hit["end"]]
            assert hit["status"] == row["status"] and hit["method"] == row["method"]
            assert not hit["cost"] or hit["cost"] in hit["raw"]
    return {row["status"]: row for row in groups}


def test_shoes_distinguish_persistent_attempts_resolutions_and_requests():
    rows = evaluate("running shoes", [
        ("I tried new lacing for my running shoes and spent USD 18 but still have blisters.", "a", 0),
        ("I tried alternate lacing in my running shoes and spent USD 23 but still get blisters.", "b", 7),
        ("I tried looser lacing for my running shoes and the blisters stopped.", "c", 10),
        ("Should I try new lacing for my running shoes to avoid blisters?", "d", 10),
        ("I tried different socks for my running shoes to prevent blisters.", "e", 11),
    ])
    assert set(rows) == {"unresolved", "resolved", "unknown", "question"}
    assert rows["unresolved"]["repeated"] and rows["unresolved"]["dated_threads"] == 2
    assert rows["unresolved"]["cost_example"] in ("spent USD 18", "spent USD 23")
    assert rows["resolved"]["method"] == rows["unresolved"]["method"] == "调整系带"
    assert not rows["question"]["method"]


def test_earbuds_same_thread_missing_dates_and_mixed_outcomes_are_not_confirmed_repetition():
    rows = evaluate("earbuds", [
        ("I reset my earbuds and spent 20 minutes but they still disconnect.", "a", 0),
        ("I reset both earbuds and spent 30 minutes but they still disconnect.", "a", 8),
        ("I reset my wireless earbuds and spent 10 minutes but they still disconnect.", "", 14),
        ("I reset the earbuds and spent 40 minutes but they still disconnect.", "b", None),
        ("I reset my earbuds and it worked but they still disconnect.", "d", 15),
    ])
    assert rows["mixed"]["documents"] == 1
    connectivity = rows["unresolved"]
    assert connectivity["documents"] == 4 and connectivity["dated_threads"] == 1
    assert connectivity["known_threads"] == 2 and connectivity["missing_thread_documents"] == 1
    assert not connectivity["repeated"]


def test_plans_neutral_usage_unrelated_and_unsupported_joins_do_not_establish_a_failure():
    assert not evaluate("earbuds", [
        ("If I reset my earbuds they might still disconnect.", "a", 0),
        ("I used my charging cable for my earbuds and it worked.", "b", 1),
        ("I reset the earbuds. My phone still disconnects.", "c", 2),
        ("I reset my earbuds and still no issues with disconnects.", "d", 3),
        ("My earbuds work great with the updated firmware.", "e", 4),
        ("I reset my earbuds and still have no issues with disconnects.", "f", 5),
    ])


def test_no_inferred_spend_and_no_persistence_under_seven_days():
    rows = evaluate("earbuds", [
        ("I reset my earbuds and never spent USD 75 but they still disconnect.", "one", 0),
        ("I reset the earbuds but they still disconnect while walking.", "two", 6),
    ])
    group = rows["unresolved"]
    assert group["documents"] == 2 and group["dated_threads"] == 2
    assert not group["repeated"] and group["cost_example"] is None
