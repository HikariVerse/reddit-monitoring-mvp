"""Outcome and provenance tests for the purpose-aware study version."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Config, InputDocument, Study


def study_for(rows, query="running shoes", purpose="核对跑鞋舒适度、耐用性和预算", width="exact", version=5):
    docs = [InputDocument("reddit_archive", "reddit_archive", "set", str(i), text,
                          title=title, kind=kind, thread_id=thread)
            for i, (title, text, kind, thread) in enumerate(rows)]
    return Study.ingest(docs, data_version="fixture", config=Config(
        admission_version=version, identity_only=True, seeds=(query,), use_v2_sentiment=False),
        admission_context={"query": query, "purpose": purpose, "width": width, "rolesVersion": 2} if version >= 5 else None)


def test_target_roles_restore_context_without_promoting_adjacent_scenarios():
    examples = [
        ("Emergency gear checklist", "Packing running shoes, a bottle and a tent.", "incidental"),
        ("Memorial", "He was still wearing his running shoes when I saw him.", "incidental"),
        ("Travel backpack comparison", "My new bag fits two pairs of running shoes.", "incidental"),
        ("Which shoes for football practice?", "Can I use running shoes on artificial grass?", "adjacent"),
        ("Looking for casual office footwear", "I want an everyday shoe that doesn't look like a running shoe.", "adjacent"),
        ("Parcel missing", "My running shoes have still not been delivered by the seller.", "channel"),
        ("Flash sale", "Deal on Merrell running shoes for $79.19, shop now!", "promotion"),
        ("", "My running shoes are too narrow, what do you recommend?", "core"),
        ("Trail running shoe for long runs", "I tried the Speedgoat. The heel feels stiff after a mile.", "core"),
        ("", "I need running shoes for wide feet under 3000.", "core"),
        ("", "Running shoes.", "unknown"),
        ("", "这双跑鞋鞋头太挤，穿了两次就磨脚。", "unknown"),
    ]
    docs = [(title, body, "post", str(i)) for i, (title, body, _) in enumerate(examples)]
    study = study_for(docs)
    for i, row in enumerate(study.rows):
        reference = examples[int(row["source_document_id"])][-1]
        assert row["scope_role"] == reference, (row["title"], row["scope_role"])
        assert (i in study.core) == (reference == "core")
        for span in row["focus_coordinates"]:
            a, b = span["normalized"]
            c, d = span["focus"]
            assert row["focus"][c:d] == row["norm"][a:b]
    assert any("stiff" in row["focus"] for row in study.rows)
    assert study_for(docs, version=4).id != study.id
    assert len(study_for(docs[5:6], purpose="配送与卖家履约投诉").core) == 1
    assert len(study_for(docs[6:7], purpose="Find promotions and deals").core) == 1
    assert len(study_for(docs[-1:], query="跑鞋").core) == 1


def test_expansion_and_thread_inference_need_support_and_respect_exact_selection():
    rows = [
        ("Marathon shoes", "Are the ASICS Novablast 5 a good choice for my race?", "post", "a"),
        ("", "The heel is too narrow for me.", "comment", "a"),
        ("", "The heel is too narrow for me.", "comment", "b"),
        ("", "I love this!", "comment", "a"),
        ("Running shoes", "Need a recommendation for trail running.", "post", "c"),
        ("", "The backpack is really comfortable.", "comment", "c"),
    ]
    exact = study_for(rows)
    expanded = study_for(rows, width="balanced")
    assert {exact.rows[i]["source_document_id"] for i in exact.core} == {"4"}
    assert {expanded.rows[i]["source_document_id"] for i in expanded.core} == {"0", "1", "4"}
    assert expanded.rows[1]["admission"] == "supported_thread_attribute"


def test_scope_roles_partition_all_rows_and_can_be_read_in_exact_mode():
    from zst_archive.analytics import _research_context

    study = study_for([
        ("", "These running shoes are uncomfortable.", "post", "1"),
        ("Parcel missing", "My running shoes were not delivered.", "post", "2"),
        ("Gear checklist", "Packing running shoes with a towel.", "post", "3"),
        ("", "Today the rain stopped.", "post", "4"),
    ])
    data = _research_context(study, {"query": "running shoes", "width": "exact", "rolesVersion": 2})
    nonempty = {k: v for k, v in data["roles"].items() if v["member_count"]}
    assert set(nonempty) == {"core", "channel", "incidental", "unknown"}
    members = [item["document_id"] for ref in nonempty.values() for item in study.resolve_evidence(ref)["items"]]
    assert sorted(members) == sorted(study.by_id)
    assert data["scoredCandidates"] == 0


def test_cache_key_covers_full_review_metadata_and_coverage(monkeypatch):
    from zst_archive import analytics

    monkeypatch.setattr(analytics, "_get_encoder", lambda: None)
    doc = {"source_type": "web", "source_id": "feed", "dataset_id": "dataset", "document_id": "doc",
           "title": "Testing running shoes", "text": "A long introduction. " * 20}
    args = {"documents": [doc], "dataVersion": "cache-fixture", "seeds": ["running shoes"], "admissionVersion": 5,
            "useV2Sentiment": False, "panels": ["P01"]}
    def identity():
        return analytics.analyze_documents_payload(args)["studyId"]
    versions = [identity()]
    assert identity() == versions[0]
    doc["text"] += " The heel is painful."
    versions.append(identity())
    doc["title"] = "Different title about running shoes"
    versions.append(identity())
    args["coverageDays"] = {"2026-08-15": "complete"}
    versions.append(identity())
    doc["thread_id"] = "other-thread"
    versions.append(identity())
    assert len(set(versions)) == 5
