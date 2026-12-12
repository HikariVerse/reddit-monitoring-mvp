"""Same public-product fixtures run against the built-in and archive engines."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Config, Filters, InputDocument, Study
from analysis_core.semantic import _semantic_batch, passages, price
from research.semantics import prices

CASES = json.loads(Path(__file__).with_name("commerce-feedback.json").read_text(encoding="utf-8"))


def analyze(texts, version=4, seeds=()):
    docs = [InputDocument("x", "x", "commerce", str(i), text, group="x") for i, text in enumerate(texts)]
    study = Study.ingest(docs, data_version="sample", config=Config(
        admission_version=version, identity_only=True, seeds=seeds, use_v2_sentiment=False))
    items = [(study.rows[i]["focus"], {}, ()) for i in study.core]
    signals = _semantic_batch(items, True, version >= 4)
    study._artifacts["semantic_signals"] = dict(zip(study.core, signals, strict=True))
    return study, signals


def test_grounded_product_issues_match_bilingual_labels_and_preserve_source_offsets():
    texts = [row[0] for row in CASES]
    study, signals = analyze(texts)
    assert len(signals) == len(texts)
    for i, row in zip(study.core, signals, strict=True):
        text = study.rows[i]["focus"]
        expected = CASES[int(study.rows[i]["source_document_id"])][1:]
        assert {hit["label"] for hit in row["pain_spans"]} == set(expected), text
        for hit in row["pain_spans"]:
            assert text[hit["start"]:hit["end"]] == hit["raw"]


def test_small_sets_show_rule_members_with_precise_evidence_and_replay_legacy_threshold():
    texts = [row[0] for row in CASES[:12]]
    old, _ = analyze(texts, 3)
    new, _ = analyze(texts)
    assert old.id != new.id
    assert passages(old, "OD06", list(old.core), Filters())[2]["clusters"] == []
    state, _, data = passages(new, "OD06", list(new.core), Filters())
    assert state == "exploratory"
    assert data["diagnostics"]["method"] == "product_issue_rules"
    assert data["support"]["clustered_passages"] == 0
    group, = data["clusters"]
    assert group["name"] == "续航与充电" and group["documents"] == 6 and group["denominator"] == 12
    evidence = new.resolve_evidence(group["evidence_ref"])
    assert {item["document_id"] for item in evidence["items"]} == {new.rows[i]["document_id"] for i in new.core if new.rows[i]["focus"] in texts[:6]}
    assert all(item["claim"]["matches"][0]["label"] == group["name"] for item in evidence["items"])
    amounts = price(new, "MI24", list(new.core), Filters())[2]
    assert amounts["cohorts"] == [] and amounts["omitted_mentions"] == 3
    assert {hit["raw"] for hit in amounts["omitted_examples"]} == {"$79", "$89", "$99"}


def test_purchase_stages_use_first_person_and_keep_questions_out_of_completed_transactions():
    cases = json.loads(Path(__file__).with_name("purchase-signals.json").read_text(encoding="utf-8"))
    study, signals = analyze([row[0] for row in cases])
    for i, row in zip(study.core, signals, strict=True):
        text, expected, *requests = cases[int(study.rows[i]["source_document_id"])]
        assert {hit["stage"] for hit in row["purchase"]} & {
            "purchased", "intent", "returned", "research", "budget", "return_intent"} == set(expected), text
        assert set(requests) == {hit["state"] for hit in row["demand_states"]} & {
            "purchase_inquiry", "feature_request", "recommendation_request", "alternative_search", "bundled_need"}, text
    _, _, result = price(study, "MI28", list(study.core), Filters())
    for stage in result["stages"]:
        ref = study.resolve_evidence(stage["evidence_ref"])
        assert ref["total"] == stage["documents"]
        assert all(item["claim"]["matches"] for item in ref["items"])


def test_money_v4_keeps_currencies_roles_and_ranges_separate_without_changing_v3_replay():
    text = "I paid EUR 19,99 for Auraloop. Budget for Auraloop is €1.299,50–€1.500,25. Auraloop costs US$1,299.50."
    old = prices(text, {}, (), contextual=True)
    assert old[0]["value"] == 19
    rows = prices(text, {}, (), contextual=True, commerce=True)
    assert [(r["currency"], r["value"], r["upper"]) for r in rows] == [
        ("EUR", 19.99, None), ("EUR", 1299.50, 1500.25), ("USD", 1299.5, None)]
    assert all(text[row["start"]:row["end"]] == row["raw"] for row in rows)
    study, _ = analyze([text, "Auraloop shipping fee: I paid EUR 9.", "Auraloop 实付299元。"], seeds=("Auraloop",))
    _, _, result = price(study, "MI24", list(study.core), Filters())
    assert result["omitted_mentions"] == 1
    assert sorted((r["currency"], r["amount_role"], r["median"]) for r in result["cohorts"]) == [
        ("CNY", "point", 299), ("EUR", "high", 1500.25), ("EUR", "low", 1299.5),
        ("EUR", "point", 19.99), ("USD", "point", 1299.5)]
