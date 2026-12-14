import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Config, InputDocument, Study


def analyze(texts, plan=True, detailed=False):
    docs = [InputDocument("web", "web", "data", str(i), text, thread_id=str(i//2))
            for i, text in enumerate(texts)]
    context = {"query": "running shoes", "width": "exact", "rolesVersion": 2}
    if plan:
        context["conditionPlan"] = "selection_conditions_v1"
    if detailed:
        context["targetFactsVersion"] = 2
    study = Study.ingest(docs, data_version="fixture", config=Config(
        admission_version=5, identity_only=True, seeds=("running shoes",), use_v2_sentiment=False),
        admission_context=context)
    assert len(study.core) == len(texts)
    return study, study.run("PR02")["data"]


def test_condition_members_are_distinct_and_return_exact_spans():
    texts = ["Suggest running shoes for wide feet, extra wide please!",
             "Running shoes recommendations? My old pair was too narrow.",
             "👟 Which running shoes should I buy for wide feet?"]
    s, data = analyze(texts)
    old, baseline = analyze(texts, False)
    assert old.id != s.id and baseline["documents"] == data["documents"]
    assert "selection_conditions" not in baseline
    plan = data["selection_conditions"]
    assert plan == s.run("PR03")["data"]["selection_conditions"]
    assert plan["total"] == 3
    row = next(r for r in plan["rows"] if r["attribute"] == "鞋楦与宽度")
    assert (row["documents"], row["direct"], row["threads"], row["direct_threads"]) == (3, 2, 2, 2)
    same = s.resolve_evidence(row["direct_ref"])
    assert same["total"] == 2
    for item in same["items"]:
        f = item["claim"]["matches"][0]
        assert f["direct"] and f["request_start"] <= f["start"] < f["end"] <= f["request_end"]
        assert item["focus"][f["start"]:f["end"]] == f["raw"]
    assert sum(not i["claim"]["matches"][0]["direct"]
               for i in s.resolve_evidence(row["evidence_ref"])["items"]) == 1


def test_advice_negation_and_unrelated_width_are_not_minimum_conditions():
    _, data = analyze(["My running shoes recommendations for wide feet.",
                       "No recommendations for running shoes please.",
                       "Running shoes recommendations? I narrowed it down to two pairs."])
    plan = data["selection_conditions"]
    assert plan["total"] == 1 and not plan["rows"]


def test_direct_condition_splits_distinct_facets_and_preserves_old_request_shape():
    texts = ["Which running shoes should I buy for extra stability?",
             "Please suggest running shoes with arch support.",
             "Help me pick stable running shoes for easy runs.",
             "Which running shoes should I buy for ankle support?",
             "Running shoes recommendations? My old shoes lacked stability."]
    s, result = analyze(texts, detailed=True)
    _, previous = analyze(texts)
    def support(data):
        return next(row for row in data["selection_conditions"]["rows"] if row["attribute"] == "支撑与稳定")
    before, current = support(previous), support(result)
    assert "direct_topics" not in before
    assert before["documents"] == current["documents"] == 5
    assert before["direct"] == current["direct"] == 4
    item, = current["direct_topics"]
    assert item["label"] == "稳定性" and item["threads"] == item["documents"] == 2
    docs = s.resolve_evidence(item["evidence_ref"])["items"]
    assert {d["source_document_id"] for d in docs} == {"0", "2"}
    for doc in docs:
        fact, = doc["claim"]["matches"]
        assert fact["request_start"] <= fact["start"] < fact["end"] <= fact["request_end"]
        assert doc["focus"][fact["start"]:fact["end"]] in {"stable", "stability"}
