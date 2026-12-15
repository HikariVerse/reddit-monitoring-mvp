"""Local read-only measurement of two concurrent overview requests plus a warm hit.

Run from plugins/zst-archive with PYTHONPATH=.:analytics_core. Use a bounded
container and read-only mount. Only aggregate counts and timings are emitted.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import json
from pathlib import Path
import resource
from tempfile import TemporaryDirectory
import threading
import time

from zst_archive import analytics, query
from zst_archive.packages import discover_packages


def measure(packages, term, limit, mixed):
    entries = []
    start = time.perf_counter()
    active = threading.BoundedSemaphore(2 if mixed else 1)
    stages = {}
    light = {}
    spill_bytes = 0

    def milliseconds():
        return round(1000*(time.perf_counter()-start))

    @contextmanager
    def slot(heavy=True):
        if not active.acquire(blocking=False):
            raise RuntimeError("duplicate owner")
        if heavy:
            entries.append(milliseconds())
        try:
            yield
        finally:
            active.release()

    with TemporaryDirectory(prefix="test-archive-") as root:
        args = dict(version="overview-check",query=f'"{term}"',profile="fast",
                    subreddits=(),from_iso=None,to_iso=None,group_by="group",limit=limit,
                    duckdb_config={"threads":"3","memory_limit":"1500MB","temp_directory":root,
                                   "max_temp_directory_size":"2GB"},
                    include_comments=False,scope_namespace=f"offline-{limit}",accel_mode="off",
                    use_v2_sentiment=False,admission_version=5,window_version=2,
                    analysis_seeds=(term,),online_documents=[],
                    research_context={"query":term,"width":"exact","rolesVersion":2,"targetFactsVersion":2},
                    requested_panels=["P02","P01"],acquire_slot=slot)
        owner = f"owner-{limit}"
        follower = f"copy-{limit}"
        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(analytics.analyze_archive_scope,packages,run_id=owner,**args)
            while not one.done() and not entries:
                time.sleep(.01)
            two = pool.submit(analytics.analyze_archive_scope,packages,run_id=follower,**args)
            while not one.done():
                progress = analytics.get_analysis_progress(owner) or {}
                stage = progress.get("activity","starting")
                stages.setdefault(stage,milliseconds())
                if mixed and stage in ("daily","admission","dedupe") and stage not in light:
                    # Use new identities at each checkpoint to force real work.
                    payload = {"documents":[{"document_id":str(i),"text":f"A short, independent review {i}."}
                                             for i in range(25)], "dataVersion":f"{owner}-{stage}",
                               "identityOnly":True,"useV2Sentiment":False,"panels":["P01","P02"]}
                    small = analytics.analyze_documents_payload(payload,acquire_slot=lambda:slot(False))
                    light[stage] = {"elapsedMs":small["elapsedMs"], "core":small["analyzedDocuments"]}
                try:
                    spill_bytes = max(spill_bytes,sum(p.stat().st_size for p in Path(root).rglob("*") if p.is_file()))
                except FileNotFoundError:
                    pass
                time.sleep(.1)
            first, second = one.result(), two.result()
        warm = analytics.analyze_archive_scope(packages,run_id=f"warm-{limit}",**args)
        assert first["studyId"] == second["studyId"] == warm["studyId"]
        assert first["panels"] == second["panels"] == warm["panels"]
        assert len(entries) == 1
        return dict(requested=limit, cap=first["sampleCap"], matched=first["rawDocuments"],
                    sampled=first["matchedPosts"], core=first["analyzedDocuments"],
                    panels=[p["panel_id"] for p in first["panels"]], owners=len(entries),
                    coldMs=first["elapsedMs"],followerMs=second["elapsedMs"],warmMs=warm["elapsedMs"],
                    stageStartMs=stages,observedSpillBytes=spill_bytes,lightRequests=light,
                    processPeakRSSKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--month", required=True)
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--mix", action="store_true")
    parser.add_argument("--term", default="headphones")
    parser.add_argument("--sizes", nargs="+", type=int, default=[2000,15000])
    args=parser.parse_args()
    packages=[p for p in discover_packages(args.archive) if p.month==args.month]
    if not packages:
        parser.error("No package for requested month")
    for size in args.sizes:
        print(json.dumps(measure(packages,args.term,size,args.mix)),flush=True)
    if args.verify:
        for size in args.sizes:
            spec = query.QuerySpec(query=f'"{args.term}"', limit=size, include_comments=False, allow_unscoped=True)
            config = {"threads":"3","memory_limit":"1500MB"}
            actual = query._select_for_analysis(packages,spec,config=config)
            original = query._VERIFIED_POST_REUSE_LIMIT
            try:
                query._VERIFIED_POST_REUSE_LIMIT = 0
                baseline = query._select_for_analysis(packages,spec,config=config)
            finally:
                query._VERIFIED_POST_REUSE_LIMIT = original
            assert actual == baseline
            print(json.dumps({"requested":size,"sameRowsAndCensus":True}),flush=True)
