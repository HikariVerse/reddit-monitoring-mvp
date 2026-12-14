import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Config, Filters, InputDocument, Study
from analysis_core.commercial import commercial
from analysis_core.semantic import sentiment


def product(texts, seed="running shoes"):
    docs = [InputDocument("web", "web", "data", str(i), text, thread_id="t" + str(i)) for i, text in enumerate(texts)]
    s = Study.ingest(docs, data_version="test", config=Config(
        admission_version=5, identity_only=True, seeds=(seed,), use_v2_sentiment=False),
        admission_context={"query": seed, "width": "exact"})
    assert len(s.core) == len(texts)
    return s


def metric(s, key):
    fn = sentiment if key in ("SL09", "SL07") else commercial
    return fn(s, key, list(s.core), Filters())[2]


def test_direct_mentions_distinguish_models_from_tools_requests_and_use():
    s = product([
        "Which running shoes should I buy? ChatGPT and Amazon suggest ASICS, Nike, Puma, Skechers and adidas.",
        "I've been running in ASICS Novablast 5s, which are great running shoes.",
        "My running shoes are the Novablast 5. The toe box is too narrow.",
        "Are Hokas good running shoes? I need cushioning.",
        "My running shoes are too narrow, what do you recommend?",
        "I worry about blisters before my race. Which running shoes would you suggest?",
    ])
    brands = {row["brand"]: row for row in metric(s, "MI05")["brands"]}
    assert set(brands) == {"ASICS", "HOKA", "Nike", "Puma", "Skechers", "adidas"}
    assert brands["ASICS"]["documents"] == 3
    assert brands["ASICS"]["models"][0]["model"] == "Novablast 5"
    assert brands["ASICS"]["models"][0]["documents"] == 2
    assert brands["ASICS"]["roles"]["used"]["documents"] >= 1
    assert "used" not in brands["Nike"]["roles"]
    matched = s.resolve_evidence(brands["ASICS"]["evidence_ref"])["items"]
    assert len(matched) == 3
    for doc in matched:
        assert doc["claim"]["matches"]
        for hit in doc["claim"]["matches"]:
            assert doc["focus"][hit["start"]:hit["end"]] == hit["raw"]
    result = metric(s, "SL09")
    assert (result["positive"], result["negative"], result["denominator"], result["research_documents"]) == (1, 2, 3, 6)
    assert result["coverage"] == 0.5
    assert metric(s, "SL08")["denominator"] == 3
    notes = s.resolve_evidence(result["negative_evidence"])["items"]
    assert {item["source_document_id"] for item in notes} == {"2", "4"}
    assert all(item["claim"]["anchors"][0]["polarity"] == "negative" for item in notes)


def test_multiple_targets_and_attributes_do_not_borrow_polarity():
    s = product([
        "My Nike running shoes have great grip but the heel is too narrow, while Hoka has excellent cushioning.",
        "I love my ASICS running shoes. My bag fits the pair via a side opening. Delivery was slow.",
        "I wear Puma running shoes with no pain or discomfort. I prefer the fit.",
    ])
    matrix = {(r["brand"], r["attribute"]): r for r in metric(s, "MI19")["cells"]}
    assert matrix["Nike", "抓地与防滑"]["positive"] == 1
    assert matrix["Nike", "鞋楦与宽度"]["negative"] == 1
    assert matrix["HOKA", "缓震与脚感"]["positive"] == 1
    assert ("HOKA", "鞋楦与宽度") not in matrix
    assert not any(b == "ASICS" for b, _ in matrix)
    assert all(v["negative"] == 0 for (b, _), v in matrix.items() if b == "Puma")
    assert all(k[1] not in ("软件与App", "速度与延迟") for k in matrix)
    by_brand = {row["brand"]: row for row in metric(s, "SL08")["by_brand"]}
    assert by_brand["Nike"]["denominator"] == 0 and by_brand["HOKA"]["positive"] == 1
    result = metric(s, "SL09")
    assert result["mixed"] == 1
    assert result["negative"] == 0 and result["negative_signals"]["documents"] == 1
    negative = s.resolve_evidence(result["negative_signals"]["evidence_ref"])["items"][0]
    assert [a["polarity"] for a in negative["claim"]["anchors"]] == ["negative"]
    note = s.resolve_evidence(matrix["Nike", "鞋楦与宽度"]["evidence_ref"])["items"][0]
    assert note["claim"]["matches"][0]["polarity"] == "negative"


def test_comparisons_and_directed_transitions_keep_both_endpoints_and_state():
    s = product([
        "My running shoes review: After trying Hoka I switched from Nike to ASICS.",
        "My running shoes review: I didn't switch from ASICS to Nike.",
        "Should I switch from Nike to Puma for my running shoes?",
        "My running shoes review: Hoka vs Nike for stability.",
        "I need running shoes. Adidas and Puma are on my list.",
    ])
    data = metric(s, "MI14")
    assert {(row["brand_a"], row["brand_b"], row["relation_type"]) for row in data["pairs"]} == {
        ("Nike", "ASICS", "switch"), ("HOKA", "Nike", "compare")}
    assert data["total_comparison_documents"] == 2
    assert {x["state"] for x in data["unconfirmed"]} == {"planned", "negated"}
    for p in data["pairs"]:
        doc = s.resolve_evidence(p["evidence_ref"])["items"][0]
        relation = doc["claim"]["matches"][0]
        assert {relation[x]["canonical"] for x in ("source", "target")} == {p["brand_a"], p["brand_b"]}
        for key in ("source", "target"):
            hit = relation[key]
            assert doc["focus"][hit["start"]:hit["end"]] == hit["s"]


def test_chinese_targets_and_cross_category_feedback():
    s = product(["我从耐克换到了亚瑟士跑鞋。耐克鞋头太挤，亚瑟士缓震很舒服。"], "跑鞋")
    assert [(x["brand_a"], x["brand_b"]) for x in metric(s, "MI14")["pairs"]] == [("Nike", "ASICS")]
    assert metric(s, "SL09")["mixed"] == 1
    s = product(["My Sony headphones sound great but the battery is terrible. I asked ChatGPT via the app."], "headphones")
    assert [row["brand"] for row in metric(s, "MI05")["brands"]] == ["Sony"]
    assert metric(s, "SL09")["mixed"] == 1


def test_model_observations_group_independent_threads_not_all_brand_mentions():
    s = product(["My ASICS Novablast 5 running shoes are too narrow.",
                 "I need ASICS running shoes with a wide toe box.",
                 "I love HOKA running shoes but their grip is terrible."])
    rows = metric(s, "MI19")["feedback"]
    narrow, = [r for r in rows if r["brand"] == "ASICS" and r["attribute"] == "鞋楦与宽度"]
    assert narrow["model"] == "Novablast 5"
    assert narrow["documents"] == 1 and narrow["threads"] == 1 and narrow["polarity"] == "negative"
    evidence, = s.resolve_evidence(narrow["evidence_ref"])["items"]
    assert evidence["source_document_id"] == "0"
    assert evidence["claim"]["matches"][0]["model"] == "Novablast 5"
