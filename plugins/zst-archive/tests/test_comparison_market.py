import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Config, Filters, InputDocument, Study
from analysis_core.commercial import commercial
from analysis_core.semantic import price


def sample(lines):
    docs = [InputDocument("web", "web", "data", str(i), "Running shoes: " + line, created_utc=1785628800)
            for i, line in enumerate(lines)]
    study = Study.ingest(docs, data_version="test", config=Config(
        admission_version=5, seeds=("running shoes",), identity_only=True, use_v2_sentiment=False),
        admission_context={"query": "running shoes", "width": "exact", "commerceVersion": 2, "targetFactsVersion": 2})
    assert len(study.core) == len(docs)
    return study


def test_model_edges_classify_direction_and_context_without_inventing_switches():
    study = sample(["I switched from Nike Vomero 18 to Nike Pegasus 41.",
                    "I plan to switch from Nike Vomero 18 to Nike Pegasus 41.",
                    "I never switched from Nike Vomero 18 to Nike Pegasus 41.",
                    "Nike Pegasus 41 vs Nike Vomero 18?",
                    "I own Nike Pegasus 41 and Nike Vomero 18.",
                    "Nike Pegasus 41 or Nike Vomero 18?",
                    "Nike Pegasus 41 vs Nike Vomero 18 vs Novablast 5."])
    data = commercial(study, "MI14", list(study.core), Filters())[2]
    assert len(data["model_pairs"]) == 1
    links = data["model_links"]
    assert {(p["relation_type"], p["state"]) for p in links} == {
        ("switch", "reported"), ("switch", "planned"), ("switch", "negated"), ("compare", "question"),
        ("co_mention", "unconfirmed"), ("choice", "considered")}
    for row in links:
        assert row["documents"] == row["missing_thread_documents"] == 1
        assert row["known_threads"] == 0
        if row["relation_type"] == "switch":
            assert (row["model_a"], row["model_b"]) == ("Vomero 18", "Pegasus 41")
        item, = study.resolve_evidence(row["evidence_ref"])["items"]
        relation, = item["claim"]["matches"]
        assert relation["relation_type"] == row["relation_type"]
        assert item["focus"][relation["start"]:relation["end"]] == relation["raw"]


def test_market_size_and_package_are_independent_and_missing_markets_stay_separate():
    study = sample(["I paid USD 120 for Nike Pegasus 41 size 10 with extra insoles in the US.",
                    "I paid USD 121 for Nike Pegasus 41 size 11 with extra insoles in the US.",
                    "I paid USD 122 for Nike Pegasus 41 size 10 with extra socks in the US.",
                    "I paid USD 123 for Nike Pegasus 41 size 10 with extra insoles in Canada.",
                    "I paid EUR 124 for Nike Pegasus 41 size 10 with extra insoles in Canada.",
                    "I paid USD 125 for Nike Pegasus 41 UK 10.",
                    "I paid USD 126 for Nike Pegasus 41 UK 10.",
                    "I paid USD 127 for Nike Pegasus 41 size 10 with extra insoles in the US.",
                    "I paid USD 128 for Nike Pegasus 41 in Canada and the US from the US.",
                    "The price is USD 129 for Nike Pegasus 41 size 10 with extra insoles in the US."])
    data = price(study, "MI24", list(study.core), Filters())[2]
    groups = data["cohorts"]
    assert len(groups) == 8, [(c["min"], c["max"], c["specification"]) for c in groups]
    assert sum(row["isolated"] for row in groups) == 2
    for row in groups:
        assert row["missing_thread_documents"] == row["documents"]
        assert row["known_threads"] == row["threads"] == 0
        if row["min"] == 120:
            assert row["max"] == 127 and row["documents"] == 2
        else:
            assert row["documents"] == 1
        items = study.resolve_evidence(row["evidence_ref"])["items"]
        assert len(items) == row["documents"]
        for item in items:
            fact, = item["claim"]["facts"]
            assert fact["market"] == row["market"]
            assert fact["specification"] == row["specification"]
