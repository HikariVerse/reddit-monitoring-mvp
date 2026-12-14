import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier, Event
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics_core"))

import cpu_runtime as cpu
import v2_runtime
from analysis_core import Config, InputDocument, Study, Filters
from zst_archive.analytics import _archive_trend


def sample(n, **kwargs):
    return Study.ingest([InputDocument("web", "web", "posts", str(i), "Shared discussion with enough words.",
                                       created_utc=1785542400) for i in range(n)], data_version="sample",
                        config=Config(identity_only=True, admission_version=5), **kwargs)


def test_primary_census_not_sample_controls_anomalies(monkeypatch):
    from research import populations
    records = [{"date": f"2026-08-{d:02d}", "count": n} for d, n in ((1, 1), (8, 50))]
    package = SimpleNamespace(month="2026-08", posts_parquet=Path("fixture"))
    monkeypatch.setattr(populations, "parquet_thread_total", lambda *_: [
        ("2026-08", f"2026-08-{d:02d}", 100) for d in range(1, 9)])
    trend = _archive_trend([package], records, 51, "fixture", "2026-08-01", "2026-08-10")
    assert trend["2026-08-02"] == (0, "complete") and trend["2026-08-09"] == (None, "missing")
    stable = []
    for cap in (0, 2, 27):
        s = sample(cap)
        s.archive_trend = trend
        overview = s.run("SL01")["data"]
        assert overview["basis"] == "archive_matches"
        assert sum(day["documents"] or 0 for day in overview["days"]) == cap
        assert overview["archive"]["total"] == 51
        scores = s.run("SL04")
        assert scores["state"] == "exploratory" and scores["reason"]
        assert scores["data"]["eligible_days"] == 1
        assert scores["data"]["anomalies"][0]["date"] == "2026-08-08"
        assert not any("evidence" in str(data) for data in
                       [overview["archive"], scores["data"], s.run("SL15")["data"]])
        assert s.run("SL17")["state"] == "insufficient_data"
        assert s.run("SL01", Filters(groups=("other",)))["data"]["basis"] == "sample"
        stable.append((overview["archive"], scores["data"]))
    assert stable[0] == stable[1] == stable[2]
    partial = _archive_trend([package], records, 51, "fixture", "2026-08-01T04:00:00Z", "2026-08-09")
    assert partial["2026-08-01"] == (1, "partial")
    s = sample(1)
    s.archive_trend = partial
    assert s.run("SL04")["state"] == "insufficient_data"


def test_observed_days_are_not_coverage_and_missing_days_interrupt_history():
    assert sample(2).run("SL04")["data"]["complete_days"] == 0
    coverage = {f"2026-08-{d:02d}": "complete" for d in range(1, 10)}
    s = sample(3, coverage_days=coverage)
    result = s.run("SL04")
    assert result["state"] == "ready" and result["data"]["eligible_days"] == 2
    assert result["data"]["days"][0]["evidence_ref"]["member_count"] == 3
    coverage["2026-08-04"] = "partial"
    partial = sample(3, coverage_days=coverage).run("SL04")
    assert partial["state"] == "insufficient_data" and "7" in partial["reason"]
    assert partial["data"]["days"][-1]["observed_history_days"] == 4
    quality = s.run("SL26")["data"]
    assert quality["dedupe_mode"] == "identity" and quality["kept"] == 1
    assert quality["evidence_ref"]["member_count"] == 3


def test_no_overwritten_model_pass_and_identical_windows_scored_once(monkeypatch):
    calls = []
    def classify(texts, **kwargs):
        calls.append(len(texts))
        return [{"method": "test", "label": "正面"} for _ in texts], {"available": True}
    monkeypatch.setattr(v2_runtime, "classify_sentiment_batch_v2", classify)
    s = sample(3)
    data = s.run("SL09")["data"]
    assert calls == [1] and data["positive"] == 3 and data["runtime"]["appliedDocs"] == 3
    assert s.run("SL07")["data"]["runtime"]["reusedWindows"] == 2 and calls == [1]
    shoe = Study.ingest([InputDocument("web", "web", "posts", "a", "My running shoes are too narrow.")],
                        data_version="shoe", config=Config(admission_version=5, seeds=("running shoes",)))
    data = shoe.run("SL09")["data"]
    assert calls == [1] and data["negative"] == 1 and data["runtime"]["appliedDocs"] == 0
    assert data["runtime"]["skippedReason"] == "product_clauses"
    assert Config(profile="standard").profile == Config(profile="deep").profile == "balanced"


def test_lone_job_borrows_until_a_safe_boundary(monkeypatch):
    monkeypatch.setattr(cpu, "_policy", cpu.CpuPolicy(16, 16, 1, 15, None, "test", None))
    monkeypatch.setenv("BI_MAX_CONCURRENT_JOBS", "2")
    budget = cpu.Budget()
    monkeypatch.setattr(cpu, "SCHEDULER", budget)
    pending, admitted, release = Event(), Event(), Event()

    def second():
        pending.set()
        with budget.job("second"), cpu.operator("two", 15) as granted:
            admitted.set()
            assert release.wait(5)
            return granted

    with ThreadPoolExecutor(max_workers=1) as pool, budget.job("first"):
        with cpu.operator("one", 15) as first:
            assert first == 15
            future = pool.submit(second)
            assert pending.wait(2) and not admitted.wait(.05)
            assert cpu.cpu_workers() == 15
        assert admitted.wait(2)
        with cpu.operator("shared", 15) as shared:
            assert shared == 8
            assert sum(job["workers"] for job in budget.status()["active"]) == 15
            release.set()
        assert future.result(timeout=2) == 7
        assert cpu.cpu_workers() == 15
    assert budget.status()["running_jobs"] == 0


def test_concurrent_rules_do_not_replace_each_others_executor(monkeypatch):
    from research import batching
    monkeypatch.setattr(cpu, "_policy", cpu.CpuPolicy(6, 6, 1, 5, None, "test", None))
    monkeypatch.setenv("BI_MAX_CONCURRENT_JOBS", "2")
    monkeypatch.setattr(batching, "_pool", None)
    sync = Barrier(2)

    def run(n):
        with cpu.SCHEDULER.job("shared-rules"):
            sync.wait(timeout=10)
            parts = batching.ordered_map(sum, list(range(n)), label="sum")
            sync.wait(timeout=30)
            return sum(parts)

    try:
        with ThreadPoolExecutor(max_workers=2) as jobs:
            sizes = [1800, 2800]
            assert list(jobs.map(run, sizes)) == [sum(range(n)) for n in sizes]
    finally:
        if batching._pool:
            batching._pool.shutdown()
