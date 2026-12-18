"""Extract bounded, source-linked accounts. No inference of sales, identities or causality."""

import re
from .consumer_inference import verify, reason_span
from collections import Counter, defaultdict
from difflib import SequenceMatcher


def rx(pattern):
    return re.compile(pattern, re.I)


VACUUM = rx(r"扫地机|扫拖|robot(?:ic)? vac|roomba|robovac")
OTHER = rx(
    r"\b(?:robotic\s+)?(?:lawn ?mower\w*|mowing|hair dryer|bladeless fan|pool cleaner|grass cutter)\b|割草机|吹风机"
)
TASKS = [
    ("pulse",rx(r"舆情|口碑监测|投诉趋势|reputation|public opinion")),
    ("market",rx(r"市场分析|市场研究|购买动机|market research|market analysis")),
    ("rate", rx(r"退货率|退款率|return rates?")),
    (
        "returns",
        rx(
            r"寄回|退掉|money back|se(?:nd|nt) (?:(?:it|them) )?back|退[换货回款]|退款|退了|return(?:s|ed|ing)?\b|refund"
        ),
    ),
    ("switch", rx(r"换掉|替换|放弃|迁移|替代|换品牌|换了|转向|流失|竞品|switch|migrat|versus|\bvs\b")),
    ("repair", rx(r"修复|解决|补救|售后|维修|workaround|repair|fix\b")),
    ("listing", rx(r"详情页|文案|卖点|listing|预期|FAQ")),
    ("opportunity", rx(r"选品|机会|新品|未满足|开发|需求|opportunit|unmet")),
    ("price", rx(r"花费|买单|掏钱|价格|溢价|支付|付费|预算|多少钱|paid|pricing|price|pay for|budget")),
    ("risk", rx(r"风险|地区|跨境|兼容|region|compatib")),
    ("issues", rx(r"使用障碍|故障|痛点|吐槽|问题|缺点|抱怨|体验|issue|problem|failure")),
    ("buy", rx(r"下单|复购|购买|选购|买|取舍|购买理由|buy|purchas|recommend")),
]
# Each category has a product-specific test. Never attribute an adjacent product's
# defect to a brand based only on the subreddit.
TOPICS = [
    (
        "region",
        r"region(?:al)? (?:lock|restrict|limit|block)|(?:not supported|unavailable) in (?:my |your |this )?region|because of (?:my )?region|mainland china|geo.?block|锁区|地区限制|区域限制",
    ),
    ("app", r"\bapp\b|firmware|wi-?fi|pairing|bluetooth|固件|蓝牙|配对|联网"),
    (
        "navigation",
        r"\bstuck\b|trap(?:ped)?\b|bump(?:ing)? into|obstacle|lidar|navigation|卡住|避障|雷达|导航",
    ),
    ("floor", r"carpet|rugs?\b|threshold|地毯|门槛"),
    ("hair", r"\bhair\b|tangl|pet fur|毛发|缠绕"),
    (
        "fit",
        r"toe box|toes?\b|blister|heel|slipp?ing off|fall(?:ing)? out|too (?:tight|narrow|loose|short|long)|doesn.t fit|脚趾|偏窄|磨脚|戴不住|夹耳|耳痛",
    ),
    ("dock", r"auto.?empty|emptying|self.?empty|dust ?bin|集尘|倒垃圾"),
    ("power", r"batter|charg(?:e|ing)|runtime|续航|充电|电池"),
    ("sound", r"audio|bass\b|microphone|sound quality|noise cancell|音质|低音|降噪|麦克风"),
    ("leak", r"\bleak\w*|漏水|漏液"),
    ("care", r"clog|smell|odor|stink|maintenan|堵塞|异味|维护"),
    (
        "failure",
        r"stopp?ed working|quit working|\bdied\b|broken|broke\b|failed|defect|faulty|停机|故障|坏了|失灵",
    ),
    ("support", r"support led|customer (?:support|service)|warranty|客服|保修|售后"),
    ("cost", r"price|expensive|cheaper|paid|worth|costs?\b|太贵|价格|实付|花了"),
]
TOPICS = [(k, rx(p)) for k, p in TOPICS]
FIRST = rx(r"\b(i|my|mine|we|our|us|i've|i’m|i'm)\b|我|本人")
NEG = rx(
    r"\b(?:if|wish|never|almost|not|didn.t|haven.t|would|should|could|might|unless|hadn.t)\b[^.!?;]{0,36}$|(?:没有|没|不想|差点|并未|打算|考虑|如果|别|想要).{0,10}$"
)
ACTIONS = [
    (
        "exchange",
        r"\b(?:i|we)\s+(?:have |just )?(?:returned (?:it|mine|my|the)|sent it back).{0,60}(?:replacement|new one|exchange)|换新了|已换货",
    ),
    (
        "refund",
        r"(?:(?:i|we) (?:just |finally |eventually )?(?:got|received|managed to get)|issued me|given me|gave me) (?:a |my )?(?:full |partial )?refund|refunded me|(?:i |we |just )got my money back|收到退款|退款到账|已经退款",
    ),
    (
        "returned",
        r"\b(?:i|we) (?:(?:just|finally|already) )?(?:sent|shipped|mailed|took) (?:it|mine|them|the [\w-]+) back\b(?! (?:for repair|to (?:the )?dock))|(?:\b(?:i|we|im)\s+(?:(?:just|already|finally|have|also|actually|eventually)\s+){0,3}(?:returned|ended up returning)\s+(?!to\b|home\b|back\b|from\b|after\b|the (?:house|room|schedule|dock)\b)(?:it|them|mine|my|the|a|both|this|that|these|those)\b|\bi['’]ve returned\b|\bi (?:bought|had|got|used)\b.{0,50} and returned it\b|\bmy [\w -]{2,25} being returned (?:because|due to|for a refund)|\bmy [\w -]{2,25} (?:was|got).{0,28}\bgot returned\b|(?:我|最后|已经|已|所以|就).{0,12}退(?:了货|掉了|回了|货了|了这|了它)|已退货)",
    ),
    (
        "requested",
        r"(?:request(?:ed|ing)?|asked|asking|trying|pushing|waiting|hoping).{0,30}refund|申请退[款货]|等退款",
    ),
    (
        "intent",
        r"(?:thinking|considering|planning|going to|will|might|want to|trying|tried).{0,24}(?:return|send it back)|打算退|想退|考虑退|拒退",
    ),
    (
        "switch",
        r"\b(?:switched|moved|upgraded|went) from\b.{1,72}\bto\b|\bswitched to\b|从.{1,30}换成|换了品牌|改买了",
    ),
    (
        "relapse",
        r"(?:problem|issue|noise|clicking|error|fault).{0,30}(?:returned|came back|again)|复发|又出现",
    ),
    (
        "failed",
        r"didn.t (?:work|help|fix)|still (?:broken|doesn.t|not working)|no luck|same issue|no solution|没用|无效|还是不行",
    ),
    (
        "helped",
        r"(?:fixed|solved) (?:it|the (?:issue|problem))|worked for me|works (?:fine|great)|解决了|恢复正常|管用",
    ),
    (
        "workaround",
        r"workaround|had to (?:buy|replace|use)|ended up buying|modified|自己改|不得不买|额外买",
    ),
    ("paid", r"\b(?:i|we) paid\b|\b(?:i|we) spent\b|实付|我花了"),
    ("bought", r"\b(?:i|we) (?:just |recently )?(?:bought|ordered|purchased)\b|我买了|下单了"),
    ("need", r"wish (?:it|they|i)|i need|looking for|i want|希望|需要|想买"),
    (
        "problem",
        r"\bstuck\b|died\b|stopped working|broke\b|not supported|unavailable|doesn.t work|can.t use|cannot use|couldn.t|disappoint|faulty|defect|frustrat|卡住|坏了|失灵|无法|不能用|不满意",
    ),
]
ACTIONS = [(k, rx(p)) for k, p in ACTIONS]
PRIORITY = {
    "pulse":("problem","failed","relapse","returned","helped"),
    "market":("switch","paid","bought","need","workaround"),
    "returns": ("returned", "exchange", "refund", "requested", "intent", "relapse"),
    "rate": ("returned", "refund", "exchange"),
    "switch": ("switch", "returned", "bought"),
    "repair": ("helped", "failed", "relapse", "workaround", "exchange"),
    "opportunity": ("workaround", "switch", "paid", "need", "returned"),
    "price": ("paid", "switch", "bought", "need"),
    "buy": ("bought", "paid", "switch", "need"),
    "listing": ("returned", "intent", "problem", "need"),
    "issues": ("problem", "failed", "returned", "relapse", "helped"),
    "risk": ("problem", "failed", "relapse", "returned"),
}
PRODUCT = rx(
    r"\b(?:roomba|irobot|dreame|ecovacs|deebot|roborock|mova|eufy|xiaomi|narwal|shark|anker|jackery|ecoflow|bluetti|nike|adidas|asics|hoka|brooks|saucony|shokz|bose|sony|apple|airpods|soundcore)\b(?:\s+(?:[a-z]*\d\w*|pro|ultra|max|qrevo|saros|edge|flow|mini|plus|sonic|neo|speed|pegasus|delta|river|openrun)){0,5}|石头|追觅|科沃斯|小米"
)
DURATION = rx(
    r"\b(?:after |within |for )?(?:\d+(?:\.\d+)?|a|one|two|three|six) (?:days?|weeks?|months?|years?)\b|\d+\s*(?:天|周|个月|年)"
)
CAUSE = rx(r"\b(?:because|due to|cuz|since|so|as a result|which is why)\b|因为|所以|导致|由于")
MONEY = rx(r"[$€£¥]\s?\d+(?:[.,]\d+)*|\d+(?:\.\d+)?\s*(?:usd|eur|dollars?|元)")
SPLIT = rx(r"(?<=[.!?])\s+|(?<=[。！？])|[\r\n]+")


def task_for(query):
    return next((name for name, pat in TASKS if pat.search(query)), None)


def action(sentence):
    for label, pattern in ACTIONS:
        m = pattern.search(sentence)
        if not m:
            continue
        if label == "relapse" and rx(r"(?:never|not|hasn.t|didn.t).{0,18}returned").search(sentence):
            continue
        if label == "returned" and rx(
            r"\b(?:if|never|not|haven.t|would|wish|didn.t)\b.{0,25}\breturned\b"
        ).search(sentence):
            continue
        if label in ("returned", "refund", "exchange", "switch", "paid", "bought", "helped") and (
            NEG.search(
                re.split(r"\b(?:so|therefore|but)\b|所以|但是", sentence[: m.start() + 1], flags=re.I)[-1]
            )
            or sentence.endswith(("?", "？"))
        ):
            continue
        if label in ("returned", "exchange") and rx(
            r"returned (?:it |the \w+ )?to (?:the )?(?:dock|base|charger|room)|退回充电|返回基站|退回了?基站|returned (?:it|mine) for (?:a )?repair"
        ).search(sentence):
            continue
        if label == "returned" and re.search(
            r"退回了?(?:充电|基站)|\breturned (?:the |my )?(?:call|favor|keys|money|email|message)\b",
            sentence,
            re.I,
        ):
            continue
        if label == "exchange" and not FIRST.search(sentence):
            continue
        return label, m
    return None, None


def extract(study, request):
    query = " ".join(str(request.get(k) or "") for k in ("query", "purpose"))
    task = task_for(str(request.get("purpose") or "")) or task_for(query)
    if not task:
        from .consumer_retrieval import route_task

        task = route_task(str(request.get("purpose") or query))
    pref = PRIORITY[task]
    by_person = defaultdict(list)
    posts = {r["thread_id"]: r for r in study.rows if r["kind"] == "post" and r["thread_id"]}
    seen = defaultdict(list)
    counts = Counter()
    duplicates = 0
    candidates = []
    for i in sorted(study.core, key=lambda j: (study.rows[j].get("created_utc") or 0, j)):
        row = study.rows[i]
        text = row["text"]
        parent = posts.get(row["thread_id"])
        author = row.get("author_key")
        op = bool(parent and author and parent.get("author_key") == author)
        key = (row["thread_id"] or i, author or i)
        counts["comments" if row["kind"] == "comment" else "posts"] += 1
        if VACUUM.search(query) and OTHER.search(text):
            continue
        sentences = [
            s.strip()
            for s in SPLIT.split(text[:14000])
            if s.strip() and not s.lstrip().startswith((">", "http"))
        ]
        options = []
        for n, s in enumerate(sentences):
            label, m = action(s)
            if not label:
                continue
            if label in ("returned", "exchange", "refund") and re.search(
                r"\b(?:i|we) (?:just )?bought\b|我买了", s, re.I
            ):
                options.append(
                    (99, True, n, "bought", re.search(r"\b(?:i|we) (?:just )?bought\b|我买了", s, re.I), [])
                )
            if (
                not FIRST.search(s)
                and not re.search(r"^im just returned", s, re.I)
                and not (
                    FIRST.search(text[:900])
                    and label
                    in (
                        "failed",
                        "helped",
                        "relapse",
                        "problem",
                        "workaround",
                        "need",
                        "requested",
                        "refund",
                    )
                )
                and not (op and label in ("relapse", "failed", "helped", "problem"))
                and not re.search("[我已]", s)
            ):
                continue
            if label == "relapse" and not FIRST.search(text) and not op:
                continue
            if label == "returned" and re.search(
                r"\b(?:i|we) returned (?:my|the) (?:call|favor|schedule|money|house|device to the dock)\b",
                s,
                re.I,
            ):
                continue
            topics = [k for k, p in TOPICS if p.search(s)]
            if label == "problem" and not topics:
                continue
            rank = pref.index(label) if label in pref else len(pref) + 1
            options.append((rank, not bool(topics), n, label, m, topics))
        if not options:
            continue
        # Retain the most specific account per action, including earlier attempts.
        selected = {}
        for option in sorted(options, key=lambda x: x[:3]):
            selected.setdefault(option[3], option)
        for option in sorted(selected.values(), key=lambda x: x[2]):
            _, _, n, label, m, topics = option
            s = sentences[n]
            # Quoted text is always a contiguous original fragment. Use the action as its centre.
            left = max(0, m.start() - 145)
            quote = s[left : left + 390]
            product_span = s
            if label in ("returned", "exchange"):
                product_span = re.split(
                    r"\b(?:and (?:will|bought|got|ordered|switched|tried)|instead|for a refund|because|due to|cuz)\b|换成|改买",
                    s[m.start() :],
                    flags=re.I,
                )[0]
                if not PRODUCT.search(product_span) and re.search(r"\bso\s*$", s[: m.start()], re.I):
                    product_span = s[: m.start()]
            products = list(dict.fromkeys(p.group() for p in PRODUCT.finditer(product_span)))
            product = (
                " → ".join(products[:2])
                if label == "switch"
                else (products[0] if len(products) == 1 else "")
            )
            if label == "switch" and not re.search(r"from|从", s, re.I):
                product = " / ".join(products[:2])
            topic = topics[0] if topics else "other"
            if (
                not topics
                and n
                and label in ("returned", "failed", "helped", "exchange", "relapse")
                and len(sentences[n - 1]) + len(s) < 380
            ):
                prev = sentences[n - 1]
                context = next((k for k, p in TOPICS if p.search(prev)), None)
                if context and not PRODUCT.search(prev) and prev + " " + s in text:
                    topic = context
                    quote = prev + " " + s
            if topic in ('hair','dock','floor','navigation') and not (VACUUM.search(quote) or re.search(r'vacuum|roborock|dreame|ecovacs|suction|brush roll|吸尘|扫地|清扫',product+' '+quote,re.I)):
                topic='other'
            cause = (
                reason_span(s, m)
                if label
                in ("returned", "exchange", "switch", "refund", "bought", "workaround", "helped", "failed")
                and len(products) <= 1
                else ""
            )
            if cause not in quote:
                cause = ""
            reason = bool(cause)
            duration = DURATION.search(quote)
            money = MONEY.search(quote)
            fingerprint = re.sub(r"\W+", "", text.lower())[:1000]
            # Compare only within one author's action; don't collapse two buyers who use the same words.
            dup = None
            if author and len(fingerprint) >= 38:
                for old, entry in seen[author, label, product.lower()][-24:]:
                    if old == fingerprint or (
                        len(old) > 95
                        and abs(len(old) - len(fingerprint)) < len(old) * 0.10
                        and SequenceMatcher(None, old, fingerprint).ratio() >= 0.94
                    ):
                        dup = entry
                        break
            if dup is not None:
                duplicates += 1
                dup["ids"].append(i)
                continue
            item = dict(
                additional=row.get("source_document_id") in getattr(study,"_artifacts",{}).get("extra_comments",set()),
                ids=[i],
                kind=label,
                topic=topic,
                product=product,
                quote=quote,
                day=row.get("day") or "",
                reason=reason,
                cause=cause,
                duration=duration.group() if duration else "",
                money=money.group() if money else "",
                role=(
                    "post"
                    if row["kind"] == "post"
                    else (
                        "op"
                        if op
                        else "reply" if author and parent and parent.get("author_key") else "unknown"
                    )
                ),
                stages=[],
                community=str(row.get("group") or "")[:80],
            )
            seen[author, label, product.lower()].append((fingerprint, item))
            by_person[key].append(item)
    # Keep different outcomes separate but count each discussion/author once per
    # action and product. Preserve every contributing ID and the sequence of observations.
    for timeline in by_person.values():
        grouped = {}
        for event in timeline:
            key = (event["kind"], event["product"].lower(), event["topic"])
            earlier = grouped.get(key)
            if earlier:
                earlier["ids"].extend(event["ids"])
                duplicates += 1
                continue
            grouped[key] = event
        for event in grouped.values():
            event["stages"] = list(dict.fromkeys(x["kind"] for x in timeline if x is not event))[:5]
            event["journey"] = [
                dict(kind=x["kind"], day=x["day"], product=x["product"]) for x in grouped.values()
            ][:8]
            event["contextIds"] = list(dict.fromkeys(j for x in grouped.values() for j in x["ids"]))
            candidates.append(event)

    def rank(e):
        k = e["kind"]
        return (
            0 if task == "risk" and e["topic"] == "region" else 1,
            pref.index(k) if k in pref else len(pref) + 1,
            not e["reason"],
            not e["product"],
            e["topic"] == "other",
            e["day"],
        )

    candidates.sort(key=rank)
    totals = Counter(e["kind"] for e in candidates)
    # Reserve room for opposing outcomes and rare, high-impact compatibility risks.
    examples = candidates[:12]
    for key in [
        "region",
        "helped",
        "failed",
        "switch",
        "intent",
        "requested",
        "refund",
        "exchange",
        "returned",
        "relapse",
        "paid",
        "workaround",
        "need",
        "bought",
        "problem",
    ]:
        extra = next((e for e in candidates if key in (e["kind"], e["topic"]) and e not in examples), None)
        if extra:
            examples.append(extra)
    # Count outcomes by condition across the entire admitted set, not the preview.
    matrix = defaultdict(Counter)
    for e in candidates:
        matrix[e["topic"]][e["kind"]] += 1
    for topic in sorted(matrix, key=lambda t: -sum(matrix[t][k] for k in pref)):
        if len(examples) >= 32:
            break
        if any(e["topic"] == topic for e in examples):
            continue
        examples.append(next(e for e in candidates if e["topic"] == topic))
    seed_events = [{"ids": e["ids"][:1], "quote": e["quote"]} for e in candidates[:52]]
    from .consumer_retrieval import retrieve

    trace = None
    if study.core:
        try:
            trace = retrieve(study, request, task, seed_events)
            verify(candidates, trace, task)
        except Exception as exc:
            # Native ORT providers use provider-specific failure classes.
            # Preserve lexical candidates, never silently claim dense coverage.
            if not isinstance(
                exc, (OSError, MemoryError, ImportError, RuntimeError, ValueError)
            ) and not type(exc).__module__.startswith("onnxruntime"):
                raise
            trace = dict(
                version="evidence-2.1",
                model="规则抽取",
                fallback="runtime_error",
                passages=0,
                screened=0,
                reranked=0,
                elapsedMs=0,
                matches=[],
                clusters=[],
            )
    from .consumer_comparison import discover
    comparison=discover(study,candidates,task)
    strata = defaultdict(list)
    for e in candidates:
        if e["kind"] in pref and e.get("check") != "conflict":
            strata[e["topic"], e["kind"]].append(e)
    patterns = []
    for (topic, kind), records in strata.items():
        indices = [x["ids"][0] for x in records]
        sources = [study.rows[i] for i in indices]
        threads = {r["thread_id"] for r in sources if r["thread_id"]}
        authors = {r["author_key"] for r in sources if r.get("author_key")}
        channels = defaultdict(set)
        for r in sources:
            if r.get("thread_id"):
                channels[r.get("group")].add(r["thread_id"])
        biggest = max(channels, key=lambda c: len(channels[c]), default=None)
        remaining = len(
            {r["thread_id"] for r in sources if r.get("thread_id") and r.get("group") != biggest}
        )
        patterns.append(
            dict(
                topic=topic,
                kind=kind,
                threads=len(threads),
                authors=len(authors),
                explicit=sum(bool(x["cause"]) for x in records),
                months=len({x["day"][:7] for x in records if x["day"]}),
                communities=len(channels),
                remaining=remaining,
                ref=study.evidence(indices, consumer_pattern=topic, action=kind),
            )
        )
    patterns.sort(
        key=lambda x: (
            pref.index(x["kind"]),
            x["topic"] == "other",
            -x["explicit"],
            -x["remaining"],
            -x["threads"],
        )
    )
    for e in examples:
        ids = e.pop("ids")
        context = e.pop("contextIds")
        e["ref"] = study.evidence(ids[:1], consumer_action=e["kind"])
        if len(set(context)) > 1:
            e["context"] = study.evidence(context, consumer_action="timeline")
    return dict(
        **({"trace": trace} if trace else {}),
        version=1,
        task=task,
        posts=counts["posts"],
        comments=counts["comments"],
        merged=duplicates,
        **({"comparison":comparison} if comparison else {}),
        patterns=patterns,
        additionalCounts=dict(Counter(e["kind"] for e in candidates if e["additional"])),
        counts=dict(totals),
        conditions=dict(matrix),
        examples=examples
    )
