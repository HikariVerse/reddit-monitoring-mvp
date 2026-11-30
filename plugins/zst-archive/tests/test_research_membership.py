"""Validate exact set algebra independently of model quality and cluster labels."""
import sys
from pathlib import Path

import pytest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))
from analysis_core import Config, Filters, Study
from analysis_core.structure import topic


def make_study():
    rows = [{"document_id": str(i), "thread_id": str(i), "author_key": str(i), "group": "headphones",
             "source_id": "reddit_archive", "source_type": "reddit_archive", "dataset_id": "october",
             "text": f"Headphone evidence {i}", "focus": f"Headphone evidence {i}", "kind": "post",
             "day": "2026-10-01", "created_utc": 1790841600 + i * 3600} for i in range(4)]
    return Study(rows, range(4), config=Config(), data_version="membership-fixture", study_id="membership-study", dedupe={})


def test_intersection_counts_pagination_and_unknown_membership():
    study = make_study()
    first = study.evidence([0, 1, 2], attribute="sound")
    second = study.evidence([1, 2, 3], scenario="office")
    third = study.evidence([2, 3], brand="brand")
    page = study.resolve_evidence(first, limit=1, intersect_evidence_ids=[second["id"]])
    assert page["total"] == 2
    assert [item["document_id"] for item in page["items"]] == ["1"]
    assert page["has_more"]
    tail = study.resolve_evidence(first, offset=1, limit=1, intersect_evidence_ids=[second["id"]])
    assert [item["document_id"] for item in tail["items"]] == ["2"]
    assert not tail["has_more"]
    narrowed = study.resolve_evidence(first, intersect_evidence_ids=[second["id"], third["id"]])
    assert narrowed["total"] == 1
    assert narrowed["items"][0]["document_id"] == "2"
    assert study.resolve_evidence(first)["total"] == 3
    with pytest.raises(KeyError):
        study.resolve_evidence(first, intersect_evidence_ids=["unknown"])
    census = study.external_evidence(100, kind="matched_threads")
    with pytest.raises(ValueError, match="Census"):
        study.resolve_evidence(census, intersect_evidence_ids=[first["id"]])


def test_topic_time_aggregates_have_exact_union_membership_and_keep_missing_days():
    study = make_study()
    # Fixed assignment makes the expected union independent of the clustering implementation.
    study._artifacts["common_topic_space"] = ({0: 0, 1: 1, 2: 0, 3: -1}, {}, {}, {})
    filters = Filters(start="2026-10-01", end="2026-10-02")
    _, _, daily = topic(study, "SR24", list(study.core), filters)
    assert [row["documents"] for row in daily["day_totals"]] == [3, None]
    day = daily["day_totals"][0]
    assert {item["document_id"] for item in study.resolve_evidence(day["evidence_ref"])["items"]} == {"0", "1", "2"}
    _, _, rhythm = topic(study, "SR25", list(study.core), Filters())
    assert sum(row["documents"] for row in rhythm["hour_totals"]) == 3
    for cell in rhythm["hour_totals"]:
        page = study.resolve_evidence(cell["evidence_ref"])
        assert len(page["items"]) == cell["documents"] == page["total"]


def test_representatives_reuse_existing_vectors_and_preserve_member_positions():
    study = make_study()
    study.initial_vectors = np.asarray([[1., 0.], [1., 0.], [0., 1.], [-1., 0.]])
    study.embed = lambda *_: (_ for _ in ()).throw(AssertionError("must reuse computed features"))
    reference = study.evidence([0, 1, 2, 3], role="full_sample")
    page = study.resolve_evidence(reference, representative_limit=3)
    assert page["selection"] == "bounded_embedding_mmr_and_source_balance_v1"
    assert page["total"] == 4
    assert len(page["items"]) == len(page["positions"]) == 3
    assert {item["document_id"] for item in page["items"]} == {str(index) for index in page["positions"]}
    assert "2" in {item["document_id"] for item in page["items"]}


def test_related_opportunity_members_keep_core_denominator_and_parent_evidence():
    from zst_archive.analytics import _research_context, _study_source_counts
    study = make_study()
    study.core = (0, 1, 2)
    for index, row in enumerate(study.rows):
        row.update(norm=row["text"], admission="direct", focus_coordinates=())
    study.rows[3].update(text="I need comfortable earbuds for office calls. I use a clip as a workaround to keep them in place. Water: DIY mineral drops for coffee.",
                         norm="I need comfortable earbuds for office calls. I use a clip as a workaround to keep them in place. Water: DIY mineral drops for coffee.",
                         focus="", admission="unmatched")
    study.embed = lambda texts, *_: np.asarray([[1., 0.] for _ in texts])
    study.encoder = object()
    original_core = study.core
    result = _research_context(study, {"query": "Headphones", "anchors": ["headphones"], "candidateTerms": ["office"], "rolesVersion": 1})
    assert study.core == original_core
    assert sum(row['documents'] for row in _study_source_counts(study)) == len(original_core)
    assert result["roles"]["core"]["member_count"] == 3
    assert result["roles"]["related"]["member_count"] == result["opportunityDocuments"] == 1
    scenarios = next(metric for metric in result["opportunityMetrics"] if metric["metric_id"] == "PR13")
    assert scenarios["state"] in {"ready", "exploratory"}, scenarios
    assert scenarios["selected_documents"] == scenarios["data"]["denominator"] == 1
    assert scenarios["data"]["scenarios"]
    ref = scenarios["data"]["scenarios"][0]["evidence_ref"]
    page = study.resolve_evidence(ref)
    assert page["predicate"]["population_role"] == "related_opportunity_sample"
    assert [row["document_id"] for row in page["items"]] == ["3"]
    assert not study.resolve_evidence(result["roles"]["core"], intersect_evidence_ids=[ref["id"]])["items"]
    workarounds = next(metric for metric in result["opportunityMetrics"] if metric["metric_id"] == "OD16")
    assert all('mineral' not in case['excerpt'] for case in workarounds['data']['cases'])
    active = next(metric for metric in result['opportunityMetrics'] if metric['metric_id'] == 'PR02')
    assert active['data']['states']
    state = active['data']['states'][0]
    state_evidence = study.resolve_evidence(state['evidence_ref'])
    assert state_evidence['items'][0]['claim']['state'] == state['state']
    assert 'mineral' not in state_evidence['items'][0]['focus']


def test_zero_anchor_related_recall_requires_explicit_support_and_never_promotes_core():
    from zst_archive.analytics import _research_context
    study = make_study()
    study.core = ()
    for row in study.rows:
        row.update(norm="I need comfortable earbuds for office calls.", focus="", admission="unmatched", focus_coordinates=())
    study.encoder = object()
    study.embed = lambda texts, *_: np.asarray([[1., 0.] for _ in texts])
    unsupported = _research_context(study, {"query": "Headphones", "anchors": [], "rolesVersion": 1})
    assert unsupported["state"] == "insufficient_anchors"
    assert unsupported["roles"]["unknown"]["member_count"] == 4
    supported = _research_context(study, {"query": "Headphones", "purpose": "office calls", "anchors": [], "candidateTerms": ["office"], "rolesVersion": 1})
    assert supported["roles"]["related"]["member_count"] == 4
    assert supported["roles"]["core"]["member_count"] == 0
    assert study.core == ()


def test_reviewed_retrieval_does_not_restore_removed_related_proposals():
    from zst_archive.analytics import _archive_related_terms
    posts = [{"title": "Coffee grinder Comandante C40", "body": "Coffee grinders fit the espresso workflow."}] * 6
    assert _archive_related_terms(posts, {"anchors": ["coffee grinder"], "candidateTerms": [], "reviewedPlan": True}) == []
    assert _archive_related_terms(posts, {"anchors": ["coffee grinder"], "candidateTerms": ["espresso", "espresso"], "reviewedPlan": True}) == ["espresso"]
