"""Cross-lingual retrieval and open-vocabulary evidence mining, offline only.

No similarity threshold converts a passage to a purchase or a return. The
retrieval set and the attributed ledger have independent denominators.
"""

from collections import Counter, defaultdict, OrderedDict
from functools import lru_cache
from pathlib import Path
from threading import Lock
from time import perf_counter
import os, re, hashlib
import numpy as np

VERSION = "evidence-2.1"
FILES = {
    "model_quantized.onnx": "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
    "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
}
LOCK = Lock()
LENS = {
    "returns": "I sent it back to the seller because it failed. What made customers return the product?",
    "repair": "I tried to fix the issue. What solved the problem, failed or recurred?",
    "switch": "I replaced my old product with a different brand. Why did I switch?",
    "price": "What did people actually pay? How much was the total cost?",
    "listing": "What did buyers expect before buying and what disappointed them afterwards?",
    "risk": "What compatibility limitations prevent using it in a different country?",
    "buy": "What convinced me to buy this product over the alternative?",
    "opportunity": "Which unmet need forced me to find a workaround, buy accessories or modify the product?",
    "issues": "Which problems happened while using this product and how did they affect customers?",
}
ANTI = {
    "returns": "I am considering a return. It returned home or the issue came back. I kept mine.",
    "repair": "The problem came back and the suggested fix did not help.",
    "switch": "I compared the alternatives and stayed with my current brand.",
    "price": "My budget or suggested retail price before buying.",
    "buy": "I decided against buying this.",
    "risk": "I am using it abroad and it works without restrictions.",
    "issues": "This works perfectly, I have no problems.",
    "opportunity": "All my needs were met without additional accessories.",
    "listing": "The product performed exactly as advertised.",
}


def unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-8)


NLI_FILES = {
    "nli-tokenizer.json": "4b4f60231058db4b5794e7b124bb7945bc8ade6719282de4d2e0372ee527b929",
    "nli-int8.onnx": "917be49acaa1b850ff0328437f0b29fdf901381295ec098962224ab50807593e",
}

FP16 = {
    "model_fp16.onnx": "0e0fe349c99ea21c6f3aa273af21f7fb753c1e1174ef1647032029c2be3251c3",
    "nli-model_fp16.onnx": "30d334809952565dfabd9e9f84ba3c53579d3143d47ee00df2fd7e4eaa6ccfeb",
}


def verified(path, sha):
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != sha:
            raise ValueError("unverified_model")


@lru_cache(maxsize=2)
def runtime(path, prefix=""):
    if not path or not Path(path).is_dir():
        return None
    from tokenizers import Tokenizer
    import onnxruntime as ort

    root = Path(path)
    files = NLI_FILES if prefix else FILES
    name = prefix + "tokenizer.json"
    verified(root / name, files[name])
    tok = Tokenizer.from_file(str(root / name))
    tok.enable_truncation(max_length=192 if prefix else 112)
    tok.enable_padding(pad_id=0 if prefix else 1, pad_token="[PAD]" if prefix else "<pad>")
    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    opts.intra_op_num_threads = 4
    opts.inter_op_num_threads = 1
    gpu = prefix + "model_fp16.onnx"
    if (
        os.getenv("ANALYTICS_ACCEL_MODE", "auto") not in ("off", "cpu")
        and (root / gpu).exists()
        and "CUDAExecutionProvider" in ort.get_available_providers()
    ):
        try:
            verified(root / gpu, FP16[gpu])
            session = ort.InferenceSession(
                str(root / gpu),
                opts,
                providers=[
                    (
                        "CUDAExecutionProvider",
                        {"gpu_mem_limit": 1536 * 1024 * 1024, "arena_extend_strategy": "kSameAsRequested"},
                    ),
                    "CPUExecutionProvider",
                ],
            )
            if session.get_providers()[0] == "CUDAExecutionProvider":
                return tok, session
        except (RuntimeError, ValueError, OSError, ort.capi.onnxruntime_pybind11_state.Fail):
            pass
    cpu = "nli-int8.onnx" if prefix else "model_quantized.onnx"
    verified(root / cpu, files[cpu])
    return tok, ort.InferenceSession(str(root / cpu), opts, providers=["CPUExecutionProvider"])


def device(prefix=""):
    try:
        with LOCK:
            model = runtime(os.getenv("CONSUMER_E5_DIR", ""), prefix)
            return model[1].get_providers()[0] if model else "off"
    except (OSError, ValueError, RuntimeError, ImportError):
        return "off"


def encode(texts):
    with LOCK:
        model = runtime(os.environ.get("CONSUMER_E5_DIR", ""), "")
        if not model:
            return None
        tok, session = model
        out = []
        # Fixed per-batch ordering. No user text cached in shared model state.
        size = 64 if session.get_providers()[0] == "CUDAExecutionProvider" else 16
        for start in range(0, len(texts), size):
            batch = tok.encode_batch(texts[start : start + size])
            mask = np.asarray([e.attention_mask for e in batch], dtype="int64")
            ids = np.asarray([e.ids for e in batch], dtype="int64")
            inp = {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
            x = session.run(None, {i.name: inp[i.name] for i in session.get_inputs()})[0]
            out.append((x * mask[:, :, None]).sum(1) / mask.sum(1, keepdims=True))
        return unit(np.vstack(out))


# Within-process reuse across reformulations. Only digests and embeddings are kept.
CACHE = OrderedDict()
CACHE_LOCK = Lock()


def cached_embeddings(texts):
    keys = [hashlib.sha256(t.encode()).digest() for t in texts]
    with CACHE_LOCK:
        result = {k: CACHE[k] for k in keys if k in CACHE}
    missing = {key: t for key, t in zip(keys, texts) if key not in result}
    if missing:
        vectors = encode(list(missing.values()))
        added = {k: v.astype(np.float32, copy=True) for k, v in zip(missing, vectors)}
        result.update(added)
        with CACHE_LOCK:
            CACHE.update(added)
            while len(CACHE) > 48000:
                CACHE.popitem(last=False)
    return np.stack([result[k] for k in keys]), len(keys) - len(missing)


def route_task(question):
    if device() == "off":
        return "issues"
    choices = list(LENS)
    x = encode(["query: " + question] + ["query: " + LENS[k] for k in choices])
    scores = x[1:] @ x[0]
    best = np.argsort(-scores)
    return choices[best[0]] if scores[best[0]] - scores[best[1]] > 0.018 else "issues"


def fragments(study):
    # Keep roles separate, never join independent speakers or use rejected text.
    for i in sorted(set(study.core) | set(getattr(study,'_artifacts',{}).get('research_context_pool',()))):
        row = study.rows[i]
        for s in re.split(r"(?<=[.!?])\s+|(?<=[。！？])|[\r\n]+", row["text"][:14000]):
            s = s.strip()
            if not 20 <= len(s) <= 700 or s.startswith((">", "http", "[deleted]")):
                continue
            yield i, s


def retrieve(study, request, task, events):
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.cluster import AgglomerativeClustering

    start = perf_counter()
    question = " ".join(str(request.get(k) or "") for k in ("query", "purpose")).strip()
    lens = {"rate":"returns","market":"buy","pulse":"issues"}.get(task,task)
    positive = LENS.get(lens, question)
    negative = ANTI.get(lens, "Unrelated promotion or advertisement.")
    trace = dict(
        version=VERSION,
        model="TF-IDF",
        passages=0,
        screened=0,
        reranked=0,
        clusters=[],
        matches=[],
        elapsedMs=0,
    )
    # Stable reservoir avoids ranking by likes, date or physical parquet order.
    import heapq

    def stream():
        for i, text in fragments(study):
            trace["passages"] += 1
            yield hashlib.blake2b(text.encode(), digest_size=8).digest(), i, text

    gpu = device() == "CUDAExecutionProvider"
    trace["device"] = "CUDA" if gpu else "CPU"
    pool = heapq.nsmallest(16000 if gpu else 6000, stream())
    if not pool:
        return trace
    trace["screened"] = len(pool)
    prompts = [question, positive, negative]
    raw = [s for _, i, s in pool]
    words = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 4), max_features=24000, sublinear_tf=True)
    sparse = words.fit_transform(prompts + raw)
    affinity = (sparse[3:] @ sparse[:3].T).toarray()
    if getattr(study, "encoder", None) is not None:
        try:
            v = unit(study.embed(prompts + raw, 96))
            affinity = 0.35 * affinity + 0.65 * v[3:] @ v[:3].T
            trace["model"] = "Potion + TF-IDF"
        except (ValueError, RuntimeError, ImportError, OSError, MemoryError):
            pass
    if gpu:
        # Dense retrieval over the reservoir including passages without action keywords.
        order = sorted(range(len(raw)), key=lambda j: len(raw[j]))
        vectors, trace["reused"] = cached_embeddings(
            ["query: " + s for s in prompts] + ["passage: " + raw[j] for j in order]
        )
        full = vectors[3:][np.argsort(order)]
        similarity = full @ vectors[:3].T

        def ranks(values):
            return np.argsort(np.argsort(values, axis=0, kind="stable"), axis=0, kind="stable")

        affinity = 1 / (60 + ranks(-affinity)) + 1.5 / (60 + ranks(-similarity))
        trace["densePassages"] = len(raw)
    # Reserve independent quotas for counter-search, direct actions and unexplained material.
    ids = {e["ids"][0] for e in events[:52]}
    assigned = set()
    shortlist = []

    def add(j):
        j = int(j)
        if pool[j][1] not in assigned:
            shortlist.append(j)
            assigned.add(pool[j][1])

    for col, n in [(1, 130), (0, 100), (2, 80)] if gpu else [(1, 45), (0, 32), (2, 25)]:
        target = len(shortlist) + n
        for j in np.argsort(-affinity[:, col], kind="stable"):
            if len(shortlist) >= target:
                break
            add(j)
    for j, (_, i, s) in enumerate(pool):
        if len(shortlist) >= 144:
            break
        if i in ids:
            add(j)
    for j in range(len(pool)):
        if len(shortlist) >= 160:
            break
        add(j)
    items = [pool[j] for j in shortlist]
    # Do not let the high-volume retrieval reservoir hide rare observed outcomes.
    direct = {e["ids"][0]: e["quote"] for e in reversed(events[:32])}
    items = [(None, i, s) for i, s in direct.items()] + [row for row in items if row[1] not in direct]
    if not os.environ.get("CONSUMER_E5_DIR"):
        items = [pool[j] for j in shortlist]
    texts = [s for _, i, s in items]
    trace["reranked"] = len(items)
    try:
        dense = encode(["query: " + s for s in prompts] + ["passage: " + s for s in texts])
    except (OSError, RuntimeError, ValueError, ImportError, MemoryError):
        dense = None
        trace["fallback"] = "model_error"
    if dense is not None:
        trace["model"] += " → multilingual-e5-small@761b726"
        score = dense[3:] @ dense[:3].T
        # Remove the batch background direction for clustering, not retrieval.
        feature = unit(dense[3:] - dense[3:].mean(0))
    else:
        trace.setdefault("fallback", "not_configured")
        items = [pool[j] for j in shortlist]
        texts = [s for _, i, s in items]
        trace["reranked"] = len(items)
        score = affinity[shortlist]
        feature = unit(sparse[3:][shortlist].toarray())
    rank = 0.47 * score[:, 0] + 0.53 * score[:, 1]
    from .consumer_inference import PRIMARY, OPPOSITE, HYPOTHESES, infer

    judgments = {}
    task=lens
    if task in PRIMARY and device("nli-") != "off":
        # Rerank on entailment in both directions, including paraphrases with no rule hit.
        queue = [
            j
            for j in range(len(items))
            if re.search(r"\b(?:i|we|my|our|mine)\b", texts[j], re.I)
            and "?" not in texts[j]
            and not re.search("[\u4e00-\u9fff]", texts[j])
        ]
        queue = queue[: 320 if device("nli-") == "CUDAExecutionProvider" else 40]
        hypotheses = [HYPOTHESES[PRIMARY[task]]] + ([OPPOSITE[task]] if task in OPPOSITE else [])
        answers = infer([(texts[j], h) for j in queue for h in hypotheses])
        for pos, j in enumerate(queue):
            piece = answers[pos * len(hypotheses) : (pos + 1) * len(hypotheses)]
            if piece:
                judgments[j] = piece
        trace["probes"] = len(answers)
    # Search for divergent accounts, never label them as contradictions by similarity alone.
    seen = set()
    for mode, values in [
        ("target", rank),
        ("contrast", score[:, 2] - 0.55 * score[:, 1]),
        ("open", score[:, 0]),
    ]:
        taken = 0
        preferred = [
            j
            for j, v in judgments.items()
            if (mode == "target" and v[0] == "support")
            or (mode == "contrast" and len(v) > 1 and v[1] == "support" and v[0] != "support")
        ]
        for j in sorted(preferred, key=lambda j: -values[j]) + list(np.argsort(-values, kind="stable")):
            _, i, s = items[j]
            r = study.rows[i]
            key = r.get("thread_id") or i
            if key in seen or score[j].max() <= 0:
                continue
            if mode != "open" and (
                len(s) < 36 or "?" in s or not re.search(r"\b(?:i|my|we|our|mine)\b|我", s, re.I)
            ):
                continue
            if mode == "contrast" and (task not in OPPOSITE or (judgments and j not in preferred)):
                continue
            if (
                mode == "contrast"
                and j not in preferred
                and not re.search(
                    r"\b(?:kept|instead|worked|works|fixed|resolved|still|never|didn.t|failed|again|despite|fine|without|stayed|returned|refused)\b|不再|没退|解决|无效|复发",
                    s,
                    re.I,
                )
            ):
                continue
            if mode == "target" and judgments.get(j, [""])[0] == "conflict":
                continue
            seen.add(key)
            trace["matches"].append(
                dict(
                    route=mode,
                    quote=s,
                    day=r.get("day") or "",
                    ref=study.evidence([i], consumer_passage=mode),
                )
            )
            taken += 1
            if taken >= 4:
                break
    if len(items) > 2:
        sim = feature @ feature.T
        labels = AgglomerativeClustering(
            n_clusters=None,
            metric="precomputed",
            linkage="average",
            distance_threshold=0.69 if dense is not None else 0.76,
        ).fit_predict(np.clip(1 - sim, 0, 2))
        groups = defaultdict(list)
        for j, g in enumerate(labels):
            groups[g].append(j)
        # Require recurring, discriminative terms in independent threads. No fixed taxonomy.
        from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS

        terms = [set(re.findall(r"[a-z][a-z0-9-]{3,}|[\u4e00-\u9fff]{2,6}", s.lower())) for s in texts]
        df = Counter(w for bag in terms for w in bag)
        taken = set()
        for g in sorted(groups.values(), key=lambda g: -float(rank[g].mean())):
            if len(g) < 2:
                continue
            support = defaultdict(set)
            for j in g:
                i = items[j][1]
                for w in terms[j]:
                    support[w].add(study.rows[i].get("thread_id") or i)
            unique = [
                w
                for w, t in support.items()
                if len(t) >= 2
                and len(t) / df[w] >= 0.4
                and w not in taken
                and w not in ENGLISH_STOP_WORDS
                and w
                not in "this that what with from they their have used would could should just only really about which after before bought returned very there these been some more than when were will mine same also into like them dont does other much works work back first best sure probably pretty think need want going good look return better great thing time robot people getting years having using going actually maybe something make know issue".split()
            ]
            if not unique:
                continue
            term = min(unique, key=lambda w: (-len(support[w]) ** 2 / df[w], w))
            # Re-scan the original admitted corpus for this term, independent of discovery sample.
            pat = re.compile(r"(?<![a-z0-9-])" + re.escape(term) + r"(?![a-z0-9-])", re.I)
            members = [i for i in sorted(study.core) if pat.search(study.rows[i]["text"])]
            if not members:
                continue
            threads = {study.rows[i].get("thread_id") or i for i in members}
            if len(threads) < 2:
                continue
            taken.update(unique)
            rep = max((j for j in g if term in terms[j]), key=lambda j: rank[j])
            trace["clusters"].append(
                dict(
                    term=term,
                    threads=len(threads),
                    quote=texts[rep],
                    ref=study.evidence(members, consumer_term=term),
                    example=study.evidence([items[rep][1]], consumer_term_example=term),
                )
            )
            if len(trace["clusters"]) >= 5:
                break
    trace["elapsedMs"] = round((perf_counter() - start) * 1000)
    return trace
