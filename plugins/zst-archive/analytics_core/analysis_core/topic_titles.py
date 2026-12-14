"""Evidence-bound labels for existing clusters. Never refit or change cluster members."""
from collections import defaultdict
from functools import lru_cache
import math
import re

from sklearn.feature_extraction.text import CountVectorizer
from textproc import ALL_STOP, GENERIC_CHAT, RE_HAN, RE_URL
from .corpus import _seed_stop_tokens

# Keep context words inside phrases ("trail running shoes", "battery life").
# Stop words are boundaries, never silently removed between two content words.
_BLOCK = (ALL_STOP - GENERIC_CHAT - {"life", "update", "back", "right"}) | set("""
    looking trying want need thanks thank think going get got please anyone everyone
    know sure make feel would could should maybe also really like help looking
    considering looking you're we're here's that's it's i'll i'm http https www com reddit img preview amp
    link click text url post posted deleted removed thread threads megathread discussion discussions sticky
    questions question template submissions submission rules budgeted title comments sidebar welcome wiki
    有没有 我们 这个 一个 什么 自己 大家 现在 可以 感觉 怎么
""".split())
_GENERIC = GENERIC_CHAT | set("""
    new pair pairs buy buying bought use using used looking want recommend recommendation
    recommendations first second last next much little big different something advice
    question questions issue issues problem problems suggestion suggestions similar life right back
""".split())
_WORD = re.compile(r"[\u4e00-\u9fff]+|[^\W_\u4e00-\u9fff]+(?:[-'][^\W_\u4e00-\u9fff]+)*")
_HIDDEN = re.compile(r"(?<!\S)(?:(?:@|u/|r/)\S+|\S+@\S+)")
_FIELD = re.compile(r"(?m)^[ \t*#>-]*[^\n.!?。！？:：]{1,50}[:：]")


@lru_cache(maxsize=1)
def _segmenter():
    try:
        from jieba import Tokenizer
        return Tokenizer()
    except ImportError:
        return None


def _terms(text):
    """Yield only adjacent text, retaining punctuation and source joins as boundaries."""
    raw = _FIELD.sub(" . ", _HIDDEN.sub(" . ", RE_URL.sub(" . ", text))).casefold()
    recent, end = [], 0
    for match in _WORD.finditer(raw):
        if raw[end:match.start()].strip():
            recent.clear()
        end = match.end()
        token = match.group()
        chinese = RE_HAN.fullmatch(token)
        cut = chinese and _segmenter()
        for word in (cut.cut(token, HMM=False) if cut else [token]):
            if (word in _BLOCK or len(word) > 24 or len(word) == 1 and not word.isdigit()
                    or word.isdecimal() and len(word) > 3):
                recent.clear()
                continue
            recent.append((word, bool(chinese)))
            if len(recent) > 4:
                recent.pop(0)
            if chinese and 4 <= len(word) <= 9:
                yield word
            for width in range(2, min(4, len(recent)) + 1):
                part = recent[-width:]
                if all(c for _, c in part):
                    yield "".join(w for w, _ in part)
                elif not any(c for _, c in part):
                    yield " ".join(w for w, _ in part)


def _eligible(phrase, seeds, categories):
    words = phrase.split()
    return (4 <= len(phrase) <= 44 and phrase not in seeds and len(set(words)) == len(words)
            and phrase.replace(" ", "").removesuffix("s") not in categories
            and not words[0].isnumeric() and words[-1] not in {"buy", "using", "tried", "looking", "trying"}
            and any(w not in seeds and w not in _GENERIC and not w.isnumeric() for w in words))


def _passages(row):
    text = row["focus"]
    coords = row.get("focus_coordinates") or ()
    # Admission may splice nonadjacent sentences together.
    if not coords:
        yield text
    else:
        for point in coords:
            a, b = point["focus"]
            yield text[a:b]


def label_groups(study, entries, *, mode="topic"):
    """entries maps fitted labels to (members, visible representatives, optional sampled passages)."""
    if not entries:
        return {}
    seeds = _seed_stop_tokens(study)
    seeds |= {word.removesuffix("s") for word in seeds}
    categories = {word.replace(" ", "").removesuffix("s") for word in seeds}
    categories.update(str(row["group"]).casefold().removesuffix("s") for row in study.rows if row.get("group"))
    labels = {}
    candidates = {}
    docs = {}
    population = set()
    by_label = {}
    for label, (members, reps, sampled) in entries.items():
        population.update(members)
        labels[label] = {"status": "thin" if len(members) < 3 else "mixed",
                         "documents": 0, "threads": 0, "representatives": 0}
        approved = defaultdict(set)
        if len(members) >= 3:
            for rep in reps:
                for phrase in _terms(rep["excerpt"][:360]):
                    if _eligible(phrase, seeds, categories):
                        approved[phrase].add(rep["document_id"])
                        candidates.setdefault(phrase, len(candidates))
        by_label[label] = approved
        for i in members:
            docs[label, i] = sampled[i] if sampled is not None else _passages(study.rows[i])
    if not candidates:
        return labels

    # A document contributes at most one vote per phrase. Passage clusters
    # can overlap, so compute background frequency by distinct document.
    def analyze(parts):
        for text in parts:
            yield from _terms(text[:12000])
    matrix = CountVectorizer(analyzer=analyze, vocabulary=candidates, binary=True).fit_transform(docs.values()).tocsc()
    indexes = list(docs)
    used = set()
    for label in sorted(entries, key=lambda k: (-len(entries[k][0]), k)):
        members, _, _ = entries[label]
        member_set = set(members)
        size = len(members)
        best = None
        for phrase, reps in by_label[label].items():
            col = candidates[phrase]
            start, stop = matrix.indptr[col:col + 2]
            if stop - start < 2 or phrase in used:
                continue
            hits = [indexes[j] for j in matrix.indices[start:stop]]
            matched = {i for k, i in hits if k == label}
            count = len(matched)
            if count < 2 or (count < size * .08 and count < max(5, math.sqrt(size))):
                continue
            reps = reps.intersection(study.rows[i]["document_id"] for i in matched)
            if not reps:
                continue
            threads = {study.rows[i]["thread_id"] for i in matched if study.rows[i].get("thread_id")}
            if len({study.rows[i].get("thread_id") or study.rows[i]["document_id"] for i in matched}) < 2:
                continue
            distinct = {study.rows[i]["focus"].strip().casefold() for i in matched}
            if len(distinct) < 2:
                continue
            outside = len({i for _, i in hits} - member_set)
            background = len(population) - size
            inside_rate = count / size
            outside_rate = (outside + .5) / (background + 1)
            if background and outside / background >= inside_rate:
                continue
            lift = inside_rate / outside_rate if background else 1.
            score = (inside_rate * math.log1p(min(lift, 10)) * math.log1p(count)
                     * (1 + .2 * min(len(reps), 3)) * (1 + .12 * (len(phrase.split()) - 2)))
            option = (score, count, len(reps), phrase)
            if best is None or option > best[0]:
                best = option, matched, len(threads), lift
        if best:
            (_, count, reps, phrase), members, threads, lift = best
            used.add(phrase)
            status = "distinct" if count >= 3 and count >= size * .25 and lift >= 1.5 and threads >= 2 else "recurring"
            labels[label] = {"status": status, "phrase": phrase, "documents": count, "threads": threads,
                             "representatives": reps, "evidence_ref": study.evidence(
                                 members, role="topic_phrase", cluster=int(label), scope=mode, phrase=phrase)}
    return labels


def titled(row, label, naming):
    if naming:
        row["naming"] = naming[label]
        row["name"] = naming[label].get("phrase") or (
            ("样本较少" if naming[label]["status"] == "thin" else "分散讨论") + f" · {int(label) + 1}")
    return row
