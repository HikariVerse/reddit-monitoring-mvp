"""Read-only comparisons of existing R4 evidence groups. No row IDs or hashes leave R4."""
from __future__ import annotations

import re
from itertools import combinations
from urllib.parse import urlsplit, parse_qsl

_LIMIT = 40
_MAX_CHARS = 4096
_METHOD = "cross_source_v1"


def _link(url):
    try:
        parts = urlsplit(url.strip().rstrip(".,;!?)]>。，！"))
        if not parts.hostname or not parts.path.strip("/"):
            return None
        host = parts.hostname.lower().removeprefix("www.").removeprefix("mobile.")
        if host in ("twitter.com", "x.com"):
            post = re.search(r"/status/(\d+)", parts.path)
            if post:
                return ("x", post.group(1))
        if host == "reddit.com":
            post = re.search(r"/comments/(\w+)", parts.path)
            if post:
                return ("reddit", post.group(1))
        if host == "redd.it":
            return ("reddit", parts.path.strip("/").split("/")[0])
        return (host, parts.path.rstrip("/"), tuple(sorted(
            (k, v) for k, v in parse_qsl(parts.query, max_num_fields=40)
            if not k.startswith("utm_") and k not in ("fbclid", "gclid"))))
    except ValueError:
        return None


def _signature(row):
    import textproc
    from research.features import RE_WORD_LIGHT
    from analysis_core.admission import normalize
    body = row.get("text") or row.get("title") or ""
    links = {_link(row.get("url") or "")}
    links.update(_link(match.group()) for match in textproc.RE_URL.finditer(body[:_MAX_CHARS]))
    links.discard(None)
    text = normalize(body[:_MAX_CHARS]).casefold()
    text = re.sub(r"^(?:rt|via)\s+@?[\w.-]+\s*:\s*", "", text)
    canonical = re.sub(r"\W+", "", text)
    tokens = RE_WORD_LIGHT.findall(text)[:180]
    near = textproc.simhash(tokens) if len(tokens) >= 12 else None
    # A quoted passage can occur in a longer post which SimHash alone misses.
    return canonical, links, near, len(body) <= _MAX_CHARS and len(canonical) >= 10


def _match(left, right):
    import textproc
    a, a_urls, a_near, _ = left
    b, b_urls, b_near, _ = right
    if a and a == b:
        return "exact"
    if a_urls & b_urls:
        return "linked"
    if (min(len(a), len(b)) >= 48 and (a in b or b in a)) or (
            a_near is not None and b_near is not None and textproc.hamming(a_near, b_near) <= 3):
        return "near"
    return None


def compare_groups(data, lookup):
    groups = data.get("groups") if isinstance(data, dict) else None
    if not isinstance(groups, list) or not 1 <= len(groups) <= 3:
        raise ValueError("Invalid comparison groups")
    cache = {}
    result = []
    for group in groups:
        if not isinstance(group, list) or not 2 <= len(group) <= 3:
            raise ValueError("Invalid source count")
        seen = set()
        populations = []
        threads = []
        complete = True
        for ref in group:
            if not isinstance(ref, dict):
                raise ValueError("Invalid reference")
            sid, eid, size = ref.get("studyId"), ref.get("evidenceId"), ref.get("total")
            if not all(isinstance(x, str) and 0 < len(x) <= 128 for x in (sid, eid)) or (
                    type(size) is not int or size <= 0 or sid in seen):
                raise ValueError("Invalid group key")
            seen.add(sid)
            study = lookup(sid)
            entry = study._evidence.get(eid) if study is not None else None
            if not entry or entry[0] is None or entry[2] != size or len(entry[0]) != size:
                complete = False
                populations.append([])
                threads.append(0)
                continue
            members = entry[0]
            if size > _LIMIT:
                complete = False
                members = [members[i * (size - 1) // (_LIMIT - 1)] for i in range(_LIMIT)]
            signatures = []
            for index in members:
                identity = (sid, index)
                if identity not in cache:
                    cache[identity] = _signature(study.rows[index])
                signature = cache[identity]
                complete = complete and signature[3]
                signatures.append(signature)
            populations.append(signatures)
            # Reposts under new thread IDs cannot supply independent evidence.
            # Preserve the number checked; cap thread support by distinct texts.
            identified = [(study.rows[i]["thread_id"], sig[0]) for i, sig in zip(members, signatures)
                          if study.rows[i].get("thread_id") and sig[0]]
            threads.append(min(len({t for t, _ in identified}), len({text for _, text in identified})))
        flags = {"exact": 0, "linked": 0, "near": 0}
        for left, right in combinations(populations, 2):
            for a in left:
                for b in right:
                    kind = _match(a, b)
                    if kind:
                        flags[kind] += 1
        result.append({"checked": [len(p) for p in populations], "threads": threads, "complete": complete, **flags})
    return {"method": _METHOD, "groups": result}
