import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Config, Filters, InputDocument, Study
from analysis_core.semantic import price


def prepare(texts, same_thread=False):
    docs = [InputDocument("web", "web", "data", str(i), text, thread_id="same" if same_thread else "t" + str(i),
                          created_utc=1785628800 if i < 2 else 1788307200) for i, text in enumerate(texts)]
    s = Study.ingest(docs, data_version="prices", config=Config(
        admission_version=5, seeds=("running shoes",), identity_only=True, use_v2_sentiment=False),
        admission_context={"query": "running shoes", "width": "exact"})
    return s, price(s, "MI24", list(s.core), Filters())[2]


def test_localized_amounts_ranges_and_ambiguity():
    from analysis_core.money_facts import extract
    for phrase, value, upper, currency, kind in [
        ("Budget 5k rupees", 5000, None, "unknown_rupee", "预算"),
        ("Budget 5,000 rupees in India", 5000, None, "INR", "预算"),
        ("I paid INR 5,000", 5000, None, "INR", "实付"),
        ("The list price is ₹5000", 5000, None, "INR", "标价"),
        ("I need running shoes under 3000", 3000, None, "unknown", "预算"),
        ("Shoes around 4-5 k", 4000, 5000, "unknown", "预算"),
        ("My budget is 5k to 8k", 5000, 8000, "unknown", "预算"),
        ("Budget INR 3.5K", 3500, None, "INR", "预算"),
        ("Price €1.299,50–€1.500,25", 1299.5, 1500.25, "EUR", "标价"),
        ("跑鞋预算1.2万至1.5万元", 12000, 15000, "CNY", "预算"),
        ("跑鞋实付２千元", 2000, None, "CNY", "实付"),
        ("I paid $120USD", 120, None, "USD", "实付"),
        ("Budget $280 AUD", 280, None, "AUD", "预算"),
        ("The other version is $60 more", 60, None, "unknown_dollar", "价差"),
        ("Delivery fee £5", 5, None, "GBP", "运费"),
        ("US$50 off", 50, None, "USD", "优惠额"),
        ("Deal for $79.19", 79.19, None, "unknown_dollar", "促销价"),
        ("MSRP $150", 150, None, "unknown_dollar", "标价"),
        ("I paid US$0", 0, None, "USD", "实付"),
    ]:
        values = extract(phrase)
        assert len(values) == 1, (phrase, values)
        hit = values[0]
        assert (hit["value"], hit["upper"], hit["currency"], hit["kind"]) == (value, upper, currency, kind), phrase
        assert phrase[hit["start"]:hit["end"]] == hit["raw"]
    for plain in ["I run 5k races.", "My budget for a 10k run", "I bought 270mm", "under 3000 miles",
                  "5KMs at November end", "size 12", "跑步5千米", "cost me 2 hours", "I paid 20% less"]:
        assert not extract(plain), plain


def test_price_groups_preserve_product_month_role_and_bundle_with_member_claims():
    s, result = prepare([
        "I paid USD 90 for ASICS Novablast 5 running shoes in the US.",
        "I paid USD 100 for ASICS Novablast 5 running shoes in the US.",
        "I paid USD 80 for ASICS Novablast 5 running shoes in the US.",
        "I paid USD 110 for ASICS Novablast 5 running shoes with extra insoles in the US.",
        "I need running shoes under 3000.",
        "Running shoes delivery delay. The replacement is $60 more.",
        "Flash sale on running shoes for $79.19!",
    ])
    groups = result["cohorts"]
    pair = next(g for g in groups if g["documents"] == 2)
    assert pair["threads"] == 2
    assert pair["median"] == 95 and pair["publication_month"] == "2026-08" and pair["market"] == "US"
    assert pair["target_label"] == "ASICS Novablast 5" and pair["kind"] == "实付"
    assert len(groups) == 3 and len({(g["publication_month"], g["specification"]) for g in groups}) == 3
    for group in groups:
        docs = s.resolve_evidence(group["evidence_ref"])["items"]
        assert len(docs) == group["documents"]
        assert all(d["claim"]["facts"][0]["publication_month"] == group["publication_month"] for d in docs)
    assert result["omitted_mentions"] == 1 and result["facts"] == 5
    assert {x["kind"] for x in result["context_amounts"]} == {"价差", "促销价"}
    for group in result["context_amounts"]:
        doc, = s.resolve_evidence(group["evidence_ref"])["items"]
        assert doc["claim"]["facts"][0]["kind"] == group["kind"]
        assert doc["document_id"] not in {s.rows[i]["document_id"] for i in s.core}


def test_context_roles_do_not_introduce_unrelated_merchandise_or_measurements():
    from analysis_core.money_facts import extract
    for text in ("I finished in under 40 minutes.", "BMI around 19.8", "UK shoe size max is 11",
                 "Used less than 10 times.", "My top speed is around 35 mph.", "I am around 170 cm tall."):
        assert not extract(text), text
    s, result = prepare([
        "My running shoes cost around ₹1500.",
        "Need running shoes. Budget INR 5,000. My budget is INR 5,000.",
        "Flash sale deals for running shoes $79.19! Winter jacket $65. T-shirts for $19.",
        "I need running shoes. My budget is $280 AUD ($190 US).",
    ])
    assert [e["raw"] for group in result["context_amounts"] for e in group["examples"]] == ["$79.19"]
    assert sum(g["observations"] for g in result["cohorts"] if g["currency"] == "INR" and g["kind"] == "预算") == 1
    assert {(group["kind"], group["currency"]) for group in result["price_groups"]} == {
        ("标价", "INR"), ("预算", "INR"), ("预算", "AUD"), ("换算参考", "USD")}


def test_repeated_quotes_in_one_thread_do_not_establish_independent_prices():
    _, result = prepare([
        "I bought ASICS Novablast 5 running shoes in the US. I paid USD 90.",
        "I bought ASICS Novablast 5 running shoes in the US. I paid USD 100.",
    ], same_thread=True)
    assert result["cohorts"][0]["threads"] == 1
    assert result["cohorts"][0]["documents"] == 2


def test_no_cross_sentence_price_when_other_items_or_delivery_compete():
    _, result = prepare([
        "I bought ASICS Novablast 5 running shoes in the US. I paid USD 90 for a jacket.",
        "I bought ASICS Novablast 5 running shoes and a watch. I paid USD 100.",
        "I might buy ASICS Novablast 5 running shoes. I paid USD 80.",
    ])
    assert not result["cohorts"]
