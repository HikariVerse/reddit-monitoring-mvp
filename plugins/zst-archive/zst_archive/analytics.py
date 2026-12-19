"""First-batch business analytics adapter (potion-analysis-core) for R4 & Explore service."""
from __future__ import annotations

from collections import OrderedDict
from contextlib import ExitStack, nullcontext
from functools import wraps
from dataclasses import replace
from datetime import datetime, timezone, timedelta
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
import threading
import time
from typing import Any

from .packages import MonthPackage
from .query import QuerySpec, select_archive_for_analysis

def _host_ram_gb() -> float:
    try:
        import psutil
        return psutil.virtual_memory().total / (1024 ** 3)
    except Exception:
        return 4.0


_HIGH_RAM = _host_ram_gb() >= 16.0
MAX_ARCHIVE_ANALYSIS_DOCS = int(os.environ.get("ARCHIVE_MAX_ANALYSIS_DOCS") or (15000 if _HIGH_RAM else 10000))
MAX_STUDY_CACHE = int(os.environ.get("ARCHIVE_MAX_STUDY_CACHE") or (16 if _HIGH_RAM else 4))
MAX_RESULT_CACHE = int(os.environ.get("ARCHIVE_MAX_RESULT_CACHE") or (32 if _HIGH_RAM else 8))
# Study count alone does not bound retention when one request includes comments
# on thousands of posts. Always retain the latest result for evidence drilldown.
MAX_CACHED_ROWS = int(os.environ.get("ARCHIVE_MAX_CACHED_ROWS") or (60000 if _HIGH_RAM else 20000))
MAX_PROGRESS_CACHE = 64
PANEL_IDS = ("P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08", "P09", "P10", "P11", "P12", "P13", "P14")
PANEL_TITLES = {
    "P01": "讨论规模与覆盖",
    "P02": "语料去重与质量",
    "P03": "分组与互动分布",
    "P04": "特征词与多词搭配",
    "P05": "主题结构与代表内容",
    "P06": "主题时间分布",
    "P07": "声量异常与事件",
    "P08": "异常事件生命周期",
    "P09": "情感与正负口碑",
    "P10": "主动需求与显式诉求",
    "P11": "需求与痛点聚类",
    "P12": "价格与购买决策",
    "P13": "品牌格局与竞品比较",
    "P14": "品牌属性口碑、场景与变通",
}

_CORE_DIR = Path(__file__).resolve().parent.parent / "analytics_core"
_STUDY_LOCK = threading.Lock()
_STUDY_CACHE: OrderedDict[str, Any] = OrderedDict()
_RESULT_LOCK = threading.Lock()
_RESULT_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
_PROGRESS_LOCK = threading.Lock()
_PROGRESS_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
_ENCODER_LOCK = threading.Lock()
_ENCODER_LOADED = False
_ENCODER: Any = None


def _update_progress(run_id: str | None, **fields: Any) -> None:
    if not run_id:
        return
    with _PROGRESS_LOCK:
        entry = _PROGRESS_CACHE.get(run_id) or {
            "runId": run_id,
            "stage": "retrieving",
            "stageLabel": "正在召回匹配数据",
            "percent": 5,
            "completedPanels": [],
            "totalPanels": len(PANEL_IDS),
            "currentPanel": None,
            "rawDocuments": None,
            "analyzedDocuments": None,
            "startedAt": time.time(),
        }
        entry.update(fields)
        entry["activity"] = fields.get("activity", entry["stage"])
        entry["elapsedMs"] = int((time.time() - entry["startedAt"]) * 1000)
        _PROGRESS_CACHE[run_id] = entry
        _PROGRESS_CACHE.move_to_end(run_id)
        while len(_PROGRESS_CACHE) > MAX_PROGRESS_CACHE:
            _PROGRESS_CACHE.popitem(last=False)


# Milestones correspond to completed work, not wall time. Keep FTS candidates,
# matched primary posts and sampled documents separate all the way to the UI.
_ARCHIVE_MILESTONES = {
    "recall": (11, "正在检索归档索引"),
    "recalled": (14, "已取得归档候选"),
    "verify": (16, "正在核对原文中的短语和排除条件"),
    "daily": (22, "正在统计每日命中"),
    "sample": (25, "正在按日期分配样本"),
    "posts": (27, "正在载入抽样原文"),
    "comments": (30, "正在载入关联评论"),
    "selected": (32, "主检索样本已载入"),
}


def _archive_progress(run_id, activity, count):
    percent, label = _ARCHIVE_MILESTONES[activity]
    key = {"recalled": "archiveCandidates", "sample": "archiveMatches", "posts": "selectedPosts",
           "selected": "selectedPosts"}.get(activity)
    counts = {key: count} if key and count is not None else {}
    _update_progress(run_id, stage="retrieving", activity=activity, percent=percent, stageLabel=label, **counts)


def _ingest_progress(run_id, activity):
    percent, label = {"admission": (40, "正在核对研究对象与语境"),
                      "dedupe": (46, "正在识别重复原文")}[activity]
    _update_progress(run_id, stage="ingesting", activity=activity, percent=percent, stageLabel=label)


def get_analysis_progress(run_id: str) -> dict[str, Any] | None:
    with _PROGRESS_LOCK:
        entry = _PROGRESS_CACHE.get(run_id)
        if entry is None:
            return None
        snapshot = dict(entry)
        if snapshot["stage"] != "completed":
            snapshot["elapsedMs"] = int((time.time() - snapshot["startedAt"]) * 1000)
        snapshot.pop("startedAt", None)
        return snapshot


def _ensure_core_path() -> None:
    core_str = str(_CORE_DIR)
    if _CORE_DIR.is_dir() and core_str not in sys.path:
        sys.path.insert(0, core_str)


def analytics_runtime_status() -> dict[str, Any]:
    """Honest runtime probe: real spacy.load('en_core_web_sm') + real ONNX CPU/GPU & VRAM status."""
    _ensure_core_path()
    try:
        import analysis_core  # noqa: F401
        deps_ok = True
    except Exception:
        deps_ok = False
    v2_info: dict[str, Any] = {}
    balanced_ok = False
    try:
        import v2_runtime

        v2_info = v2_runtime.runtime_health()
        import vaderSentiment  # noqa: F401
        import jieba  # noqa: F401
        balanced_ok = bool(v2_info.get("spacyEnReady"))
    except Exception:
        balanced_ok = False
    model_dir = _resolve_model_dir()
    with _RESULT_LOCK, _STUDY_LOCK:
        cache_info = {"studies":len(_STUDY_CACHE), "results":len(_RESULT_CACHE), "inFlight":len(_ANALYSES),
                      "retainedRows":sum(len(study.rows) for study in _STUDY_CACHE.values()),
                      "rowBudget":MAX_CACHED_ROWS}
    return {
        "available": deps_ok,
        "analysisCache": cache_info,
        "potionModelReady": bool(model_dir),
        "balancedReady": balanced_ok,
        "panels": list(PANEL_IDS),
        "v2Runtime": v2_info,
    }


def warmup_runtime(packages: list[MonthPackage] | None = None) -> None:
    """Background warmup of Potion encoder, V2 ONNX sentiment session, and DuckDB parquet metadata."""
    try:
        _get_encoder()
        _ensure_core_path()
        import v2_runtime

        v2_runtime.probe_spacy_en()
        v2_runtime.get_sentiment_model()
        if packages:
            from research.populations import parquet_thread_total

            for pkg in packages[:6]:
                parquet_thread_total((pkg.posts_parquet.as_posix(), "warmup"), pkg.month, ())
    except Exception:
        pass


def _resolve_model_dir() -> Path | None:
    candidates: list[Path] = []
    env_dir = os.environ.get("EXPLORE_POTION_MODEL_DIR") or os.environ.get("POTION_MODEL_DIR")
    if env_dir:
        candidates.append(Path(env_dir))
    plugin_root = Path(__file__).resolve().parent.parent
    candidates.append(plugin_root / "models" / "potion-int8")
    candidates.append(plugin_root.parent.parent / "output" / "首批分析能力集成交接" / "models" / "potion-int8")
    for path in candidates:
        if (path / "model.safetensors").is_file() and (path / "tokenizer.json").is_file():
            return path
    return None


def _get_encoder() -> Any:
    global _ENCODER_LOADED, _ENCODER
    with _ENCODER_LOCK:
        if _ENCODER_LOADED:
            return _ENCODER
        _ENCODER_LOADED = True
        model_dir = _resolve_model_dir()
        if not model_dir:
            _ENCODER = None
            return None
        try:
            _ensure_core_path()
            from model_runtime import PotionINT8Encoder

            eager = os.environ.get("POTION_EAGER_DEQUANT", "auto").strip().lower()
            use_eager = _HIGH_RAM if eager == "auto" else eager in ("1", "true", "yes")
            _ENCODER = PotionINT8Encoder(str(model_dir), eager_dequant=use_eager)
        except Exception:
            _ENCODER = None
        return _ENCODER


_ANALYSES: dict[str, threading.Event] = {}


def _managed_analysis(fn):
    """Guarantee wakeup and lease release on errors and client disconnects."""
    @wraps(fn)
    def run(*args, **kwargs):
        with ExitStack() as resources:
            return fn(*args, **kwargs, _resources=resources)
    return run


def _finish_analysis(key):
    with _RESULT_LOCK:
        _ANALYSES.pop(key).set()


def _lookup_or_acquire(resources, key, run_id, check_client, acquire_slot, started):
    # Acquire the computation slot only after a miss. A follower can still
    # disconnect independently. If the leader aborts, elect a new leader.
    waiting = False
    while key:
        _checkpoint(check_client)
        with _RESULT_LOCK:
            cached = _RESULT_CACHE.get(key)
            if cached is not None and _load_cached_study(cached["studyId"]) is not None:
                _RESULT_CACHE.move_to_end(key)
                elapsed = round((time.perf_counter() - started) * 1000)
                _update_progress(run_id, stage="completed", stageLabel="已复用相同研究结果" if waiting else "命中分析缓存，立即返回",
                                 percent=100, cached=True, analyzedDocuments=cached["analyzedDocuments"])
                return {**cached, "elapsedMs":elapsed}
            pending = _ANALYSES.get(key)
            if pending is None:
                _ANALYSES[key] = threading.Event()
                resources.callback(_finish_analysis, key)
                break
        if not waiting:
            _update_progress(run_id, stage="retrieving", stageLabel="已有相同研究正在计算，等待复用结果", percent=5)
            waiting = True
        while not pending.wait(timeout=0.25):
            _checkpoint(check_client)
    if acquire_slot:
        resources.enter_context(acquire_slot())
    return None


def _cache_study(key, study, result):
    # A second profile may register other evidence references even if study
    # identity is unchanged. Never pair a stale panel with the new registry.
    with _RESULT_LOCK, _STUDY_LOCK:
        _STUDY_CACHE[study.id] = study
        _STUDY_CACHE.move_to_end(study.id)
        def size(item):
            lens=getattr(item,'_artifacts',{}).get("consumer_corpus")
            return len(item.rows)+(len(lens.rows) if lens else 0)
        rows = sum(size(item) for item in _STUDY_CACHE.values())
        while (len(_STUDY_CACHE) > max(0, MAX_STUDY_CACHE) or
               (len(_STUDY_CACHE) > 1 and rows > MAX_CACHED_ROWS)):
            _, removed = _STUDY_CACHE.popitem(last=False)
            rows -= size(removed)
        stale = [k for k, v in _RESULT_CACHE.items() if v["studyId"] == study.id or v["studyId"] not in _STUDY_CACHE]
        for old in stale:
            _RESULT_CACHE.pop(old)
        if study.id in _STUDY_CACHE:
            _RESULT_CACHE[key] = result
            _RESULT_CACHE.move_to_end(key)
        while len(_RESULT_CACHE) > max(0, MAX_RESULT_CACHE):
            _RESULT_CACHE.popitem(last=False)


def _load_cached_study(study_id: str) -> Any | None:
    with _STUDY_LOCK:
        study = _STUDY_CACHE.get(study_id)
        if study is not None:
            _STUDY_CACHE.move_to_end(study_id)
        return study


def _checkpoint(check_client, callback=None, *args):
    if check_client is not None:
        check_client()
    if callback is not None:
        callback(*args)


def _run_panels(study: Any, panel_ids: tuple[str, ...] = PANEL_IDS, run_id: str | None = None, check_client=None) -> list[dict[str, Any]]:
    results = []
    completed: list[str] = []
    total = max(1, len(panel_ids))
    for idx, pid in enumerate(panel_ids):
        _checkpoint(check_client)
        pct = 50 + int((idx / total) * 45)
        _update_progress(
            run_id,
            stage="computing_panels",
            stageLabel=f"正在分析「{PANEL_TITLES.get(pid, pid)}」（{idx + 1}/{total}）",
            percent=pct,
            currentPanel=pid,
            completedPanels=list(completed),
            totalPanels=total,
        )
        results.append(study.panel(pid))
        completed.append(pid)
    _update_progress(
        run_id,
        stage="finalizing",
        stageLabel="正在核对分析结果与原文索引",
        percent=96,
        currentPanel=None,
        completedPanels=list(completed),
        totalPanels=total,
    )
    return results


def _reddit_identity(kind: str, identifier: str) -> str:
    if kind not in ("post", "comment"):
        return ""
    key = identifier.strip().lower().removeprefix(f"reddit:{kind}:")
    prefix = "t1_" if kind == "comment" else "t3_"
    if not re.fullmatch(r"(?:t[13]_)?[a-z0-9]+", key) or (
        key.startswith(("t1_", "t3_")) and not key.startswith(prefix)
    ):
        return ""
    return f"reddit:{kind}:{key.removeprefix(prefix)}"


def _parse_input_documents(raw_docs, *, reddit_only=False):
    from analysis_core import InputDocument

    if not isinstance(raw_docs, list):
        raise ValueError("documents must be a list")
    docs = []
    for item in raw_docs:
        if not isinstance(item, dict) or (reddit_only and item.get("source_type") != "reddit"):
            continue
        kind = str(item.get("kind") or "post")
        canonical = _reddit_identity(kind, str(item.get("source_document_id") or "")) if reddit_only else ""
        thread_id = str(item.get("thread_id") or "")
        if reddit_only:
            thread_id = (_reddit_identity("post", thread_id) if kind == "comment" else canonical) or thread_id
        docs.append(InputDocument(
            source_id=str(item.get("source_id") or "system"),
            source_type=str(item.get("source_type") or "unknown"),
            dataset_id=str(item.get("dataset_id") or "default"),
            document_id=str(item.get("document_id") or ""),
            text=str(item.get("text") or ""),
            thread_id=thread_id,
            parent_id=str(item.get("parent_id") or ""),
            author_key=str(item.get("author_key") or ""),
            group=str(item.get("group") or ""),
            kind=kind,
            created_utc=item.get("created_utc"),
            created_day=str(item.get("created_day") or ""),
            observed_at=item.get("observed_at"),
            title=str(item.get("title") or ""),
            url=str(item.get("url") or ""),
            language=str(item.get("language") or ""),
            engagement_channels=item.get("engagement_channels") if isinstance(item.get("engagement_channels"), dict) else None,
            canonical_id=canonical,
        ))
    return docs


def _merge_reddit_documents(archive_docs, online_docs):
    def observation_rank(item):
        return (item.observed_at if item.observed_at is not None else -1,
                item.source_type == "reddit", item.document_id)

    selected = {}
    for doc in (*archive_docs, *online_docs):
        key = doc.canonical_id or (doc.source_id, doc.dataset_id, doc.document_id)
        old = selected.get(key)
        if old is None:
            selected[key] = doc
            continue
        newest = max((old, doc), key=observation_rank)
        # A sparse new observation can still carry the newest counters.
        richest = max((old, doc), key=lambda item: (len(item.text), observation_rank(item)))
        selected[key] = replace(newest, text=richest.text, title=richest.title or newest.title,
                                group=newest.group or richest.group, url=newest.url or richest.url)
    return list(selected.values())


def _study_time_range(study):
    days = sorted({study.rows[index]["day"] for index in study.core if study.rows[index]["day"]})
    return {"from": days[0] if days else None, "to": days[-1] if days else None, "activeDays": len(days)}


def _study_source_counts(study):
    from collections import Counter
    counts = Counter(study.rows[index]["source_type"] for index in study.core)
    return [{"platform": platform, "documents": count, "sharePct": round(count * 100 / len(study.core), 1)}
            for platform, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))]


def _archive_related_terms(posts, request):
    from research.entities import discover_domain_terms
    from research import lexicon

    anchors = [str(term).lower() for term in request.get("anchors", [])[:8] if term]
    given = [str(term).strip().lower() for term in request.get("candidateTerms", [])[:8 if request.get("reviewedPlan") else 4]]
    if request.get("reviewedPlan"):
        return list(dict.fromkeys(term for term in given if term))[:8]
    docs = []
    for post in posts[:100]:
        text = f"{post.get('title') or ''}\n{post.get('body') or ''}"[:840]
        if any(seed in text.lower() for seed in anchors):
            docs.append({"raw": text, "tokens": re.findall(r"[a-z0-9][a-z0-9-]+", text.lower())[:100]})
    found = discover_domain_terms(docs, anchors, top_k=4, min_df=3, max_docs=100)
    terms = [row["term"] for family in ("brands", "categories", "phrases") for row in found[family]
             if row["seed_cooccur"] >= .7 and " " in row["term"] and not row["known_attr"] and not row["known_scenario"]
             and not any(seed in row["term"] or row["term"] in seed for seed in anchors)]
    return list(dict.fromkeys(term for term in [*given[:2], *terms, *given[2:]]
                              if lexicon.is_valid_phrase(term) and re.fullmatch(r"[a-z0-9][a-z0-9 -]{1,59}", term)))[:4]


def _opportunity_context(study, indices, request):
    """Use the same scenario/workaround operators over a separate related population."""
    from dataclasses import replace
    from analysis_core import Study

    from collections import Counter
    from research import knowledge, relevance
    terms = [str(term) for term in [*request.get("anchors", []), *request.get("candidateTerms", [])] if term]
    heads = Counter(words[-1] for term in request.get("anchors", []) if (words := knowledge.words(str(term))))
    terms += [word for word, count in heads.items() if count >= 2 and len(word) >= 4 and word not in knowledge.GENERIC]
    focus = relevance.classify_texts([study.rows[i]["norm"] for i in indices], terms)
    focused = dict(zip(indices, focus, strict=True))
    rows = [dict(row, focus=focused[i]["focus"], focus_coordinates=focused[i]["focus_coordinates"])
            if i in focused else row for i, row in enumerate(study.rows)]
    context = Study(rows, indices, config=replace(study.config, use_v2_sentiment=False),
                    data_version=study.data_version, study_id=study.id, dedupe={}, encoder=study.encoder,
                    evidence_parent=study, population_role="related_opportunity_sample")
    context._vector_cache = study._vector_cache
    context.legacy_targets = getattr(study, "legacy_targets", False)
    context.grounded_titles = getattr(study, "grounded_titles", False)
    metrics = [context.run(mid) for mid in ("PR02", "PR03", "OD03", "OD04", "PR13", "OD16")]
    study._artifacts["related_opportunity_view"] = context
    for metric in metrics:
        metric["data"]["population_role"] = "related_opportunity_sample"
    return metrics


def _rank_observed_terms(study, panels, request):
    """Rerank only observed phrases. Do not change membership or the trend ledger."""
    if not request or not study.encoder or len(study.core) < 3:
        return
    import numpy as np
    metrics = {m["metric_id"]: m["data"] for p in panels for m in p["metrics"]}
    if "SR04" not in metrics:
        return
    candidates = {}
    for key, field in (("SR04","terms"), ("SR06","noun_phrases"), ("SR06","bigrams")):
        for rank, row in enumerate(metrics.get(key, {}).get(field, [])[:32]):
            term = row.get("term", "")
            if 2 <= len(term) <= 80 and row.get("documents", 0) >= 2:
                candidates.setdefault(term, rank)
    if len(candidates) < 2:
        return
    prompt = " ".join(str(v or "") for v in [request.get("query"), request.get("purpose"),
                      *request.get("anchors", [])[:6], *request.get("candidateTerms", [])[:4]])
    try:
        vectors = study.embed([prompt[:600], *candidates], 96)
        units = vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-8)
        cosine = units[1:] @ units[0]
        if not np.isfinite(cosine).all() or np.ptp(cosine) < 1e-6:
            return
        order = sorted(range(len(candidates)), key=lambda i: -float(cosine[i]))
        positions = {i: rank for rank, i in enumerate(order)}
        combined = [(1 / (10 + rank) + 1 / (10 + positions[i]), term)
                    for i, (term, rank) in enumerate(candidates.items())]
        metrics["SR04"]["phrase_order"] = [term for _, term in sorted(combined, reverse=True)]
        metrics["SR04"]["phrase_method"] = "lexical_potion_rrf_v1"
    except (ValueError, RuntimeError, OSError, MemoryError):
        # Lexical ranks and the original evidence references remain intact.
        return


def _research_context(study, request, panel_ids=PANEL_IDS):
    result = _base_research_context(study, request, panel_ids)
    if result is not None and request.get("consumerVersion") == 1:
        from .consumer import extract
        review = extract(study, request)
        if review:
            result["consumer"] = review
    return result


def _base_research_context(study, request, panel_ids=PANEL_IDS):
    if not isinstance(request, dict) or not request.get("query"):
        return None
    core = set(study.core)
    target_roles = study.config.admission_version >= 5
    candidates = [i for i, row in enumerate(study.rows) if i not in core and not row["focus"]
                  and (not target_roles or row.get("scope_role") == "unknown")
                  and len(row["norm"]) >= study.config.min_chars and not row["admission"].startswith("excluded:")]
    result = {"state": "lexical_only", "scoredCandidates": 0, "backgroundCandidates": 0,
              "unscoredCandidates": len(candidates)}
    roles = bool(request.get("rolesVersion"))
    if roles and target_roles:
        # Document roles form a partition. Only unassigned material can enter
        # the optional related/background ranking, never discarded promotions.
        groups = {name: [] for name in ("core", "adjacent", "promotion", "channel", "incidental", "rejected", "unknown")}
        undecided = set(candidates)
        for i, row in enumerate(study.rows):
            role = row.get("scope_role")
            if i in core:
                role = "core"
            elif i in undecided:
                role = "unknown"
            elif role not in groups or role in ("core", "unknown"):
                role = "rejected"
            groups[role].append(i)
        result["roles"] = {name: study.evidence(ids, population_role=name) for name, ids in groups.items()}
    elif roles:
        rejected = [i for i, row in enumerate(study.rows) if i not in core and
                    (row["focus"] or row["admission"].startswith("excluded:"))]
        result["roles"] = {"core": study.evidence(core, population_role="core"),
                           "rejected": study.evidence(rejected, population_role="rejected_or_duplicate"),
                           "unknown": study.evidence(candidates, population_role="unknown")}
    contextual_admission = study.config.admission_version >= 2
    if contextual_admission:
        result['coreAliases'] = list(getattr(study, 'core_aliases', ()))
    if not ("P10" in panel_ids or "P14" in panel_ids) or not study.encoder or not candidates or (target_roles and request.get("width") == "exact"):
        return result
    if len(core) < 3 and not roles:
        result["state"] = "insufficient_anchors"
        return result
    import numpy as np

    sample = candidates[:96 if study.config.profile == "fast" else 240]
    anchors = sorted(core)[:16]
    query = str(request["query"])[:256]
    purpose = str(request.get("purpose") or "")[:240]
    if "anchors" not in request:
        try:
            vectors = study.embed([f"{query}\n{purpose}", *[study.rows[i]["focus"][:840] for i in anchors],
                                   *[study.rows[i]["norm"][:840] for i in sample]], 256)
            units = vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-8)
            scores = units[1:] @ units[0]
            floor = max(0., float(np.quantile(scores[:len(anchors)], .25)))
            related = sorted(((float(score), index) for index, score in zip(sample, scores[len(anchors):], strict=True)
                              if score >= floor), key=lambda item: (-item[0], item[1]))
            shown = [index for _, index in related[:30]]
            result.update(state="sampled_embedding", scoredCandidates=len(sample), backgroundCandidates=len(sample) - len(related),
                          unscoredCandidates=len(candidates) - len(sample) + len(related) - len(shown))
            if shown:
                result["relatedEvidence"] = study.evidence(shown, role="related_embedding_candidate", method="anchor_lower_quartile_v1")
        except (ValueError, RuntimeError, OSError, MemoryError):
            pass
        return result

    from research.relevance import pattern
    query = " / ".join(dict.fromkeys([query, *map(str, request.get("anchors", [])[:6])]))
    supporting_terms = [str(term) for term in request.get("candidateTerms", [])[:5] if term]
    supporting_match = pattern(supporting_terms) if supporting_terms else None
    candidate_texts = [study.rows[i]['norm'][:840] for i in sample]
    if contextual_admission and supporting_terms:
        from research.relevance import classify_texts
        passages = classify_texts([study.rows[i]['norm'] for i in sample], supporting_terms)
        candidate_texts = [(study.rows[index].get('title', '')[:180] + '\n' + row['focus'][:600] + '\n' + text[:500])
                           for index, row, text in zip(sample, passages, candidate_texts, strict=True)]
    if contextual_admission:
        from analysis_core.commercial import BRAND_CATALOG
        brand_names = pattern([alias for brand in BRAND_CATALOG.values() for alias in brand['aliases']])
        named_terms = [pattern([term]) for term in supporting_terms if brand_names.search(term) or re.search(r'[a-z].*\d|\d.*[a-z]', term, re.I)]
    else:
        named_terms = []
    def related_support(index, t, s):
        row = study.rows[index]
        if contextual_admission and row['admission'].startswith('context:incidental_'):
            return False
        if contextual_admission and row['admission'] in {'context:adjacent_fixed_storage', 'context:unconfirmed_power_model'}:
            return True
        explicit_entity = contextual_admission and t >= .15 and any(rx.search(row['norm']) for rx in named_terms)
        return (explicit_entity or t >= topical_floor and s >= neighborhood_floor) and (
            supporting_match is None or supporting_match.search(row['norm'] if contextual_admission else row['norm'][:3000]))
    try:
        vectors = study.embed([query[:420], purpose or query[:420], *[study.rows[i]["focus"] for i in anchors],
                               *candidate_texts], 256)
        units = vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-8)
        core_units = units[2:len(anchors) + 2]
        candidate_units = units[len(anchors) + 2:]
        topical = candidate_units @ units[0]
        intent = candidate_units @ units[1]
        if len(anchors) >= 3:
            centroid = core_units.mean(axis=0)
            centroid /= max(1e-8, np.linalg.norm(centroid))
            anchor_sim = core_units @ units[0]
            similarity = candidate_units @ centroid
            topical_floor = max(.20, float(np.quantile(anchor_sim, .25)) - .14)
            neighborhood_floor = max(.30, float(np.quantile(core_units @ centroid, .25)) - .22)
        else:
            # With no reliable corpus anchors require both explicit supporting text
            # and a conservative query/purpose match. Never promote to core.
            if supporting_match is None:
                result["state"] = "insufficient_anchors"
                return result
            similarity = intent
            topical_floor, neighborhood_floor = .45, .30
        related = sorted(((float(.50 * t + .40 * s + .10 * q), index)
                          for index, t, s, q in zip(sample, topical, similarity, intent, strict=True)
                          if related_support(index, t, s)),
                         key=lambda item: (-item[0], item[1]))
        shown = [index for _, index in related[:30]]
        result.update(state="sampled_embedding", scoredCandidates=len(sample),
                      backgroundCandidates=len(sample) - len(related),
                      relatedCandidates=len(related), unscoredCandidates=len(candidates) - len(sample))
        if shown:
            result["relatedEvidence"] = study.evidence(shown, role="related_embedding_candidate",
                                                        method="query_and_anchor_neighborhood_with_text_support_v3")
        if roles:
            related_ids = {index for _, index in related}
            result["roles"].update(
                related=study.evidence(sorted(related_ids), population_role="related"),
                background=study.evidence([i for i in sample if i not in related_ids], population_role="background"),
                unknown=study.evidence(candidates[len(sample):], population_role="unknown"))
            if shown:
                result["opportunityMetrics"] = _opportunity_context(study, shown, request)
                result["opportunityDocuments"] = len(shown)
    except (ValueError, RuntimeError, OSError, MemoryError):
        pass  # Related evidence is optional; preserve measured results if semantic ranking fails.
    return result


def _trial_target_indices(study, target, attributes=None):
    """Resolve at most one question-specific operator. No panels, embedding or saved evidence."""
    if not target:
        return None
    if not study.core:
        return set()
    if target in ("incident", "post_setup"):
        # OD06 uses this same non-clustered subset. Do not fit new topic clusters for a trial.
        from analysis_core.semantic import _inspection_groups
        data = _inspection_groups(study, study.core)
        groups = data["post_setup_groups" if target == "post_setup" else "inspection_groups"]
    else:
        metric = {"need":"PR02", "selection":"PR02", "price":"MI24", "offer":"PR24",
                  "model":"MI14", "feedback":"MI19"}.get(target)
        if not metric:
            return None
        result = study.run(metric)
        if result["state"] not in ("ready", "exploratory", "insufficient_data"):
            return None
        data = result["data"]
        if target == "need":
            groups = [data]
        elif target == "selection":
            requests = data.get("selection_conditions")
            if not requests or requests.get("method") != "selection_conditions_v1":
                return None
            groups = [requests] if requests.get("total") else []
        elif target == "feedback":
            if "feedback" not in data or data.get("feedback_truncated"):
                return None
            groups = [row for row in data["feedback"] if row.get("brand") and row.get("model")
                      and row.get("polarity") in ("positive", "negative", "mixed")
                      and (not attributes or row.get("attribute") in attributes)]
        elif target == "model":
            if "model_pairs" not in data:
                return None
            groups = [row for row in data["model_pairs"] if row.get("state") != "negated"]
        else:
            groups = data.get("cohorts" if target == "price" else "promotion_days")
            if groups is None:
                return None
    ids = set()
    for group in groups:
        ref = group.get("evidence_ref") or {}
        evidence = study._evidence.get(ref.get("id"))
        if not evidence or evidence[0] is None or len(evidence[0]) != ref.get("member_count"):
            return None
        ids.update(evidence[0])
    return ids


def _admission_trial(study, term: str, *, sampled=False, matched_posts=None, secondary=None, target=None,
                     attributes=None):
    """Compare selection after the actual admission pass. Internal keys never reach the browser."""
    def digest(value):
        return sha256(value.encode("utf-8")).hexdigest()[:24]

    def words(value):
        return " ".join(re.findall(r"[^\W_]+", value.casefold()))

    needle = words(term)
    # Bound latin phrases, but don't require spaces around Han characters.
    pattern = re.compile((r"(?<![a-z0-9])" if needle[:1].isascii() else "")
                         + re.escape(needle) + (r"(?![a-z0-9])" if needle[-1:].isascii() else ""))
    core = set(study.core)
    target_indices = _trial_target_indices(study, target, attributes)
    keys = [digest(row.get("canonical_id") or row["document_id"]) for row in study.rows]
    members = []
    for i, row in enumerate(study.rows):
        role = "core" if i in core else row.get("scope_role")
        if (role not in ("core", "adjacent", "promotion", "channel")
                or (role == "core" and i not in core)):
            continue
        text = words(row["text"]) or row["text"]
        members.append([keys[i], role,
                        digest(row["thread_id"]) if row.get("thread_id") else "",
                        digest(text), bool(needle and pattern.search(text))])
    return {"trialVersion": 1, "admissionVersion": study.config.admission_version,
            "candidates": len(study.rows), "members": members, "candidateIds": keys,
            "targetIds": None if target_indices is None else [keys[i] for i in sorted(target_indices & core)],
            "sampled": sampled, "matchedPosts": matched_posts,
            "secondaryTerms": (secondary or {}).get("terms", [])}


@_managed_analysis
def analyze_documents_payload(payload: dict[str, Any], *, check_client=None, acquire_slot=None, _resources=None) -> dict[str, Any]:
    """Run potion-analysis-core over canonical InputDocument records supplied by the API."""
    t0 = time.perf_counter()
    run_id = str(payload.get("runId") or "") or None
    _ensure_core_path()
    from analysis_core import Config, Study

    raw_docs = payload.get("documents")
    if not isinstance(raw_docs, list):
        raise ValueError("documents must be a list")
    data_version = str(payload.get("dataVersion") or "explore-v1")
    seeds = tuple(str(s).strip() for s in (payload.get("seeds") or []) if str(s).strip())
    profile = payload.get("profile") if payload.get("profile") in ("fast", "balanced", "standard", "deep") else "fast"
    accel_mode = payload.get("accelMode") if isinstance(payload.get("accelMode"), str) else None
    use_v2_sent = bool(payload.get("useV2Sentiment", True))
    group_by = payload.get("groupBy") if payload.get("groupBy") in ("group", "source", "dataset", "kind", "language") else "group"
    coverage_days = payload.get("coverageDays") if isinstance(payload.get("coverageDays"), dict) else None
    research_context = payload.get("researchContext") or None
    if payload.get("windowVersion") == 2 and research_context:
        research_context = {**research_context, "windowVersion": 2}
    requested_panels = payload.get("panels")
    panel_ids = tuple(p for p in requested_panels if p in PANEL_IDS) if isinstance(requested_panels, list) and requested_panels else PANEL_IDS
    reddit_pool = payload.get("researchPool") == "reddit"
    admission_ver = payload["admissionVersion"] if payload.get("admissionVersion") in (2, 3, 4, 5) else 1
    identity_only = reddit_pool or bool(payload.get("identityOnly"))

    # AUD-P1-08: LRU cache for document-payload analysis so multi-platform / PG / X / news repeats hit < 50ms
    # A title, thread, price or verdict late in a review changes V5 attribution.
    # Hash the complete canonical input, including coverage, not only the prefix.
    doc_sig_hasher = sha256()
    for item in raw_docs:
        doc_sig_hasher.update(json.dumps(item, ensure_ascii=False, sort_keys=True,
                                         separators=(",", ":")).encode("utf-8"))
        doc_sig_hasher.update(b"\x1e")
    doc_sig_hasher.update(json.dumps(coverage_days, sort_keys=True).encode("utf-8"))
    doc_cache_key = json.dumps(
        [
            "docs_v2",
            data_version,
            list(seeds),
            profile,
            accel_mode,
            use_v2_sent,
            group_by,
            list(panel_ids),
            admission_ver,
            identity_only,
            reddit_pool,
            len(raw_docs),
            doc_sig_hasher.hexdigest(),
            research_context,
        ],
        ensure_ascii=False,
        sort_keys=True,
    )
    doc_cache_key = "documents:" + sha256(doc_cache_key.encode()).hexdigest()
    cached_doc = _lookup_or_acquire(_resources, None if payload.get("trialTerm") else doc_cache_key,
                                    run_id, check_client, acquire_slot, t0)
    if cached_doc is not None:
        return cached_doc

    _update_progress(run_id, stage="ingesting", stageLabel=f"已载入 {len(raw_docs)} 条授权文档，正在清洗与去重", activity="normalizing", percent=35, rawDocuments=len(raw_docs))
    docs = _parse_input_documents(raw_docs, reddit_only=reddit_pool)
    candidate_count = len(docs)
    if reddit_pool:
        docs = _merge_reddit_documents([], docs)

    config = Config(seeds=seeds, profile=profile, group_by=group_by, accel_mode=accel_mode, use_v2_sentiment=use_v2_sent,
                    admission_version=admission_ver,
                    identity_only=identity_only)
    study = Study.ingest(docs, data_version=data_version, config=config, coverage_days=coverage_days,
                         encoder=None if payload.get("trialTerm") else _get_encoder(),
                         admission_context=research_context, checkpoint=check_client,
                         progress=(lambda activity: _checkpoint(check_client, _ingest_progress, run_id, activity)) if run_id or check_client else None)
    if payload.get("trialTerm"):
        return _admission_trial(study, str(payload["trialTerm"])[:80], target=payload.get("trialTarget"),
                                attributes=payload.get("trialAttributes"))
    _update_progress(run_id, stage="computing_panels", stageLabel=f"去重完成（保留 {len(study.core)} 条有效样本），开始计算分析面板", percent=50, rawDocuments=len(docs), analyzedDocuments=len(study.core))
    panels = _run_panels(study, panel_ids, run_id=run_id, check_client=check_client)
    _checkpoint(check_client)
    _rank_observed_terms(study, panels, payload.get("researchContext"))
    semantic_context = _research_context(study, payload.get("researchContext"), panel_ids)
    _checkpoint(check_client)


    result = {
        "studyId": study.id,
        "dataVersion": study.data_version,
        "engine": "python_potion_worker",
        "admissionVersion": study.config.admission_version,
        "windowVersion": study.window_version,
        "potionModelReady": _get_encoder() is not None,
        "analyzedDocuments": len(study.core),
        "rawDocuments": len(docs),
        "timeRange": _study_time_range(study),
        "platformBreakdown": _study_source_counts(study),
        **({"duplicateIdentities": candidate_count - len(docs)} if reddit_pool else {}),
        "elapsedMs": round((time.perf_counter() - t0) * 1000),
        "panels": panels,
        "semanticContext": semantic_context,
    }
    _cache_study(doc_cache_key, study, result)
    _update_progress(run_id, stage="completed", stageLabel="分析完成", percent=100, analyzedDocuments=len(study.core))
    return result


def _archive_trend(packages, retrieval_by_day, total, version, from_iso, to_iso):
    """UTC primary-query census. Neither sampled posts nor online additions set coverage."""
    from research.populations import parquet_thread_total
    from calendar import monthrange
    def utc(value):
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed.astimezone(timezone.utc) if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)

    # Use the unfiltered daily ledger to distinguish an empty search day from a missing source day.
    available = {day for pkg in packages for _, day, count in
                 parquet_thread_total((pkg.posts_parquet.as_posix(), version[:16]), pkg.month, ()) if day and count}
    months = sorted(pkg.month for pkg in packages)
    start = utc(from_iso) if from_iso else utc(months[0] + "-01")
    end = utc(to_iso) if to_iso else utc(months[-1] + "-01") + timedelta(days=monthrange(*map(int, months[-1].split("-")))[1])
    counts = {}
    for row in retrieval_by_day:
        day = row["date"]
        counts[day] = counts.get(day, 0) + int(row["count"])
    cells = {}
    current = start.replace(hour=0, minute=0, second=0, microsecond=0)
    while current < end:
        day = current.date().isoformat()
        following = current + timedelta(days=1)
        state = ("missing" if day not in available and day not in counts else
                 "partial" if day not in available or current < start or following > end else "complete")
        cells[day] = (counts.get(day, 0) if state != "missing" else None, state)
        current = following
    if sum(n or 0 for n, _ in cells.values()) != total:
        # Keep sample analysis available, but never score an unreconciled census.
        return {day: (None, "missing") for day in cells}
    return cells


def _build_archive_ledger_meta(
    packages: list[MonthPackage],
    retrieval_by_day: list[dict[str, Any]],
    *,
    version: str,
    query: str,
    subreddits: tuple[str, ...],
    from_iso: str | None,
    to_iso: str | None,
    seeds: tuple[str, ...],
    legacy_dates: bool = False,
) -> tuple[dict[str, Any], dict[str, str]]:
    """Build comparable daily archive population & exact full retrieval census for SL02."""
    from research.populations import parquet_thread_total

    def utc_midnight(value):
        if not value:
            return None
        boundary = datetime.fromisoformat(value.replace("Z", "+00:00"))
        boundary = (boundary if boundary.tzinfo else boundary.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
        if any((boundary.hour, boundary.minute, boundary.second, boundary.microsecond)):
            raise ValueError("partial archive day")
        return boundary.date().isoformat()

    comm_key = tuple(sorted(subreddits))
    if legacy_dates:
        from_day = from_iso[:10] if from_iso else None
        to_day = to_iso[:10] if to_iso else None
    else:
        try:
            from_day = utc_midnight(from_iso)
            to_day = utc_midnight(to_iso)
        except ValueError:
            # The ledger has whole-day counts, so it cannot certify a partial-day population.
            return {}, {}

    def within_window(day):
        return (not from_day or day >= from_day) and (
            not to_day or day < to_day or (legacy_dates and day == to_day)
        )


    archive_daily: list[dict[str, Any]] = []
    coverage_days: dict[str, str] = {}
    total_admitted = 0
    for pkg in packages:
        rows = parquet_thread_total((pkg.posts_parquet.as_posix(), version[:16]), pkg.month, comm_key)
        for month, day, count in rows:
            if not within_window(day):
                continue
            archive_daily.append({"month": month, "date": day, "count": int(count)})
            coverage_days[day] = "complete"
            total_admitted += int(count)

    filtered_retrieval = [row for row in retrieval_by_day if within_window(row["date"])]
    total_matched = sum(int(row["count"]) for row in filtered_retrieval)
    common_filters = {"subreddits": list(comm_key), "from": from_day, "to": to_day}
    meta = {
        "populations": {
            "archive": {
                "source": "reddit_archive",
                "unit": "thread",
                "version": version[:16],
                "size": total_admitted,
                "filters": common_filters,
            },
            "retrieval": {
                "source": "reddit_archive",
                "unit": "thread",
                "version": version[:16],
                "size": total_matched,
                "filters": common_filters,
                "query": query,
            },
        },
        "archive_daily": archive_daily,
        "retrieval_counts": {"by_day": filtered_retrieval},
        "spec": {"seeds": list(seeds)},
    }
    return meta, coverage_days


@_managed_analysis
def analyze_archive_scope(
    packages: list[MonthPackage],
    *,
    version: str,
    query: str,
    subreddits: tuple[str, ...],
    from_iso: str | None,
    to_iso: str | None,
    include_comments: bool,
    group_by: str,
    profile: str,
    limit: int,
    duckdb_config: dict[str, Any],
    run_id: str | None = None,
    accel_mode: str | None = None,
    use_v2_sentiment: bool = True,
    online_documents: list | None = None,
    scope_namespace: str = "",
    analysis_seeds: tuple[str, ...] = (),
    research_context: dict | None = None,
    secondary_recall: bool = False,
    legacy_ledger_dates: bool = False,
    admission_version: int = 1,
    trial_term: str | None = None,
    trial_target: str | None = None,
    trial_attributes: list[str] | None = None,
    requested_panels: list[str] | None = None,
    window_version: int = 1,
    acquire_slot=None,
    query_lease=None,
    _resources=None,
    check_client=None,
) -> dict[str, Any]:
    """Query open-corpus-v1 via DuckDB + FTS5 and run V2 analytics over matched documents."""
    t0 = time.perf_counter()
    _ensure_core_path()
    from analysis_core import Config, InputDocument, Study
    import v2_runtime

    if window_version == 2 and research_context:
        research_context = {**research_context, "windowVersion": 2}
    panel_ids = tuple(p for p in PANEL_IDS if p in requested_panels) if requested_panels else PANEL_IDS
    eff_accel = v2_runtime.get_accel_mode(accel_mode)
    online_version = None if online_documents is None else sha256(
        json.dumps(online_documents, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()[:24]
    cache_key = json.dumps(
        [
            version,
            sorted(pkg.month for pkg in packages),
            query,
            sorted(subreddits),
            from_iso,
            to_iso,
            include_comments,
            group_by,
            profile,
            limit,
            eff_accel,
            use_v2_sentiment,
            scope_namespace,
            online_version,
            analysis_seeds,
            research_context,
            secondary_recall,
            legacy_ledger_dates,
            admission_version,
            panel_ids,
        ],
        ensure_ascii=False,
    )
    cache_key = "archive:" + sha256(cache_key.encode()).hexdigest()
    cached = _lookup_or_acquire(_resources, None if trial_term else cache_key, run_id, check_client, acquire_slot, t0)
    if cached is not None:
        return cached

    _update_progress(run_id, stage="retrieving", stageLabel=f"正在检索 {len(packages)} 个月历史讨论归档并执行按日分层抽样", percent=10)
    capped_limit = max(25, min(limit, MAX_ARCHIVE_ANALYSIS_DOCS))
    # AUD-P1-07: Make fast profile genuinely lighter (fewer comments per post & skip slow secondary pass when primary recall is already ample)
    fast_mode = profile == "fast"
    secondary_budget = min(60, capped_limit // 4, MAX_ARCHIVE_ANALYSIS_DOCS - capped_limit) if secondary_recall and research_context and capped_limit >= 50 else 0
    spec = QuerySpec(
            query=query,
            subreddits=subreddits,
            from_iso=from_iso,
            to_iso=to_iso,
            limit=capped_limit,
            include_comments=include_comments,
            max_comments_per_post=2 if fast_mode else 5,
            consumer_terms=tuple(analysis_seeds or (query,)) if (include_comments and not trial_term and
                (research_context or {}).get("consumerVersion") and query and admission_version>=5) else (),
            allow_unscoped=True,
    )
    def retrieve(request, progress):
        _checkpoint(check_client)
        with query_lease() if query_lease else nullcontext(duckdb_config) as config:
            return select_archive_for_analysis(packages, request, config=config, progress=progress)

    selection = retrieve(spec, (lambda activity, count: _checkpoint(check_client, _archive_progress, run_id, activity, count))
                         if run_id or check_client else None)
    total_matched = int(selection.stats.get("totalMatched") or len(selection.posts))
    retrieval_by_day = selection.stats.get("retrievalByDay") or []
    is_sampled = total_matched > len(selection.posts)
    _update_progress(
        run_id,
        stage="retrieving",
        stageLabel=f"主检索完成（全库命中 {total_matched:,} 篇，抽取 {len(selection.posts)} 篇），正在检查关联召回",
        activity="related", percent=33,
        archiveMatches=total_matched, selectedPosts=len(selection.posts),
    )
    secondary_pass = None
    reviewed_secondary = (research_context or {}).get("reviewedSecondary") is True
    if secondary_budget and (reviewed_secondary or not (fast_mode and len(selection.posts) >= min(120, capped_limit // 2))):
        terms = _archive_related_terms(selection.posts, research_context)
        if terms:
            secondary_query = " OR ".join(f'"{term.replace(chr(34), "")}"' for term in terms)
            exclusions = [re.sub(r"[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef\"]+", " ", str(term)).strip()
                          for term in research_context.get("exclusions", [])]
            exclusions = [term for term in exclusions if term]
            if exclusions:
                secondary_query = f"({secondary_query}) AND NOT (" + " OR ".join(f'"{term}"' for term in exclusions) + ")"
            if len(secondary_query) > 256:
                raise ValueError("Reviewed related query exceeds 256 characters")
            secondary = retrieve(replace(spec, query=secondary_query, limit=secondary_budget,consumer_terms=()),
                                 (lambda *_: _checkpoint(check_client)) if check_client else None)
            first_keys = {(row["month"], row["doc_id"]) for row in selection.posts}
            added = [row for row in secondary.posts if (row["month"], row["doc_id"]) not in first_keys]
            added_keys = {(row["month"], row["doc_id"]) for row in added}
            selection.posts.extend(added)
            selection.comments.extend(row for row in secondary.comments
                                      if (row["month"], row["post_doc_id"]) in added_keys)
            secondary_pass = {"terms": terms, "read": len(secondary.posts), "added": len(added)}
            is_sampled = is_sampled or int(secondary.stats.get("totalMatched") or 0) > len(secondary.posts)
    _update_progress(run_id, stage="ingesting", activity="normalizing", percent=35,
                     stageLabel="正在整理样本与日期覆盖")

    docs: list[InputDocument] = []
    post_threads: dict[tuple[str, int], str] = {}
    for post in selection.posts:
        created = post.get("created_utc")
        title = str(post.get("title") or "").strip()
        body = str(post.get("body") or "").strip()
        text = f"{title}\n\n{body}".strip() if title and body else (title or body)
        if not text:
            continue
        channels: dict[str, int | float] = {}
        if post.get("score") is not None:
            channels["score"] = post["score"]
        if post.get("reported_comments") is not None:
            channels["reported_comments"] = post["reported_comments"]
        doc_key = f"{post['month']}:{post['doc_id']}"
        canonical = _reddit_identity("post", str(post.get("content_key") or ""))
        if canonical:
            post_threads[post["month"], post["doc_id"]] = canonical
        docs.append(
            InputDocument(
                source_id="reddit_archive",
                source_type="reddit_archive",
                dataset_id=f"open-corpus-v1:{version[:12]}",
                document_id=doc_key,
                thread_id=(canonical or doc_key) if online_documents is not None else str(post.get("content_key") or doc_key),
                author_key=str(post.get("author_key") or ""),
                group=str(post.get("community") or ""),
                kind="post",
                created_utc=int(created) if isinstance(created, (int, float)) else None,
                title=title,
                text=text,
                engagement_channels=channels or None,
                canonical_id=canonical if online_documents is not None else "",
            )
        )

    for comment in selection.comments:
        body = str(comment.get("body") or "").strip()
        if not body:
            continue
        created = comment.get("created_utc")
        channels = {}
        if comment.get("score") is not None:
            channels["score"] = comment["score"]
        docs.append(
            InputDocument(
                source_id="reddit_archive",
                source_type="reddit_archive",
                dataset_id=f"open-corpus-v1:{version[:12]}",
                document_id=f"{comment['month']}:c:{comment['comment_id']}",
                thread_id=post_threads.get((comment["month"], comment["post_doc_id"]), f"{comment['month']}:{comment['post_doc_id']}")
                if online_documents is not None else f"{comment['month']}:{comment['post_doc_id']}",
                parent_id=str(comment.get("parent_key") or ""),
                author_key=str(comment.get("author_key") or ""),
                group=str(comment.get("community") or ""),
                kind="comment",
                created_utc=int(created) if isinstance(created, (int, float)) else None,
                text=body,
                engagement_channels=channels or None,
                canonical_id=_reddit_identity("comment", str(comment["comment_id"])) if online_documents is not None else "",
            )
        )

    seeds = analysis_seeds or tuple(tok for tok in re.findall(r"[^\W_][\w-]+", query, flags=re.UNICODE)
                                    if tok.upper() not in {"AND", "OR", "NOT"})[:8]
    archive_meta = None
    trend = _archive_trend(packages, retrieval_by_day, total_matched, version, from_iso, to_iso)
    # Missing days are not zeroes, and a cap cannot certify complete sample coverage.
    merged_coverage = {day: "partial" if state == "complete" and (is_sampled or online_documents is not None)
                       else state for day, (_, state) in trend.items()}
    archive_retrieved = len(docs)
    online_retrieved = 0
    duplicate_identities = 0
    if online_documents is not None:
        online = _parse_input_documents(online_documents, reddit_only=True)
        online_retrieved = len(online)
        docs = _merge_reddit_documents(docs, online)
        duplicate_identities = archive_retrieved + online_retrieved - len(docs)
    else:
        archive_meta, _ = _build_archive_ledger_meta(
            packages, retrieval_by_day, version=version, query=query, subreddits=subreddits,
            from_iso=from_iso, to_iso=to_iso, seeds=seeds,
            legacy_dates=legacy_ledger_dates,
        )
    resolved_group = group_by if group_by in ("group", "source", "dataset", "kind", "language") else "group"
    resolved_profile = profile if profile in ("fast", "balanced", "standard", "deep") else "fast"
    config = Config(
        seeds=seeds,
        profile=resolved_profile,
        group_by=resolved_group,
        accel_mode=accel_mode,
        use_v2_sentiment=use_v2_sentiment,
        identity_only=online_documents is not None,
        admission_version=admission_version,
    )
    data_version = ":".join(part for part in ("archive", version[:16], scope_namespace, online_version) if part)
    _update_progress(run_id, stage="ingesting", activity="normalizing", percent=37,
                     stageLabel="正在整理待核对的样本", rawDocuments=len(docs))
    study = Study.ingest(
        docs,
        progress=(lambda activity: _checkpoint(check_client, _ingest_progress, run_id, activity)) if run_id or check_client else None,
        data_version=data_version,
        config=config,
        coverage_days=merged_coverage or None,
        encoder=None if trial_term else _get_encoder(),
        admission_context=research_context, checkpoint=check_client,
    )
    if trial_term:
        return _admission_trial(study, trial_term, sampled=is_sampled, matched_posts=total_matched,
                                secondary=secondary_pass, target=trial_target, attributes=trial_attributes)
    if archive_meta is not None:
        study.archive_meta = archive_meta
    study.archive_trend = trend
    _update_progress(
        run_id,
        stage="computing_panels",
        stageLabel=f"去重完成（保留 {len(study.core)} 条有效样本），开始运行 {len(panel_ids)} 项分析",
        percent=50,
        rawDocuments=len(docs),
        analyzedDocuments=len(study.core),
    )
    panels = _run_panels(study, panel_ids, run_id=run_id, check_client=check_client)
    _checkpoint(check_client)
    _rank_observed_terms(study, panels, research_context)
    corpus=selection.stats.pop("consumerCorpus",None)
    if corpus:
        from .consumer_corpus import build
        _update_progress(run_id,stage="computing_panels",percent=90,stageLabel="正在核查独立评论样本、实际经历和相反证据")
        review=build(corpus,selection,study,research_context,config,check_client)
        semantic_context=_base_research_context(study,research_context,panel_ids)
        if review and semantic_context is not None:
            semantic_context["consumer"]=review
        elif semantic_context is not None:
            semantic_context=_research_context(study,research_context,panel_ids)
    else:
        semantic_context = _research_context(study, research_context, panel_ids)
    _checkpoint(check_client)


    payload = {
        "studyId": study.id,
        "dataVersion": study.data_version,
        "engine": "duckdb_potion_worker",
        "admissionVersion": study.config.admission_version,
        "windowVersion": study.window_version,
        "potionModelReady": _get_encoder() is not None,
        "analyzedDocuments": len(study.core),
        "rawDocuments": total_matched,
        "matchedPosts": len(selection.posts),
        "matchedComments": len(selection.comments),
        "isTruncated": is_sampled,
        "timeRange": _study_time_range(study),
        "platformBreakdown": _study_source_counts(study),
        "elapsedMs": round((time.perf_counter() - t0) * 1000),
        "panels": panels,
        "semanticContext": semantic_context,
        "secondaryPass": secondary_pass,
        "sampleCap": capped_limit + secondary_budget,
    }
    if online_documents is not None:
        payload.update(archiveRetrieved=archive_retrieved, onlineRetrieved=online_retrieved,
                       duplicateIdentities=duplicate_identities, candidateCount=len(docs),
                       archiveMatchedPosts=total_matched)
    _cache_study(cache_key, study, payload)
    _update_progress(run_id, stage="completed", stageLabel="分析完成", percent=100, analyzedDocuments=len(study.core))
    return payload


def compare_study_sources(payload):
    from .source_overlap import compare_groups
    _ensure_core_path()
    return compare_groups(payload, _load_cached_study)


def resolve_study_evidence(study_id: str, evidence_id: str, *, offset: int = 0, limit: int = 20,
                           intersect_evidence_ids=(), representative_limit=0) -> dict[str, Any]:
    study = _load_cached_study(study_id)
    if study is None:
        raise KeyError("study_not_found")
    lens=study._artifacts.get("consumer_corpus")
    if lens is not None and evidence_id in lens._evidence:
        study=lens
    capped_limit = max(1, min(int(limit), 100))
    safe_offset = max(0, int(offset))
    return study.resolve_evidence(evidence_id, offset=safe_offset, limit=capped_limit,
                                  intersect_evidence_ids=intersect_evidence_ids, representative_limit=representative_limit)
