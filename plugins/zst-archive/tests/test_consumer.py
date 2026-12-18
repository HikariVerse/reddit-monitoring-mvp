from types import SimpleNamespace
import pytest

from zst_archive.consumer import extract, task_for
from zst_archive.consumer_retrieval import retrieve


def study_for(texts):
    rows = [
        dict(
            text=text,
            kind="comment",
            author_key=str(i),
            thread_id=str(i),
            day="2026-08-09",
            group=str(i % 2),
        )
        for i, text in enumerate(texts)
    ]

    def evidence(ids, **kwargs):
        return dict(id=",".join(map(str, ids)) + ":" + str(kwargs), member_count=len(ids))

    return SimpleNamespace(rows=rows, core=list(range(len(rows))), evidence=evidence)


@pytest.fixture(autouse=True)
def isolate(monkeypatch):
    monkeypatch.delenv("CONSUMER_E5_DIR", raising=False)


@pytest.mark.parametrize(
    "prompt", ["退货原因", "why do buyers return products?", "寄回卖家", "sent it back", "退掉的理由"]
)
def test_invariant(prompt):
    study = study_for(
        [
            "I returned the camping light because the switch broke.",
            "I sent it back because the zipper leaked.",
            "I returned home after testing the camera.",
            "My robot returned to the dock.",
            "I never returned the chair.",
            "I might return it tomorrow.",
            "I received a full refund without shipping anything.",
            "I have returned it for a replacement.",
            "My problem returned a week later.",
            "我已经退货了。",
            "I returned the call because nobody answered.",
            "If I returned the shoes I would order another size.",
            "I returned it for repair.",
            "I wish I had returned it.",
            "> I returned the charger because it failed.",
        ]
    )
    data = extract(study, dict(query="equipment", purpose=prompt))
    assert data["task"] == "returns"
    assert data["counts"]["returned"] == 3
    assert data["counts"]["refund"] == 1
    assert data["counts"]["exchange"] == 1
    assert data["counts"]["relapse"] == 1
    for item in data["examples"]:
        source = study.rows[int(item["ref"]["id"].split(":")[0])]
        assert item["quote"] in source["text"]
        assert item["cause"] in item["quote"]


def test_timeline_no_mixing_and_repeated_post():
    texts = [
        "I bought the charger.",
        "I tried to return it.",
        "I returned the charger because its battery died after a month.",
        "I received a full refund.",
        "I bought a different brand.",
    ]
    study = study_for(texts + [texts[2]])
    for row in study.rows[:4]:
        row.update(author_key="A", thread_id="1")
    study.rows[5]["author_key"] = "A"
    study.rows[4]["thread_id"] = "1"
    rev = extract(study, dict(query="charger returns"))
    assert rev["merged"] == 1 and rev["counts"]["returned"] == 1
    assert [j["kind"] for j in rev["examples"][0]["journey"]] == ["bought", "intent", "returned", "refund"]
    assert rev["examples"][0]["cause"] == "its battery died after a month"
    assert rev["trace"]["fallback"] == "not_configured"


def test_no_leakage_and_alternatives():
    study = study_for(
        [
            "I returned my Roomba and bought a Dreame X50.",
            "I returned a lawnmower because it was broken.",
            "I returned my other product because it broke.",
        ]
    )
    study.core = [0, 1]
    data = extract(study, dict(query="robot vacuum returns"))
    assert data["counts"]["returned"] == 1 and data["examples"][0]["product"] == "Roomba"
    assert "other product" not in str(data)


def test_leave_largest_group_out():
    study = study_for(["I returned it because my battery died after one week."] * 4)
    review = extract(study, dict(query="returns"))
    assert review["patterns"][0]["remaining"] == 2
    assert review["patterns"][0]["threads"] == 4


def test_open_vocabulary_and_abstention():
    study = study_for(
        [
            "My tent has a delaminated rainfly.",
            "I also found a delaminated rainfly.",
            "The tent entrance is wider.",
        ]
    )
    result = extract(study, dict(query="tent", purpose="why return?"))
    assert not result["counts"].get("returned")
    assert result["trace"]["matches"]
    assert all(x["threads"] >= 2 for x in result["trace"]["clusters"])
    assert extract(study_for([]), dict(query="returns"))["examples"] == []
