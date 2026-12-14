"""Title quality tests operate on fixed assignments, independently of model weights."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))
from analysis_core import Config, Filters, InputDocument, Study
from analysis_core.structure import topic
from analysis_core.topic_titles import label_groups


def fixed(groups, *, legacy=False, thread=lambda i: str(i)):
    docs, assignment, names, ranks = [], {}, {}, {}
    for k, texts in enumerate(groups):
        ranks[k] = []
        names[k] = [{"term": w, "weight": 1} for w in ["pair", "trail", "buy"]]
        for body in texts:
            i = len(docs)
            docs.append(InputDocument("news", "web", "test", str(i), body, kind="article",
                                      created_utc=1790841600 + i, thread_id=thread(i)))
            assignment[i] = k
            ranks[k].append((i, 1 / len(texts)))
    ctx = {"rolesVersion": 2}
    if not legacy:
        ctx["targetFactsVersion"] = 2
    study = Study.ingest(docs, config=Config(identity_only=True, admission_version=5, use_v2_sentiment=False),
                         data_version="fixture", admission_context=ctx)
    assert len(study.core) == len(docs)
    study._artifacts["common_topic_space"] = assignment, names, ranks, {}
    return study


def rows(s, mid="SR08"):
    return topic(s, mid, list(s.core), Filters())[2]["topics"]


def test_title_is_an_observed_phrase_and_preserves_topic_and_representative_evidence():
    groups = [["Trail running shoes grip on snow.", "Advice on trail running shoes.", "New trail running shoes from Europe.",
               "What size should I wear?"], ["Battery life falls sharply.", "Improved battery life on trips.", "Longer battery life reported."]]
    s = fixed(groups)
    a, b = rows(s)
    assert a["name"] == "trail running shoes"
    assert b["name"] == "battery life"
    assert a["naming"]["status"] == "distinct" and a["naming"]["threads"] == 3
    assert a["naming"]["representatives"] == 3
    assert s.resolve_evidence(a["naming"]["evidence_ref"])["total"] == 3
    assert s.resolve_evidence(a["evidence_ref"])["total"] == 4
    for mid in ["SR29", "SR24"]:
        assert [(r["name"], r["naming"]) for r in rows(s, mid)] == [(r["name"], r["naming"]) for r in (a, b)]
    s.grounded_titles = False
    original = rows(s)[0]
    assert original["name"] == "pair / trail / buy"
    for key in ("topic_id", "documents", "evidence_ref", "terms", "representatives"):
        assert a[key] == original[key]
    replay = fixed(groups, legacy=True)
    assert not replay.grounded_titles and "naming" not in rows(replay)[0]


def test_no_template_or_phrase_amalgamation_and_no_single_thread_as_theme():
    groups = [["Cameras you're considering: alpha. Fit. Lens", "Cameras you're considering: beta. Fit? Lens.",
               "Cameras you're considering: gamma. Fit! Lens"], ["Daily question thread on espresso beans."]]
    a, b = rows(fixed(groups))
    assert a["naming"]["status"] == "mixed" and b["naming"]["status"] == "thin"
    assert not any("evidence_ref" in r["naming"] or " / " in r["name"] for r in (a, b))
    s = fixed([["Hidden issue with wireless charging.", "Wireless charging cost.", "Free wireless charging."]],
              thread=lambda _: "same")
    assert rows(s)[0]["naming"]["status"] == "mixed"


def test_cluster_contrast_and_overlapping_passages_are_counted_once_per_document():
    a, b = rows(fixed([["Annual review. Lens repair.", "Annual review. Lens repair at home.", "Annual review. Lens repair cost."],
                       ["Annual review. Studio lighting.", "Annual review. Studio lighting guide.", "Annual review. Studio lighting kit."]]))
    assert (a["name"], b["name"]) == ("lens repair", "studio lighting")
    s = fixed([["A", "B", "C"]])
    reps = [{"document_id": s.rows[i]["document_id"], "excerpt": text} for i, text in enumerate(
        ["A winter jacket.", "B winter jacket.", "C"])]
    passages = {0: ["A winter jacket."] * 6, 1: ["B winter jacket."], 2: ["C"]}
    row = label_groups(s, {0: ([0, 1, 2], reps, passages)}, mode="need")[0]
    assert row["documents"] == 2 and row["phrase"] == "winter jacket"
    assert s.resolve_evidence(row["evidence_ref"])["total"] == 2


def test_chinese_article_phrase_remains_a_contiguous_source_substring():
    a, b = rows(fixed([["电池续航，出行记录。", "关注电池续航。", "电池续航如何改善？"],
                       ["售后服务，监测结果。", "关注售后服务。", "售后服务仍需优化。"]]))
    assert (a["name"], b["name"]) == ("电池续航", "售后服务")
