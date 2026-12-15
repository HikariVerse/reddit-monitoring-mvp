"""Attribution regression cases. Use artificial text only, never user documents."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "analytics_core"))
from analysis_core.semantic import _attributed_window
from research.relevance import pattern


@pytest.mark.parametrize("text, result", [
    ("The blender is fine, but my old kettle was awful.", "The blender is fine"),
    ("The kettle was awful, but the blender is perfect.", "the blender is perfect."),
    ("Could the blender be unsafe?", ""),
    ("I am worried that the blender might be noisy.", ""),
    ("The blender is not good.", "The blender is not good."),
    ("I bought this blender. It broke in a week.", "I bought this blender. It broke in a week."),
    ("I bought this blender. My kettle broke in a week.", "I bought this blender."),
    ("这台搅拌机很好用，但是另一台水壶质量很差。", "这台搅拌机很好用"),
    ("搅拌机会不会太吵？", ""),
    ("买了搅拌机。它很快就坏了。", "买了搅拌机。它很快就坏了。"),
    ("这款搅拌机并不好用。", "这款搅拌机并不好用。"),
])
def test_attributed_window_is_a_contiguous_target_span(text, result):
    actual = _attributed_window(text, pattern(["blender", "搅拌机"]))
    assert actual == result
    assert actual in text


def test_no_pronoun_jump_across_removed_context():
    from analysis_core.semantic import _row_window
    focus = "I bought a blender.\nIt broke."
    row = {"focus":focus, "norm":"I bought a blender. I tried a kettle. It broke.",
           "focus_coordinates":[{"focus":[0,19],"normalized":[0,19]}, {"focus":[20,29],"normalized":[38,47]}]}
    assert _row_window(row, pattern(["blender"])) == "I bought a blender."


@pytest.mark.parametrize("fail_cpu", [False, True])
def test_gpu_failure_falls_back_once_without_leaking_input(monkeypatch, fail_cpu):
    import v2_runtime as runtime
    calls = []

    class Model:
        weight_file = "fixture"
        fallback_reason = None
        load_ms = 10

        def __init__(self, device):
            self.device = device

        def predict_probs(self, texts):
            calls.append(self.device)
            if self.device == "gpu" or fail_cpu:
                raise RuntimeError("do not disclose")
            return [{"positive":0.92,"negative":0.04,"neutral":0.04} for _ in texts]

    monkeypatch.setattr(runtime, "_SENTIMENT_SESSIONS", {d:Model(d) for d in ("gpu","cpu")})
    monkeypatch.setattr(runtime, "_SENTIMENT_META", {})
    monkeypatch.setattr(runtime, "resolve_v2_model_dir", lambda _: Path("."))
    monkeypatch.setattr(runtime, "probe_gpu", lambda: {"gpuAvailable":True})
    sample = ["My blender is wonderful."]
    labels, stats = runtime.classify_sentiment_batch_v2(sample, "prefer_gpu")
    assert "do not disclose" not in str(stats)
    if fail_cpu:
        assert not labels and stats["device"] == "rule_fallback"
    else:
        assert labels[0]["label"] == "正面" and stats["device"] == "cpu"
        assert stats["sessionLoadMs"] == 10
        assert runtime.classify_sentiment_batch_v2(sample, "prefer_gpu")[1]["fallbackReason"]
        assert runtime.classify_sentiment_batch_v2(sample, "off")[1]["fallbackReason"] is None
        assert calls == ["gpu","cpu","cpu","cpu"]


def test_worker_version_and_cache_isolation(monkeypatch):
    import v2_runtime
    from zst_archive import analytics
    monkeypatch.setattr(analytics, "_get_encoder", lambda: None)
    captured = []

    def classify(windows, **kwargs):
        captured.append(windows)
        return [{"label":"正面","score":1,"pos":1,"neg":0,"method":"fake"} for _ in windows], {"available":True}

    monkeypatch.setattr(v2_runtime, "classify_sentiment_batch_v2", classify)
    payload = {"dataVersion":"test-target-window", "admissionVersion":5, "seeds":["blender"],
               "panels":["P09"], "researchContext":{"query":"blender","rolesVersion":2,"targetFactsVersion":2},
               "documents":[{"document_id":str(i),"source_type":"x","text":text} for i,text in enumerate([
                    "The blender is great, but my kettle was awful.", "Would this blender break easily?"])]}
    old = analytics.analyze_documents_payload(payload)
    new = analytics.analyze_documents_payload({**payload, "windowVersion":2})
    assert old["windowVersion"] == 1 and new["windowVersion"] == 2
    assert old["studyId"] != new["studyId"]
    assert analytics.analyze_documents_payload(payload)["studyId"] == old["studyId"]
    assert len(captured) == 2 and len(captured[-1]) == 1 and "kettle" not in captured[-1][0]
    study = analytics._load_cached_study(new["studyId"])
    assert study._v2_sentiment_meta["unassertedDocs"] == 1
    rules = analytics.analyze_documents_payload({**payload, "windowVersion":2, "useV2Sentiment":False})
    assert analytics._load_cached_study(rules["studyId"])._v2_sentiment_meta["unassertedDocs"] == 1
