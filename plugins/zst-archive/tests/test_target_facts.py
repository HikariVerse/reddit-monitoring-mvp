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


def test_model_pairs_are_not_brand_edges_and_keep_both_endpoints():
    s = product(["Running shoes: Nike Pegasus 41 vs. Nike Vomero 18?",
                 "Running shoes: Novablast 4 or Novablast 5?",
                 "I tried Pegasus 41 and Vomero 18 running shoes. They are too narrow."])
    data = metric(s, "MI14")
    assert data["pairs"] == []
    assert {(p["model_a"], p["model_b"]) for p in data["model_pairs"]} == {
        ("Pegasus 41", "Vomero 18"), ("Novablast 4", "Novablast 5")}
    for pair in data["model_pairs"]:
        doc, = s.resolve_evidence(pair["evidence_ref"])["items"]
        relation, = doc["claim"]["matches"]
        assert doc["focus"][relation["start"]:relation["end"]] == relation["raw"]
        assert {relation[k]["model"] for k in ("source", "target")} == {pair["model_a"], pair["model_b"]}
    assert metric(s, "MI19")["feedback"] == []


def test_target_carry_requires_a_reference_and_keeps_usage_and_conditions():
    s = product(["I wear Nike Pegasus 41 running shoes. Their grip is terrible on wet roads.",
                 "I'm considering HOKA Clifton 9 running shoes. I need a wide toe box.",
                 "I wear ASICS Novablast 4 running shoes. What other shoes offer more stability?",
                 "My running shoes are Nike Pegasus 41. I narrowed my choices down to Hoka Clifton 9.",
                 "I did gait analysis at ASICS for running shoes, and they said I have overpronation.",
                 "My running shoes are ASICS Novablast 5. Delivery was slow. They are too narrow."])
    data = metric(s, "MI19")
    assert {(x["brand"], x["attribute"]) for x in data["cells"]} == {("Nike", "抓地与防滑")}
    feedback, = data["feedback"]
    doc, = s.resolve_evidence(feedback["evidence_ref"])["items"]
    fact, = doc["claim"]["matches"]
    assert fact["usage_state"] == "used"
    assert doc["focus"][fact["owner_start"]:fact["owner_end"]] == "Pegasus 41"
    assert doc["focus"][fact["attribute_start"]:fact["attribute_end"]] == "grip"
    condition, = fact["conditions"]
    assert doc["focus"][condition["start"]:condition["end"]] == condition["raw"] == "wet roads"
    assert feedback["examples"][0]["raw"] == fact["raw"]
    roles = {row["brand"]: row["roles"] for row in metric(s, "MI05")["brands"]}
    assert roles["HOKA"]["considered"]["documents"] == 2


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


def test_attribute_coverage_counts_the_union_of_displayed_model_reviews():
    from analysis_core.target_facts import feedback_groups

    s = product(["My ASICS Novablast 5 running shoes are too narrow.",
                 "My HOKA running shoes feel very comfortable.",
                 "My Nike running shoes have great grip."])
    s.rows[0]["thread_id"] = s.rows[1]["thread_id"] = "thread"
    s.rows[2]["thread_id"] = ""

    def fact(model, direction="positive"):
        return dict(brand="A", model=model, attribute="fit", polarity=direction)

    signals = [{"targets": {"attributes": facts}} for facts in [
        [fact("X"), fact("X", "negative"), fact("Y")], [fact("Y")], [fact(None)]]]
    data = feedback_groups(s, signals, [0, 1, 2])
    assert data["feedback_coverage"] == [dict(attribute="fit", documents=2, known_threads=1,
                                             shared_documents=1, missing_thread_documents=0)]
    signals[2]["targets"]["attributes"] = [fact("Z")]
    assert feedback_groups(s, signals, [0, 1, 2])["feedback_coverage"][0]["missing_thread_documents"] == 1
    signals[0]["targets"]["attributes"] = [fact(f"A{i}") for i in range(40)]
    data = feedback_groups(s, signals, [0, 1, 2])
    assert data["feedback_truncated"] and len(data["feedback"]) == 40
    assert data["feedback_coverage"][0]["documents"] == 1
    s.commerce_version = 2
    complete = feedback_groups(s, signals, [0, 1, 2])
    assert not complete["feedback_truncated"] and len(complete["feedback"]) > 40
    assert complete["feedback_coverage"][0]["documents"] == 3


def test_usage_cue_and_intent_stay_on_their_own_model_and_predicate():
    from analysis_core.target_facts import observations
    from research import relevance
    def extract(text):
        return observations(text, {}, "footwear", {"running shoes"}, relevance.pattern(("running shoes",)))
    text = "I wear Pegasus 41 and want Vomero 18 for daily running."
    first, second = extract(text)["mentions"]
    assert [first["role"], second["role"]] == ["used", "considered"]
    for item in (first, second):
        span = item["usage_span"]
        assert text[span["start"]:span["end"]] == span["raw"]
        assert span["end"] <= item["start"]
    for text in ["My running shoes for daily exercise. Pegasus 41 is the style I use as a benchmark.",
                 "I have wide feet and need Pegasus 41.", "I have a budget for Pegasus 41.",
                 "If I wore Pegasus 41 would the fit be comfortable?"]:
        assert all(x["role"] != "used" for x in extract(text)["mentions"])
    assert extract("I have a pair of Pegasus 41.")["mentions"][0]["role"] == "used"
    assert not any(a["brand"] for a in extract("I wear Pegasus 41. This new pair has terrible grip.")["attributes"])


def test_shorthand_model_pair_preserves_replay_and_evidence_positions():
    from analysis_core.target_facts import observations
    from research import relevance
    def extract(text, legacy=False):
        return observations(text, {}, "footwear", {"running shoes"}, relevance.pattern(("running shoes",)), legacy=legacy)
    text = "Running shoes: Pegasus 40 vs. 41?"
    pair, = extract(text)["model_relations"]
    assert (pair["model_a"], pair["model_b"]) == ("Pegasus 40", "Pegasus 41")
    target = pair["target"]
    assert text[target["start"]:target["end"]] == target["raw"] == "41"
    assert not extract(text, legacy=True)["model_relations"]
    for other in ("41 km", "41.50", "50", "40"):
        assert not extract(f"Running shoes: Pegasus 40 or {other}?")["model_relations"]


def test_experience_covers_the_whole_group_and_old_studies_keep_their_ids():
    docs = [InputDocument("web", "web", "data", str(i), text) for i, text in enumerate([
        "I wear Pegasus 41 running shoes. Their grip is terrible on wet roads.",
        "I use Pegasus 41 running shoes. Their grip is terrible on dry roads.",
    ])]
    def analyze(**context):
        s = Study.ingest(docs, data_version="test", config=Config(
            admission_version=5, identity_only=True, seeds=("running shoes",), use_v2_sentiment=False),
            admission_context={"query":"running shoes", "width":"exact", "rolesVersion":2, **context})
        row, = metric(s, "MI19")["feedback"]
        return s.id, row
    old_id, old = analyze()
    new_id, new = analyze(targetFactsVersion=2)
    assert old_id != new_id and (old_id, old) == analyze()
    assert old["threads"] == 2 and "experience" not in old
    assert new["threads"] == 0
    assert new["experience"] == {"usedDocuments":2, "mixedConditions":True, "conditions":[]}
