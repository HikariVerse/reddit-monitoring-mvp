from archive import *
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.cluster import KMeans
from collections import Counter

try:
    if BACKEND not in ('auto', 'cuda'):
        raise ImportError
    from semantic import embed, torch, device
except ImportError:
    from ort_backend import embed as ort, active_provider
    torch = None
    device = active_provider(BACKEND)
    def embed(texts):
        return ort(texts, provider=BACKEND)

GPU_ACTIVE = device in ('cuda', 'CUDAExecutionProvider', 'DmlExecutionProvider')

# In-process text embedding cache so multi-round follow-ups never re-embed unchanged passages.
_MEM_EMB = {}


def vectors(texts):
    if not texts:
        return np.zeros((0, 384), dtype=np.float32)
    keys = [key([t, 'v2']) for t in texts]
    missing_idx = [i for i, k in enumerate(keys) if k not in _MEM_EMB]
    if missing_idx:
        missing_texts = [texts[i] for i in missing_idx]
        path = CACHE / (key([missing_texts, 'v2', device]) + '.npy')
        if path.exists():
            arr = np.load(path)
        else:
            arr = embed(missing_texts)
            try:
                np.save(path, arr)
            except Exception:
                pass
        for pos, i in enumerate(missing_idx):
            _MEM_EMB[keys[i]] = arr[pos]
    return np.vstack([_MEM_EMB[k] for k in keys])


def candidates(groups, p, phase):
    wanted = {s.lower().removeprefix('r/') for s in p['limits']['communities']}
    rows = {}
    anchors = set(re.findall(r'\w{3,}', ' '.join(p['terms'] + p['queries']).lower())) - set(
        'and what are that users when why their the from have for how does with'.split()
    )
    regex = re.compile(r'\b(?:' + '|'.join(map(re.escape, sorted(anchors))) + r')\b', re.I) if anchors else None
    for g in groups:
        for post in g['rows']:
            if wanted and post['sub'].lower() not in wanted:
                continue
            items = [post] + post['comments']
            by = {x['id']: x for x in items}
            for x in items:
                if x != post and os.getenv('ATLAS_COMMENTS') == '0':
                    continue
                if not p['start'] <= x['date'] <= p['end']:
                    continue
                title = clean(post['title'])[:130]
                txt = clean(x['text'])
                if x != post and len(txt) < 22:
                    continue
                pos = [m.start() for m in regex.finditer(txt)][:60] if (regex and len(txt) > 450) else []
                best = max(pos or [0], key=lambda h: sum(h - 85 <= k < h + 365 for k in pos))
                start = max(0, min(len(txt) - 450, best - 85))
                parent = by.get(x.get('parent'))
                ctx = clean(parent['text'])[:125] if parent and parent != post else ''
                ref = key(x['id'])[:10]
                if not title and not txt:
                    continue
                rows[ref] = dict(
                    ref=ref,
                    timestamp=x.get('timestamp'),
                    source=x['id'],
                    thread=post.get('thread') or post['id'],
                    parent=x.get('parent'),
                    date=x['date'],
                    sub=post['sub'],
                    role=x.get('role') or ('主帖' if x == post else '楼主回复' if x['op'] else '评论'),
                    score=x['score'],
                    title=title,
                    context=ctx,
                    body=txt[start:start + 450],
                    offset=start,
                    phase=phase,
                )
    return rows


def choose(rows, qs, n, seen, counts):
    vals = [r for r in rows.values() if r['ref'] not in seen and counts[r['thread']] < 3]
    if not vals:
        return []
    texts = [r['title'] + ' ' + r['body'] for r in vals]
    m = TfidfVectorizer(sublinear_tf=True, ngram_range=(1, 2), max_features=60000).fit_transform(texts + qs)
    lex = (m[:-len(qs)] @ m[-len(qs):].T).toarray()
    # Full semantic reranking on GPU (matching standalone AtlasLab V2.1, up to 20k);
    # on CPU fallback keep a high multi-stratum ceiling (min 3600) so semantic long-tail is never starved.
    cap = 20000 if GPU_ACTIVE else max(3600, min(8000, n * 8))
    if len(vals) > cap:
        top = (-lex.max(1)).argsort(kind='stable')
        rng = np.random.default_rng(71)
        k_lex = int(cap * 0.55)
        low_score = np.array([i for i in top[k_lex:] if vals[i]['score'] < 5], dtype=int)
        k_low = min(len(low_score), int(cap * 0.15))
        picked_low = rng.choice(low_score, k_low, replace=False) if k_low else np.array([], dtype=int)
        picked_set = set(top[:k_lex].tolist()) | set(picked_low.tolist())
        rest = np.array([i for i in top[k_lex:] if i not in picked_set], dtype=int)
        k_rest = min(len(rest), cap - k_lex - k_low)
        picked_rest = rng.choice(rest, k_rest, replace=False) if k_rest else np.array([], dtype=int)
        idx = np.concatenate([top[:k_lex], picked_low, picked_rest])
        vals = [vals[i] for i in idx]
        texts = [texts[i] for i in idx]
        lex = lex[idx]
    emb = vectors(['passage: ' + x for x in texts])
    sim = emb @ vectors(['query: ' + q for q in qs]).T

    def rr(x):
        return 1 / (35 + (-x).argsort(axis=0).argsort(axis=0))

    scores = rr(lex) + 1.6 * rr(sim)
    order = (-scores.max(1)).argsort()
    sem_order = (-sim.max(1)).argsort()
    pool = order[:max(n * 3, 90)]
    clusters = KMeans(n_clusters=min(20, max(1, len(pool) // 14)), n_init=2, random_state=12).fit_predict(emb[pool])
    selected = []

    def pick(indices, k, via, limit):
        if k <= 0:
            return
        for i in indices:
            r = vals[i]
            if len(selected) >= n:
                return
            h = key(re.sub(r'\s+', ' ', (r['body'] or r['title']).lower()))
            if h in seen or counts[r['thread']] >= limit:
                continue
            seen.update([r['ref'], h])
            counts[r['thread']] += 1
            selected.append(dict(r, via=via, similarity=round(float(sim[i].max()), 4)))
            k -= 1
            if not k:
                break

    # 1. Primary hybrid RRF top passages (diverse threads first)
    pick(order, int(0.36 * n), '混合', 1)
    # 2. Pure semantic top passages (catches zero-keyword-overlap semantic hits)
    pick(sem_order, max(2, int(0.12 * n)), '纯语义', 2)
    # 3. Per-subquestion & counter-example / follow-up coverage
    for col in scores.T:
        pick(
            (-col).argsort(),
            max(1, int(0.24 * n / max(1, len(qs)))),
            '追问' if (selected and selected[0]['phase'] > 1) else '分问题',
            2,
        )
    # 4. Low-score / minority / dissenting voices
    pick([i for i in pool if vals[i]['score'] < 5], max(2, n // 10), '低分', 2)
    # 5. Long-tail semantic cluster discovery (smallest clusters first!)
    for k in sorted(set(clusters), key=lambda k: int(sum(clusters == k))):
        pick(pool[clusters == k], max(1, n // 65), '语义簇', 2)
    # 6. Fill remaining budget with best remaining hybrid candidates
    pick(order, n, '补充上下文', 3)
    return selected


def packet(r):
    fields = [r['title'], r['context'], r['body']]
    if sum(map(len, fields)) > 710:
        raise ValueError('片段过长')
    return [r['date'], r['role'], *fields]


def excerpt(r):
    return r['body'] or r['title']
