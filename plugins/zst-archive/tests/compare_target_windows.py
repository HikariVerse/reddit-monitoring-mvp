"""Offline paired diagnostic. Reads the chosen monthly package and prints counts only.

Run with PYTHONPATH=.:analytics_core from plugins/zst-archive. No original
passages, document identifiers, or author information leave the process.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parents[1] / 'analytics_core'))
from analysis_core.semantic import _attributed_window, _sentiment_target_window
from research.relevance import pattern
import v2_runtime
from zst_archive import analytics
from zst_archive.packages import discover_packages

# Separate from the blender regression examples. No tuning on these cases.
CHECKS = [
    ('travel adapter', 'The travel adapter worked perfectly, but the hotel was terrible.', '正面'),
    ('travel adapter', 'The travel adapter was awful, but my other charger worked perfectly.', '负面'),
    ('travel adapter', 'Does this travel adapter break easily?', 'skip'),
    ('travel adapter', 'If this travel adapter failed I would be really upset.', 'skip'),
    ('travel adapter', 'I got my travel adapter. It is absolutely brilliant.', '正面'),
    ('travel adapter', 'My travel adapter is not reliable at all.', '负面'),
    ('旅行转换器', '旅行转换器非常好用，但是另一件商品让我很失望。', '正面'),
    ('旅行转换器', '这个旅行转换器一点也不好用。', '负面'),
    ('旅行转换器', '旅行转换器是不是容易坏？', 'skip'),
    ('旅行转换器', '如果旅行转换器坏了，那就太糟糕了。', 'skip'),
    ('旅行转换器', '我买了一个旅行转换器。它的质量太差了。', '负面'),
    ('旅行转换器', '这个旅行转换器真不错。朋友的充电头质量太差了。', '正面'),
]


def classify(windows, mode):
    chosen = [s for s in windows if s]
    output, stats = v2_runtime.classify_sentiment_batch_v2(chosen, mode)
    if len(output) != len(chosen) or not stats.get("available"):
        raise RuntimeError("Local sentiment inference unavailable")
    it = iter(output)
    return [next(it)["label"] if s else "skip" for s in windows], stats


def compare(items):
    legacy = [_sentiment_target_window(text, (term,)) for term, text, _ in items]
    revised = [_attributed_window(text, pattern([term])) for term, text, _ in items]
    report = {"items": len(items), "windowsChanged": sum(a!=b for a,b in zip(legacy,revised)),
              "abstentions": revised.count("")}
    outputs = {}
    for mode in ("off", "prefer_gpu"):
        before = v2_runtime._query_nvidia_smi().get("vramFreeMb") if mode=="prefer_gpu" else None
        model = v2_runtime.get_sentiment_model(mode)
        if not model:
            raise RuntimeError("Local model not found")
        stats = {"sessionLoadMs":model.load_ms, "device":model.device, "weight":model.weight_file}
        classify(["A simple warmup before running the two variants."],mode)
        if before is not None:
            stats.update(vramFreeBeforeMb=before,vramFreeWarmMb=v2_runtime._query_nvidia_smi().get("vramFreeMb"))
        for version, windows in (("legacy",legacy),("bounded",revised)):
            labels, meta = classify(windows,mode)
            outputs[mode,version]=labels
            directions={i for i,label in enumerate(labels) if label in {"正面","负面"}}
            metrics={"modelMs":meta["elapsedMs"],"classified":meta["scoredDocs"],
                     "actualDevice":meta["device"],"fallback":bool(meta.get("fallbackReason")),
                     "directional":len(directions),"labels":dict(Counter(labels))}
            if items[0][-1]:
                metrics["matches"]=sum(label==item[-1] for item,label in zip(items,labels))
            if version=="legacy":
                baseline=directions
            else:
                metrics["entered"]=len(directions-baseline)
                metrics["left"]=len(baseline-directions)
                metrics["flipped"]=sum(outputs[mode,"legacy"][i]!=labels[i] for i in baseline & directions)
            stats[version]=metrics
        report[mode]=stats
    report["deviceDisagreements"]=sum(a!=b for a,b in zip(outputs["off","bounded"],outputs["prefer_gpu","bounded"]))
    return report


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--month", required=True)
    parser.add_argument("--limit",type=int,default=50)
    args=parser.parse_args()
    packages=[p for p in discover_packages(args.archive) if p.month==args.month]
    if not packages:
        parser.error("No package for requested month")
    print(json.dumps({"bilingual":compare(CHECKS)},ensure_ascii=False),flush=True)
    for term in ("baby monitor", "dash cam", "air purifier", "electric toothbrush"):
        result=analytics.analyze_archive_scope(packages, version="offline-check",query=f'"{term}"',profile="fast",
            subreddits=(), from_iso=None, to_iso=None, group_by="group", limit=args.limit,duckdb_config={"threads":"2"},
            include_comments=False,scope_namespace=term,accel_mode="off", use_v2_sentiment=False, admission_version=5,
            analysis_seeds=(term,),research_context={"query":term,"width":"exact","rolesVersion":2,"targetFactsVersion":2},
            requested_panels=["P01"])
        study=analytics._load_cached_study(result["studyId"])
        items=[(term,study.rows[i]["focus"],None) for i in study.core]
        print(json.dumps({"term":term,"matched":result["rawDocuments"],"read":result["matchedPosts"],
                          "result":compare(items) if items else None},ensure_ascii=False),flush=True)
