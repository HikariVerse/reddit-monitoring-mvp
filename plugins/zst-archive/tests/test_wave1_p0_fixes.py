from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "analytics_core") not in sys.path:
    sys.path.insert(0, str(ROOT / "analytics_core"))

from analysis_core.inputs import Config, InputDocument
from analysis_core.study import Study


def _doc(doc_id: str, group: str, text: str) -> InputDocument:
    return InputDocument(
        source_id="reddit_archive",
        source_type="reddit_archive",
        dataset_id="test",
        document_id=doc_id,
        thread_id=doc_id,
        author_key=f"u_{doc_id}",
        group=group,
        kind="post",
        created_utc=1760000000,
        text=text,
    )


def test_sr01_groups_sorted_descending_by_volume():
    docs = [
        _doc("1", "3dprinting", "open-ear headphones review one"),
        _doc("2", "headphones", "open-ear headphones review two"),
        _doc("3", "headphones", "open-ear headphones review three"),
        _doc("4", "headphones", "open-ear headphones review four"),
        _doc("5", "running", "open-ear headphones review five"),
        _doc("6", "running", "open-ear headphones review six"),
    ]
    study = Study.ingest(docs, data_version="wave1-sort", config=Config(seeds=("open-ear",), identity_only=True))
    res = study.run("SR01")
    groups = res["data"]["groups"]
    assert [g["group"] for g in groups] == ["headphones", "running", "3dprinting"]
    assert [g["documents"] for g in groups] == [3, 2, 1]


def test_sl26_reports_exact_duplicates_under_identity_only_without_merging_core():
    docs = [
        _doc("1", "edc", "Anker magnetic power bank and soundcore open-ear clip earbuds for client calls."),
        _doc("2", "backpacks", "Anker magnetic power bank and soundcore open-ear clip earbuds for client calls."),
        _doc("3", "headphones", "Shokz OpenFit Pro comfort during marathon training is great."),
    ]
    study = Study.ingest(docs, data_version="wave1-dedupe", config=Config(seeds=("open-ear", "Shokz"), identity_only=True))
    assert len(study.core) == 3
    res = study.run("SL26")
    assert res["data"]["before"] == 3
    assert res["data"]["exact"] == 1
    assert res["data"]["kept"] == 2
    assert res["data"]["duplicate_rate"] > 0.3


def test_wave2_sentiment_target_window_focuses_post_contrast_verdict():
    from analysis_core.semantic import _sentiment_target_window

    text = "My old in-ear earbuds gave me terrible ear pain and headaches every run. But I switched to Shokz OpenFit and I absolutely love the comfort!"
    win = _sentiment_target_window(text, ("Shokz", "open-ear"))
    assert "love the comfort" in win
    assert "terrible ear pain" not in win


def test_wave2_mi24_groups_category_reference_prices_and_excludes_shipping():
    docs = [
        _doc("1", "earbuds", "My budget for open-ear earbuds is around USD 150 right now."),
        _doc("2", "earbuds", "I paid USD 180 for these open-ear earbuds and the fit is great."),
        _doc("3", "earbuds", "The shipping fee was USD 15 for open-ear earbuds."),
    ]
    study = Study.ingest(docs, data_version="wave2-price", config=Config(seeds=("open-ear",), admission_version=3, identity_only=True))
    res = study.run("MI24")
    cohorts = res["data"]["cohorts"]
    assert len(cohorts) >= 1
    assert any(c.get("target") == "category_reference" and c.get("target_label") == "品类级参考价" for c in cohorts)
    assert res["data"]["omitted_mentions"] >= 1


def test_wave2_od16_excludes_vendor_third_party_model_pr_and_keeps_user_workaround():
    docs = [
        _doc("1", "cursor", "Cursor announces official support for third-party models and enterprise privacy policy updates."),
        _doc("2", "earbuds", "As a workaround because the open-ear hook was loose, I used a 3d printed clip and it worked great for my runs."),
    ]
    study = Study.ingest(docs, data_version="wave2-od16", config=Config(seeds=("Cursor", "open-ear"), identity_only=True))
    res = study.run("OD16")
    examples = [it.get("excerpt", "") for cat in res["data"].get("categories", []) for it in cat.get("examples", [])]
    joined = " ".join(examples).lower()
    assert "third-party models" not in joined
    assert "3d printed" in joined or res["data"].get("documents", 0) == 1


def test_wave2_admission_filters_ring_and_css_cursor_polysemy():
    from analysis_core.admission import prepare

    docs = [
        _doc("1", "eldenring", "Elden Ring boss fight tips for beginners"),
        _doc("2", "oura", "Oura smart ring battery life and sleep tracking review"),
        _doc("3", "web_design", "How do I change CSS cursor: pointer on hover in my navbar?"),
        _doc("4", "cursor", "Using Cursor AI IDE composer mode for refactoring TypeScript"),
    ]
    ring_pairs, _ = prepare(docs[:2], ("ring",))
    assert ring_pairs[0][1]["focus"] == ""
    assert ring_pairs[1][1]["focus"] != ""

    cursor_pairs, _ = prepare(docs[2:], ("Cursor",))
    assert cursor_pairs[0][1]["focus"] == ""
    assert cursor_pairs[1][1]["focus"] != ""
