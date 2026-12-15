"""Membership equivalence never changes the predicate used to reopen an original."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

from analysis_core import Study, Config, InputDocument
from analysis_core.study import stable_id


def sample(version):
    return Study.ingest([
        InputDocument("web", "web", "dataset", str(i), text, created_utc=1785542400 + i * 86400)
        for i, text in enumerate(["The launch promotion now only $55, special deal $45.",
                                  "I got this coupon: now only $30.", "My budget is $300."])
    ], config=Config(identity_only=True, admission_version=5), data_version=version)


def test_sets_are_study_scoped_and_claims_keep_the_original_ids():
    s = sample("a")
    x = s.evidence([1, 0], role="left")
    y = s.evidence([0, 1, 1], role="right")
    assert x["membership_key"] == y["membership_key"]
    assert x["id"] == "ev:" + stable_id([s.id, ((0, 1), stable_id({"role": "left"}))])
    assert x["id"] != y["id"]
    assert s.resolve_evidence(y)["predicate"]["role"] == "right"
    assert s.evidence([0, 2])["membership_key"] != x["membership_key"]
    assert sample("other").evidence([0, 1])["membership_key"] != x["membership_key"]
    assert "membership_key" not in s.evidence([])
    assert "membership_key" not in s.external_evidence(3, query="unresolved")


def test_offer_windows_keep_distinct_document_membership_and_date():
    s = sample("example")
    metric = s.run("PR24")["data"]
    anchors = metric["promotion_days"]
    assert anchors
    for row in anchors:
        page = s.resolve_evidence(row["evidence_ref"])
        assert page["total"] == row["documents"] == 1
        assert page["items"][0]["day"] == row["date"]
        assert page["predicate"]["price_role"] == "促销价"
        assert page["items"][0]["claim"]["facts"]


def test_inspection_does_not_merge_generic_issues_with_post_setup_evidence():
    texts = ["After setup my app keeps freezing.", "My app keeps freezing at night.",
             "My app keeps freezing but I fixed it.", "If my app keeps freezing I will call support."]
    s = Study.ingest([InputDocument("web", "web", "test", str(i), text) for i, text in enumerate(texts)],
                     config=Config(identity_only=True, admission_version=5), data_version="incident")
    data = s.run("OD06")["data"]
    assert data["inspection_groups"][0]["documents"] == 2
    row = data["post_setup_groups"][0]
    page = s.resolve_evidence(row["evidence_ref"])
    assert page["total"] == 1
    assert page["items"][0]["claim"]["matches"][0]["sentence"].startswith("After setup")


def test_historical_offer_remains_in_roles_without_becoming_a_dated_campaign():
    s = Study.ingest([InputDocument("web", "web", "test", "past", "Last year this coupon was a deal at $55.",
                                    created_utc=1785542400)],
                     config=Config(identity_only=True, admission_version=5), data_version="historical")
    data = s.run("PR24")["data"]
    assert any(x["role"] == "促销价" for x in data["roles"])
    assert data["promotion_days"] == []


def test_resale_and_speculation_are_not_offer_dates():
    from analysis_core.semantic import _offer_anchor
    assert not _offer_anchor({"context": "I may sell this for a discounted $80."})
    assert not _offer_anchor({"context": "Would this be a good deal for $99?"})
    assert _offer_anchor({"context": "Flash sale, now only $85."})


def test_same_theme_with_distinct_symptoms_replays_only_the_selected_cue():
    texts = ["My app keeps freezing. My app crashed twice.", "My app crashed again during launch.",
             "I need a bigger desk because my new display is too big."]
    s = Study.ingest([InputDocument("web", "web", "test", str(i), text) for i, text in enumerate(texts)],
                     config=Config(identity_only=True, admission_version=5), data_version="symptom")
    rows = s.run("OD06")["data"]["inspection_groups"]
    assert {r["name"]: r["documents"] for r in rows} == {"闪退或崩溃": 2, "卡死": 1}
    for row in rows:
        page = s.resolve_evidence(row["evidence_ref"])
        assert page["predicate"]["symptom"] == row["name"]
        for item in page["items"]:
            assert [m["raw"] for m in item["claim"]["matches"]] == [
                "keeps freezing" if row["name"] == "卡死" else "crashed"]


def incidents(texts, seed="", group=""):
    study = Study.ingest([
        InputDocument("reddit_archive", "reddit_archive", "set", str(i), text, group=group, thread_id=str(i))
        for i, text in enumerate(texts)
    ], config=Config(identity_only=True, admission_version=5), data_version="attribution")
    if seed:
        # Keep the admission pool fixed to deliberately include off-topic
        # clauses and counterfactuals while testing post-admission attribution.
        from dataclasses import replace
        study.config = replace(study.config, seeds=(seed,))
    metric = study.run("OD06")["data"]
    matched = {}
    for row in metric["inspection_groups"]:
        page = study.resolve_evidence(row["evidence_ref"])
        assert page["total"] == row["documents"]
        for item in page["items"]:
            assert item["claim"]["matches"]
            for hit in item["claim"]["matches"]:
                assert item["focus"][hit["start"]:hit["end"]] == hit["raw"]
        matched[row["name"]] = {int(item["source_document_id"]) for item in page["items"]}
    return study, matched


def test_normal_charging_remains_descriptive_not_failure_and_saved_refs_still_resolve():
    texts = ["I need to charge my tablet twice a day.", "My tablet won't charge.",
             "My tablet has a charging issue.", "I have to charge my tablet three times a day."]
    s, groups = incidents(texts)
    assert groups == {"充电故障": {1}}
    descriptive = s.run("OD06")["data"]["support"]["documents"]
    assert descriptive > 1
    ids = tuple(i for i in s.core if str(s.rows[i]["source_document_id"]) in {"0","1","2","3"})
    old = "ev:" + stable_id([s.id, (ids, stable_id(dict(pain_theme="续航与充电", inspection="inspection", symptom="充电故障")))])
    assert s.resolve_evidence(old)["total"] == 4


def test_incidents_follow_direct_subject_or_one_unbroken_reference_not_other_devices():
    _, groups = incidents([
        "My headset won't charge.",
        "I bought this headset. It stopped working.",
        "I like this headset. My old tablet won't charge.",
        "My headset is fine but my other speaker won't charge.",
        "My headset works. My laptop broke down. It stopped working.",
        "My headset and my camera won't charge.",
        "My tablet stopped working so I got this headset.",
        "My headset won't charge? Any tips?",
        "My headset stopped working. Buy now with my discount code.",
        "If my headset stopped working I would try again.",
        "I heard that this headset stopped working.",
        "My headset never stopped working.",
        "My headset stopped working but I fixed it.",
        "My sister said her headset stopped working.",
        "I watched my headset crash to the floor.",
        "My colleague told me that her headset would not charge.",
        "I was cleaning the headset and I heard a crash.",
    ], "headset")
    assert groups == {"充电故障": {0}, "停止工作": {1}}


def test_community_alias_does_not_make_a_competing_brand_a_witness():
    _, groups = incidents(["My Sony earbuds stopped charging.",
                           "My Bose earbuds stopped charging.", "My speaker stopped charging."], group="bose")
    assert groups == {"充电故障": {1}}


def test_appliance_outages_do_not_promote_cooking_questions_or_similes():
    _, groups = incidents([
        "My countertop oven stopped heating yesterday.",
        "My countertop oven won't start.",
        "I used a countertop oven and the recipe failed.",
        "My countertop oven cooks a frozen meal.",
        "I had a defective countertop oven in mind.",
        "Will my countertop oven stop working?",
        "The countertop oven stopped heating.",
        "My countertop oven broke down. Use my code for a discount.",
    ], "countertop oven")
    assert groups == {"无法加热": {0}, "无法启动": {1}}


def test_setup_timing_is_separate_from_accessories_and_v2_snapshots_still_replay():
    study, groups = incidents([
        "After using that same charging setup my tablet stopped charging.",
        "After initial setup my tablet stopped charging.",
        "Since I installed the update my tablet stopped charging.",
        "I bought this tablet. Its separate charger stopped working.",
        "I bought this tablet. It stopped working after setting it up.",
    ], "tablet")
    assert groups == {"充电故障": {0,1,2}, "停止工作": {4}}
    post = study.run("OD06")["data"]["post_setup_groups"]
    current = {r["name"]:{int(x["source_document_id"]) for x in
                          study.resolve_evidence(r["evidence_ref"])["items"]} for r in post}
    assert current == {"充电故障": {1,2}, "停止工作": {4}}
    previous = dict(pain_theme="续航与充电", inspection="post_setup", symptom="充电故障", incident_version=2)
    ids = tuple(i for i in study.core if study.rows[i]["source_document_id"] in {"0","1"})
    legacy = "ev:" + stable_id([study.id, (ids, stable_id(previous))])
    old = study.resolve_evidence(legacy)
    assert {d["source_document_id"] for d in old["items"]} == {"0","1"}
    assert all(d["claim"]["matches"][0]["post_setup"] for d in old["items"])


def test_watching_an_unrelated_failure_is_not_direct_ownership():
    _, groups = incidents(["I saw a tablet that stopped charging.", "My tablet stopped charging.",
                           "I saw a tablet on the shelf. It stopped charging.",
                           "I bought this tablet. It stopped charging."])
    assert groups == {"充电故障": {1,3}}


def test_attempt_then_immediate_failure_is_unscoped_evidence_only():
    cases = ["Now I'm trying to charge it like usual, but it won't charge.",
             "I tried charging it, but it won't charge.",
             "I tried charging it. It won't charge.",
             "I tried charging it but my friend's watch won't charge.",
             "I tried charging it but its separate charger won't charge.",
             "I tried charging it but it stopped working.",
             "I tried charging it twice today."]
    _, groups = incidents(cases)
    assert groups == {"充电故障": {0, 1}}
    assert incidents(cases, "headset")[1] == {}
