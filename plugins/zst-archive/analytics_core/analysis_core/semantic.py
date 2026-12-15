"""Shared grounded language signals, need/pain clusters and purchase facts."""

from collections import Counter, defaultdict
from itertools import chain
import re

import numpy as np

from research import demand as states, features, lexicon, semantics, sentiment as legacy_sentiment, stats, topics
from research.batching import ordered_map

from .corpus import linguistics, support
from .structure import _centroid_ids, _diagnostics, _topic_name
from .topic_titles import label_groups, titled
from .study import groups_for, stable_id, UnavailableDependency
from .product_feedback import product_issues, purchase_signals
from . import money_facts


SENTIMENTS = {"非观点": "non_opinion", "未知": "unknown", "含混": "mixed", "中性": "neutral",
              "正面": "positive", "负面": "negative"}
PURCHASE = {"explicit_need": "need", "recommendation_request": "research", "alternative_considered": "compare",
            "purchase_intent": "intent", "purchased": "purchased", "solution_satisfied": "use",
            "solution_dissatisfied": "use", "solution_rejected": "use"}
ACTIVE = states.ACTIVE | {"solution_search", "alternative_search", "bundled_need", "purchase_inquiry"}
INTENT_STATES = {"寻找解决方案": "solution_search", "寻找替代品": "alternative_search", "组合需求": "bundled_need",
                 "求推荐": "recommendation_request", "功能请求": "feature_request"}
USE = re.compile(r"\b(?:i|we|my|our)\b.{0,36}\b(?:use|using|own|owned|used|tested|tried|installed)\b|我用|用了", re.I)
# S1-10: Anchor "how much" to price/cost/purchase verbs so non-price quantity questions
# ("how much sound leakage", "how much of the Excel workbook") are not misclassified.
PRICE_ATTENTION = re.compile(
    r"\b(?:price|pricing|costs?|budget|afford\w*|overpriced|expensive|cheaper|"
    r"list price|subscription|coupon|discount|value for money|msrp|"
    r"spend\s+(?:so\s+)?much\s+money|"
    r"how much\s+(?:does|do|did|is|are|was|were|would|will|to\s+(?:buy|pay|spend|cost)|for\b|it\s+costs?))\b"
    r"|价格|定价|价位|预算|订阅|太贵|便宜|多少钱|性价比|降价|优惠|划算",
    re.I,
)
RETURN = re.compile(r"\b(?:i|we)\s+(?:have\s+)?(?:returned|sent it back|got a refund)\b|已退货|已经退货", re.I)
SUBSCRIPTION = re.compile(r"\b(?:subscription|subscribe|annual billing)\b|订阅", re.I)
PAIN_EXCLUDE_RE = re.compile(
    r"\b(?:open[- ]box|seal(?:ed)?\s+broken|brand new in box|for sale|wtb|wts|"
    r"thanks in advance|this community is amazing|"
    r"to their credit.{0,60}refund|offered to refund|promptly issued a full refund|"
    r"honored the warranty|replaced it for free|great (?:customer )?service)\b|"
    r"免费换新|售后态度点赞|出全新未拆封|出闲置",
    re.I,
)
PAIN_RESOLVED_RE = re.compile(
    r"\b(?:fixed it|solved it|resolved|offered to refund|got a replacement|replaced it|warranty replaced)\b|已解决|已经解决|给退了|换新了",
    re.I,
)


def _sentence_items(text, expression, label):
    for start, _, sentence in semantics.sentences(text):
        for match in expression.finditer(sentence):
            yield {"start": start + match.start(), "end": start + match.end(), "sentence": sentence,
                   "label": label, "method": "bounded_sentence_cue", "coordinate_space": "focus"}


def _semantic_batch(items, contextual_prices=False, commerce=False):
    output = []
    for text, parsed, entities in items:
        # Supply source sentences to the legacy intent extractor so it can
        # return absolute focus offsets even without spaCy.
        anchored = {**parsed, "sentences": parsed.get("sentences") or [sentence for _, _, sentence in semantics.sentences(text)]}
        row = features.semantic_document(text, anchored, entities)
        if contextual_prices:
            row['prices'] = semantics.prices(text, anchored, entities, contextual=True, commerce=commerce)
        for fact in row["prices"]:
            clause = fact["context"]
            if fact["kind"] == "订阅" and not SUBSCRIPTION.search(clause):
                # "Per month" supplies the period. A nearby explicit budget
                # or payment cue supplies the amount role independently.
                amount_at = clause.find(fact["raw"])
                cues = [(abs(match.start() - amount_at), role) for role, rx in semantics.PRICE_RE.items()
                        if role != "订阅" for match in rx.finditer(clause)]
                fact["kind"] = min(cues)[1] if cues else "未分类"
        # V4's partial solution also emits an inferred unmet flag. Only
        # direct clauses belong in this contract's explicit-unmet metric.
        row["demand_states"] = [item for item in row["demand_states"]
                                if (item["state"], item["rule_id"]) != ("unmet_need", "partial_solution")]
        present = {item["state"] for item in row["demand_states"]}
        for hit in (() if commerce else row["intents"]):
            state = INTENT_STATES.get(hit["intent"])
            if not state or state in present or "end" not in hit or semantics.NEGATE.search(hit["sentence"]):
                continue
            if not 0 <= hit["start"] < hit["end"] <= len(text):
                continue
            row["demand_states"].append({**hit, "state": state, "rule_id": hit["rule"], "method": "business_intent_v4",
                                         "coordinate_space": "focus"})
        pains = list(product_issues(text)) if commerce else []
        for name, rx in (() if commerce else lexicon.PAIN_RES):
            for item in _sentence_items(text, rx, name):
                sentence = item["sentence"]
                if re.search(r"\b(?:no|never|not)\s+(?:really\s+)?(?:any\s+)?(?:problems?|issues?|noise|pain|"
                             r"broken|failed|uncomfortable|too expensive)\b", sentence, re.I):
                    continue
                if PAIN_EXCLUDE_RE.search(sentence):
                    continue
                item["resolution_status"] = "resolved" if PAIN_RESOLVED_RE.search(sentence) else "unresolved"
                pains.append(item)
        explicit_stages = []
        if commerce:
            # The broad legacy intent lexicon treats "I recommend" and "and also"
            # as requests. Rebuild active states from the shared, narrower rules.
            replace = (ACTIVE - {"partial_solution"}) | {"purchased", "purchase_intent"}
            row["demand_states"] = [hit for hit in row["demand_states"] if hit["state"] not in replace]
            present.difference_update(replace)
            for hit in purchase_signals(text):
                if "state" in hit:
                    if hit["state"] not in present:
                        row["demand_states"].append(hit)
                        present.add(hit["state"])
                    if hit["state"] == "purchase_inquiry":
                        explicit_stages.append({**hit, "stage": "research"})
                    elif hit["state"] == "alternative_search":
                        explicit_stages.append({**hit, "stage": "compare"})
                elif hit["stage"] in {"intent", "purchased"}:
                    row["demand_states"].append({**hit, "state": "purchased" if hit["stage"] == "purchased" else "purchase_intent"})
                else:
                    explicit_stages.append(hit)
        price = list(_sentence_items(text, PRICE_ATTENTION, "price_attention"))
        stages = [{**item, "stage": PURCHASE[item["state"]]} for item in row["demand_states"] if item["state"] in PURCHASE]
        stages.extend(explicit_stages)
        for label, rx in ((("use", USE),) if commerce else (("use", USE), ("returned", RETURN))):
            stages.extend({**item, "stage": label} for item in _sentence_items(text, rx, label))
        for fact in row["prices"]:
            if fact["kind"] == "预算" and not commerce:
                stages.append({**fact, "stage": "budget"})
        opinion = list(_sentence_items(text, semantics.OPINION, "opinion_anchor"))
        if not opinion and row["sent"]["label"] != "非观点":
            for start, end, sentence in semantics.sentences(text):
                sentiment = legacy_sentiment.doc_sentiment(sentence)
                if sentiment.get("pos") or sentiment.get("neg"):
                    opinion.append({"start": start, "end": end, "sentence": sentence, "label": "lexicon_clause",
                                    "coordinate_space": "focus", "method": "opinion_lexicon"})
        row.update(pain_spans=pains, price_cues=price, purchase=stages, opinion=opinion,
                   use=list(_sentence_items(text, USE, "usage")))
        output.append(row)
    return output


_CONTRAST_PIVOT_RE = re.compile(
    r"\b(?:but|however|though|although|yet|so\s+i\s+switched|switched\s+to|now\s+i\s+(?:use|love|prefer|like)|since\s+switching|instead\s+i\s+(?:got|use|bought)|turned\s+out)\b"
    r"|但是|不过|然而|换了之后|现在用|反而",
    re.I,
)
_PRICE_UNRELATED_FEE_RE = re.compile(
    r"\b(?:shipping|postage|sales\s+tax|import\s+tax|delivery\s+fee|service\s+fee|customs|tip|eartips?|ear\s+tips?|silicone\s+tips?|carrying\s+case|protective\s+case|replacement\s+cable|usb\s+cable|adapter|strap|dongle)\b"
    r"|运费|快递费|税费|保护壳|耳套|充电线|转接头",
    re.I,
)


def _sentiment_target_window(text: str, seeds: tuple[str, ...]) -> str:
    """Focus V2 sentiment classification on target-relevant and post-contrastive clauses (AUD-P1-04)."""
    cleaned = (text or "").strip()
    if not cleaned:
        return cleaned
    sents = [s.strip() for _, _, s in semantics.sentences(cleaned) if s.strip()]
    if not sents:
        return cleaned[:512]
    seed_tokens = [s.strip().lower() for s in (seeds or ()) if len(s.strip()) >= 2]
    # 1. If a sentence has a strong contrastive pivot ("old buds hurt, but I switched to Shokz and love them"),
    #    favor the post-pivot verdict clause when it expresses opinion or references the seed.
    chosen: list[str] = []
    for idx, sent in enumerate(sents):
        low = sent.lower()
        hits_seed = any(tok in low for tok in seed_tokens) if seed_tokens else False
        pivot = _CONTRAST_PIVOT_RE.search(sent)
        if pivot and len(sent) - pivot.end() >= 16:
            tail = sent[pivot.end():].strip(" ,;:-—")
            if hits_seed or any(tok in tail.lower() for tok in seed_tokens) or len(sents) <= 2:
                chosen.append(tail)
                if idx + 1 < len(sents):
                    chosen.append(sents[idx + 1])
                continue
        if hits_seed:
            chosen.append(sent)
            if idx + 1 < len(sents) and len(" ".join(chosen)) < 360:
                chosen.append(sents[idx + 1])
    if chosen:
        deduped = list(dict.fromkeys(chosen))
        return " ".join(deduped)[:512]
    # Fallback: if no seed match and passage is long, keep first + last sentence where verdict usually sits
    if len(cleaned) > 420 and len(sents) >= 3:
        return f"{sents[0]} {sents[-1]}"[:512]
    return cleaned[:512]


_CONTINUATION = re.compile(
    r"^(?:(?:but|however|yet|though)[,\s]+)?(?:it|its|they|their|mine)\b|^(?:但(?:是)?|不过|然而)?(?:它|这款|这台|这双|这支)", re.I)
_OTHER_SUBJECT = re.compile(r"^(?:the|my|their|another|our|her|his|that|this|a|an)\s+\w|^(?:另一|其他|邻居|朋友|新买的)", re.I)
_SPECULATIVE = re.compile(
    r"^(?:what if|if |suppose |would |could |should |i (?:worry|wonder|might|wish|plan to)|i['’]m worried)|"
    r"\b(?:would be|might be|could be|may be|were to)\b|(?:如果|假设|假如|会不会|担心|打算|想问)", re.I)


def _attributed_window(text, anchor, boundaries=()):
    """Return one contiguous original span, or abstain on an unasserted target.

    Never join across a removed passage or replace a mention with a verdict
    about a different product. The returned offsets are relative to focus.
    """
    choices = []
    sentences = list(semantics.sentences(text))
    for idx, (start, end, sentence) in enumerate(sentences):
        if not anchor.search(sentence):
            continue
        if sentence.rstrip().endswith(("?", "？")) or _SPECULATIVE.search(sentence):
            continue
        pivot = _CONTRAST_PIVOT_RE.search(sentence)
        if pivot:
            tail = sentence[pivot.end():].lstrip(" ,;:，—")
            if anchor.search(tail) and not anchor.search(sentence[:pivot.start()]):
                start = end - len(tail)
            elif not anchor.search(tail) and (_OTHER_SUBJECT.search(tail) or
                    re.search(r"\b(?:I (?:switched|prefer|got|bought|use)|switched to)\b|换成|换了", sentence[pivot.start():], re.I)):
                end = start + pivot.start()
        elif idx+1 < len(sentences):
            next_start, next_end, following = sentences[idx+1]
            if (not any(end <= b <= next_start for b in boundaries) and not text[end:next_start].strip() and _CONTINUATION.search(following)
                    and not _SPECULATIVE.search(following) and not following.endswith(("?", "？"))
                    and not _CONTRAST_PIVOT_RE.search(following)):
                end = next_end
        value = text[start:end].strip(" ,;:，\t\n")
        hit = anchor.search(value)
        if not hit:
            continue
        # Keep the mention inside the actual tokenization window even when an
        # exceptionally long sentence starts with unrelated context.
        left = max(0, hit.start()-160)
        value = value[left:left+512]
        choices.append((bool(semantics.OPINION.search(value)), value))
    return max(choices,key=lambda item:item[0])[1] if choices else ""


def _row_window(row, anchor):
    coords = row.get("focus_coordinates") or []
    # Focus may concatenate two matches with unrelated intervening sentences removed.
    breaks = {a["focus"][1] for a, b in zip(coords, coords[1:])
              if row["norm"][a["normalized"][1]:b["normalized"][0]].strip()}
    return _attributed_window(row["focus"], anchor, breaks)


def _signals(study):
    def build():
        parsed = linguistics(study)
        items = [(study.rows[i]["focus"], parsed.get(i, {}), study.v4_features.get(i, {}).get("entities", ())) for i in study.core]
        chunks = ordered_map(_semantic_batch, items, study.config.admission_version >= 3, study.config.admission_version >= 4,
                             label="shared_semantic_rules", parallel=not parsed)
        result = dict(zip(study.core, chain.from_iterable(chunks), strict=True))

        # A product verdict is constructed from attributable clauses. Scoring the
        # entire discussion first would be discarded by bind_study on every row.
        accel_override = getattr(study.config, "accel_mode", None)
        use_v2_model = getattr(study.config, "use_v2_sentiment", True)
        seeds = tuple(study.config.seeds)
        targeted = False
        if study.config.admission_version >= 5:
            from .target_facts import bind_study, domain_for
            targeted = domain_for(tuple(sorted({s.strip().lower() for s in seeds}))) != "general"
        v2_meta = {"available": False, "device": "rule_fallback", "fallbackReason": "disabled"}
        applied = 0
        if targeted:
            v2_meta = {"available": False, "device": "target_rules", "skippedReason": "product_clauses",
                       "scoredDocs": 0, "elapsedMs": 0}
        elif study.core and (use_v2_model or (seeds and getattr(study, "window_version", 1) >= 2)):
            try:
                import v2_runtime

                bounded = bool(seeds) and getattr(study, "window_version", 1) >= 2
                if bounded:
                    from research.relevance import pattern
                    anchor = pattern((*seeds, *getattr(study, "core_aliases", ())))
                    texts = [_row_window(study.rows[i], anchor) for i in study.core]
                else:
                    texts = [_sentiment_target_window(study.rows[i]["focus"], seeds) for i in study.core]
                unique = list(dict.fromkeys(value for value in texts if value or not bounded))
                skipped = len(texts)-sum(bool(value) for value in texts) if bounded else 0
                if not use_v2_model:
                    predictions = []
                elif unique:
                    predictions, v2_meta = v2_runtime.classify_sentiment_batch_v2(unique, accel_override=accel_override)
                else:
                    predictions, v2_meta = [], {"available": False, "device":"target_rules", "scoredDocs":0,
                                                "skippedReason":"no_asserted_window"}
                v2_meta = {**v2_meta, "uniqueWindows": len(unique), "reusedWindows": len(texts)-skipped-len(unique),
                           "windowVersion": 2 if bounded else 1, "unassertedDocs": skipped}
                if bounded:
                    for idx, window in zip(study.core, texts, strict=True):
                        if not window:
                            result[idx]["sent"] = {"label":"未知","score":0.0,"pos":0,"neg":0,"method":"target_abstention"}
                            result[idx]["opinion"] = []
                if bounded and len(predictions) != len(unique):
                    # Apply identical scope limits if the model is disabled or unavailable.
                    if predictions:
                        v2_meta.update(available=False, device="rule_fallback", fallbackReason="prediction_count_mismatch")
                    predictions = [semantics.classify_opinion(window) for window in unique]
                if predictions and len(predictions) == len(unique):
                    by_text = dict(zip(unique, predictions, strict=True))
                    for idx, window in zip(study.core, texts, strict=True):
                        if bounded and not window:
                            continue
                        pred = by_text[window]
                        result[idx]["sent"] = pred.copy()
                        applied += bool(v2_meta.get("available")) and pred["method"] != "v2_non_opinion_gate"
                        # A concatenation of distant sentences is not an original
                        # span. Never invent a first-sentence anchor for it.
                        pos = study.rows[idx]["focus"].find(window)
                        result[idx]["opinion"] = [{
                            "start": pos, "end": pos + len(window), "sentence": window,
                            "label": pred["label"], "coordinate_space": "focus", "method": pred["method"],
                        }] if pos >= 0 and window and pred["label"] in ("正面", "负面", "含混", "中性") else []
                elif predictions:
                    v2_meta = {"available": False, "device": "rule_fallback", "fallbackReason": "prediction_count_mismatch"}
            except Exception as exc:
                v2_meta = {"available": False, "device": "rule_fallback", "fallbackReason": type(exc).__name__}
        if study.config.admission_version >= 5:
            bind_study(study, result, parsed)
        study._v2_sentiment_meta = {**v2_meta, "profile": study.config.profile, "requested": use_v2_model,
                                    "populationDocs": len(study.core), "appliedDocs": applied}
        return result
    return study._artifact("semantic_signals", build)


_INCIDENT = re.compile(r"\b(?:i|my|mine|we|our|me|crash(?:es|ed|ing)?|disconnect\w*|freez\w*|broke|stopped working)\b|我|遇到|断连|死机|无法开机", re.I)
_HYPOTHETICAL = re.compile(r"\b(?:would|should|might|if|tutorial|guide|how to|worried about)\b|教程|如果|假如|担心", re.I)
_AFTER_SETUP = re.compile(r"\b(?:after|since)\b.{0,35}\b(?:set[ -]?up|installation|installing)\b|(?:安装|配置|设置)(?:完成)?后", re.I)
# "After using the same charging setup" describes use of equipment, not
# completing an installation. Require the setup event as the time anchor.
_SETUP_EVENT = re.compile(
    r"\b(?:after|since)\s+(?:(?:i|we)(?:['’]ve)?\s+)?(?:(?:first|just|initially|recently)\s+)?"
    r"(?:(?:finished|finishing|completed|completing)\s+)?"
    r"(?:(?:(?:its|the|my|our)\s+)?(?:(?:initial|first|new)\s+)?(?:set[ -]?up|installation)|"
    r"install(?:ing|ed)|configur(?:ing|ed)|setting (?:it |them |this |the device )?up)\b"
    r"|(?:安装|配置|设置)(?:完成|完毕|好)?(?:以|之)?后", re.I)
_NON_CURRENT_OFFER = re.compile(
    r"\b(?:last (?:week|month|year)|ago|used to|previous(?:ly)?|expired|wish|hope|historical|back in|"
    r"was on sale|may|sell|selling|resale|for sale|trade|wts|wtb|waiting for|worth it)\b|"
    r"之前|去年|过期|如果|曾经|转手|出售|出闲置|二手|打算|想等|值得买吗", re.I)
# Subdivide broad issue labels only where the original bounded product cue names
# the symptom. Unclassified incidents remain available in the descriptive panel.
_SYMPTOMS = tuple((label, re.compile(rx, re.I)) for label, rx in (
    ("闪退或崩溃", r"\bcrash\w*\b|闪退|崩溃"),
    ("卡死", r"\b(?:frozen|freezing)\b|死机|卡死"),
    ("无法启动", r"won't turn on|无法开机"),
    ("停止工作", r"stopped working|doesn't work$|\b(?:died|failed)\b|无法使用|失灵"),
    ("频繁断连", r"\b(?:disconnect\w*|dropouts?|drops? (?:out|connection))\b|断连|掉线"),
    ("无法连接或配对", r"\b(?:connect|pair|pairing)\b|连不上|无法配对"),
    ("续航过短", r"batter\w*.*(?:drain|short|dies|dying|last|runs? out)|掉电快|耗电快|续航.{0,4}(?:短|不够)"),
    ("充电故障", r"\bcharg(?:e|ing)\b|充电|充不上|充不进"),
    ("过热", r"\b(?:overheat\w*|too hot|gets? (?:very )?hot)\b|发烫|过热|发热"),
    ("延迟卡顿", r"\b(?:laggy|high latency|timed? out|timeout)\b|卡顿|超时|延迟高"),
    ("磨脚或起泡", r"\bblisters?\b|磨脚|起水泡"),
    ("开裂或断裂", r"\b(?:snapped|cracked|split open|tore)\b|开裂|断裂"),
    ("漏水", r"\b(?:leaking water|leaks? water|started leaking)\b|漏水"),
))


def _offer_anchor(fact):
    clause = fact.get("context", "")
    return bool(money_facts.DEAL.search(clause) and not money_facts.NOT_PAID.search(clause)
                and not _NON_CURRENT_OFFER.search(clause))


def _symptom(hit):
    cue = hit.get("raw", "")
    return next((label for label, pattern in _SYMPTOMS if pattern.search(cue)), None)


def _incident(hit, mode):
    sentence = hit["sentence"]
    return (hit.get("resolution_status") != "resolved" and not PAIN_RESOLVED_RE.search(sentence)
            and not PAIN_EXCLUDE_RE.search(sentence) and not _HYPOTHETICAL.search(sentence)
            and _INCIDENT.search(sentence) and (mode != "post_setup" or _AFTER_SETUP.search(sentence)))


# The descriptive OD06 rules include usage patterns and service complaints.
# Require a witnessed, attributable symptom for follow-up checks. Keep the
# previous predicates above for opening saved studies without reinterpreting them.
_OWN_USE = re.compile(r"\b(?:my|our|mine|ours|i|we)\b|我|自用|用了|用过|用着", re.I)
_OWNED = re.compile(r"\b(?:my|our|mine|ours|i've had|we've had|i had|we had|i own|we own)\b|我的|我用|我买|我家|用了|用过|自用", re.I)
_OTHER_USER = re.compile(r"\b(?:his|her|their|your|coworker|colleague|friend|sister|brother|dad|mom|wife|husband)\b"
                         r"|他[们的]|她[们的]|同事|朋友|家人", re.I)
_NON_DEVICE_CRASH = re.compile(r"\b(?:car crash|plane crash|crash(?:ed|ing|es)? (?:into|to the|on the (?:ground|floor)))\b", re.I)
_OBJECT_OF_USE = re.compile(r"\b(?:for|on|with|to|from|into|of|using)\s+(?:(?:the|my|our|a|an)\s+)?$|(?:给|用于|适配|搭配)(?:我[的家])?$", re.I)
_SEPARATE_COMPONENT = re.compile(r"\b(?:charger|charging dock|dock|adapter|cable|app|game|browser|software|plugin)\b|充电器|底座|转接头|线缆|应用|游戏", re.I)
_NOT_OBSERVED = re.compile(
    r"\b(?:allegedly|i heard|heard that|people say|they say|reports? of|reviews? say|friend['’]s|"
    r"afraid|could|might|may|should|will|wish|wonder|avoid|prevent|never|no longer (?!heats?\b)|"
    r"didn['’]t|doesn['’]t (?:ever )?(?:crash|freeze|overheat|leak|disconnect)|not (?:a |an )?(?:issue|problem))\b"
    r"|听说|据说|据称|可能|别人|朋友的|担心|会不会|没有|从没|已解决|是否|[?？]", re.I)
_AD = re.compile(r"\b(?:affiliate|sponsored|promo code|coupon code|discount code|buy now|checkout link|"
                 r"special offer|shop now|use (?:my |our )?code|limited time deal|for sale|wts)\b"
                 r"|优惠码|带货|点击购买|促销链接|推广链接|出闲置", re.I)
_DEVICE = re.compile(r"\b(?:phone|laptop|computer|pc|app|software|tablet|watch|screen|battery|earbuds?|headphones?|"
                     r"speaker|keyboard|monitor|device|charger|machine|vacuum|console|appliance|motor|pump|unit|"
                     r"oven|refrigerator|fridge|washer|dryer|camera|shoes?)\b|手机|电脑|设备|电池|耳机|机器|鞋", re.I)
_FOLLOWING = re.compile(r"^(?:it|its|they|their|mine|the (?:battery|screen|motor|pump)|my battery)\b|^(?:它|这台|电池|屏幕|这款)", re.I)
_NEW_OBJECT = re.compile(r"\b(?:instead of|unlike|replaced|switched (?:from|to)|compared (?:with|to)|"
                         r"previous|other|old one|former|different|another|versus|vs|and (?:a |an |the |my ))\b"
                         r"|换成|另一|上一台|对比|相比|以前那|旧款|换掉", re.I)
_CHARGE_FAILURE = re.compile(r"\b(?:won't|wouldn't|can't|doesn't|stopped|not|unable to|unable to get .{1,24} to) "
                             r"(?:charg(?:e|ing)|hold a charge)\b|无法充电|充不上电|充不进电", re.I)
_CHARGE_ATTEMPT = re.compile(
    r"\b(?:i|we)(?:['’]m|['’]re|['’]ve| am| are| was| were| have)?\s+"
    r"(?:(?:been )?trying to charge|tried (?:to charge|charging)|(?:been )?charging)\s+(?:it|them)\b"
    r"|我(?:正在|试着|尝试)?给它(?:们)?充电", re.I)
_HARD_FAILURE = re.compile(
    r"\b(?:stopped (?:working|heating|charging|responding|turning on)|won['’]t (?:start|turn on|power on|charge)|"
    r"(?:doesn['’]t|can['’]t) (?:turn on|power on|charge)|keeps? (?:shutting (?:off|down)|restarting)|"
    r"started leaking|leaks? water|is leaking water|no longer heats? up|died|broke down)\b"
    r"|无法启动|无法开机|不能开机|不能加热|不加热了|自动关机|反复重启|开不了机|无法充电|充不上电|充不进电|漏水", re.I)


def _specific_symptom(hit):
    # 'I charge twice per day' describes a routine, not an inability to charge.
    raw = hit.get("raw", "").replace("’", "'").lower()
    if _CHARGE_FAILURE.search(raw):
        return "充电故障"
    if re.search(r"start$|turn on|power on|启动|开机", raw):
        return "无法启动"
    if re.search(r"heating|heats? up|加热", raw):
        return "无法加热"
    if re.search(r"shutting (?:off|down)|restarting|关机|重启", raw):
        return "意外关机或重启"
    if re.search(r"leaking|leaks? water|漏水", raw):
        return "漏水"
    if re.search(r"broke down|stopped responding", raw):
        return "停止工作"
    label = _symptom(hit)
    return None if label == "充电故障" else label


def _inspection_spans(study, index, signals, *, previous_hits=None):
    """At most one adjacent reference. No inferred ownership across missing text."""
    from research import relevance
    from . import target_facts as targets
    from .commercial import BRAND_CATALOG
    from .product_feedback import SKIP_SENTENCE
    row = study.rows[index]
    text = row["focus"]
    if not (signals["pain_spans"] or _HARD_FAILURE.search(text)) or _AD.search(text):
        return []
    seeds = study.config.seeds
    if not seeds:
        # Unseeded community samples may refer to other products. Only use
        # an exact catalog alias as a scope, never an arbitrary community name.
        group = row.get("group", "").casefold()
        if group and any(group in cfg["aliases"] for cfg in BRAND_CATALOG.values()):
            seeds = (group,)
    anchor = study._artifact(("incident_scope", seeds), lambda: relevance.pattern(seeds))
    mentions = signals.get("targets", {}).get("mentions", [])
    coordinates = row.get("focus_coordinates") or []
    breaks = {b["focus"][0] for a, b in zip(coordinates, coordinates[1:])
              if row.get("norm", "")[a["normalized"][1]:b["normalized"][0]].strip()}
    output = []
    previous = None
    previous_owned = False
    attempt_sentence = None
    for a, b, sentence_start, _, sentence in targets.segments(text, mentions):
        clause = text[a:b].strip()
        if not clause:
            continue
        left = a + len(text[a:b]) - len(text[a:b].lstrip())
        local = [m for m in mentions if left <= m["start"] < b]
        names = {m["canonical"] for m in local}
        direct = anchor.search(clause)
        inherited = (previous is not None and not local and not direct and _FOLLOWING.search(clause)
                     and not any(previous <= cut <= left for cut in breaks))
        inherited_owned = inherited and previous_owned
        # In an unscoped discussion, a first-hand charging attempt can
        # establish a symptom, never a model. Require the immediate pronoun
        # in the same sentence; do not let it bypass a named query's scope.
        attempt = (attempt_sentence == sentence_start and not local and not inherited and not _OWN_USE.search(clause)
                   and not any(sentence_start < cut <= left for cut in breaks)
                   and _FOLLOWING.search(clause) and not _SEPARATE_COMPONENT.search(clause))
        attempt_sentence = None
        previous = None
        if (len(names) > 1 or len({m["model"] for m in local if m.get("model")}) > 1
                or _NEW_OBJECT.search(clause) or targets.SWITCH.search(clause)
                or _HYPOTHETICAL.search(sentence) or _NOT_OBSERVED.search(sentence) or _OTHER_USER.search(clause)
                or SKIP_SENTENCE.search(sentence) or PAIN_EXCLUDE_RE.search(sentence)
                or PAIN_RESOLVED_RE.search(sentence)):
            continue
        if not inherited and not attempt and (not _OWN_USE.search(clause) or (seeds and not direct)):
            continue
        if direct:
            prefix = clause[:direct.start()]
            if _OBJECT_OF_USE.search(prefix) or not (_OWNED.search(prefix[-50:]) or targets.USED.search(prefix[-50:])):
                continue
        if not seeds and not local and _CHARGE_ATTEMPT.search(clause) and not _SEPARATE_COMPONENT.search(clause):
            attempt_sentence = sentence_start
        if not inherited and not attempt and (direct or names or _DEVICE.search(clause)):
            previous = left
            previous_owned = bool(direct or _OWNED.search(clause) or targets.USED.search(clause))
        hits = [h for h in signals["pain_spans"] if left <= h["start"] and h["end"] <= b]
        for match in _HARD_FAILURE.finditer(clause):
            pos = left + match.start()
            if any(h["start"] <= pos < h["end"] for h in hits):
                continue
            if not (direct or inherited or attempt or _DEVICE.search(clause[:match.start()]) or names):
                continue
            hits.append({"start": pos, "end": left + match.end(), "raw": match.group(), "sentence": sentence,
                         "label": "续航与充电" if _CHARGE_FAILURE.search(match.group().replace("’", "'")) else "故障与稳定性",
                         "coordinate_space": "focus", "method": "witnessed_failure"})
        for hit in hits:
            symptom = _specific_symptom(hit)
            if not symptom or _NON_DEVICE_CRASH.search(clause) or (direct and hit["start"] < left + direct.start()):
                continue
            if direct:
                between = text[left + direct.end():hit["start"]]
                if (len(between) > 90 or re.search(r"\b(?:my|our|his|her|their|and i|and we)\b|我的|他的|她的", between, re.I)
                        or _SEPARATE_COMPONENT.search(between + hit["raw"])
                        or any(left + direct.end() <= m["start"] < hit["start"] for m in local)):
                    continue
            if attempt and symptom != "充电故障":
                continue
            if previous_hits is not None and not attempt:
                previous_hits.append({**hit, "symptom": symptom, "post_setup": bool(_AFTER_SETUP.search(sentence))})
            subject = text[left:hit["start"]]
            if inherited and (not inherited_owned or _SEPARATE_COMPONENT.search(subject + hit["raw"])):
                continue
            if not inherited and not direct and not attempt and not (_OWNED.search(subject) or targets.USED.search(subject)):
                continue
            output.append({**hit, "symptom": symptom, "post_setup": bool(_SETUP_EVENT.search(sentence))})
    return output


def replay_claim(study, index, predicate):
    """Reproduce typed feature evidence for a single document in a returned page."""
    focus = study.rows[index]["focus"]
    span = predicate.get("span")
    if span:
        return {"start": span[0], "end": span[1], "excerpt": focus[span[0]:span[1]], "coordinate_space": "focus"}
    if "money_scope" in predicate:
        return money_facts.money_claim(study, index, predicate, _signals(study))
    signals = _signals(study)[index]
    if "selection_condition" in predicate:
        from .selection_conditions import condition_facts
        if predicate.get("topic_version") == 2:
            details = {}
            condition_facts(focus, signals, study.target_domain, ACTIVE, direct_topics=details)
            return {"matches": [details[predicate["selection_condition"], predicate["direct_topic"]]]}
        facts = condition_facts(focus, signals, study.target_domain, ACTIVE)
        return {"matches": [facts[predicate["selection_condition"]]]}
    if "price_role" in predicate:
        return {"facts": [f for f in signals["prices"] if f["kind"] == predicate["price_role"]
                          and (not predicate.get("offer_anchor") or _offer_anchor(f))]}
    if "targets" in signals and ("brand" in predicate or "attribute" in predicate or
                                 ("brand_a" in predicate and "relation" in predicate)):
        from .target_facts import target_claim
        return target_claim(signals, predicate)
    if "attempt_method" in predicate:
        from .resolutions import observations
        return {"matches": [hit for hit in observations(study, index)
                            if hit["issue"] == predicate["pain_theme"] and hit["method"] == predicate["attempt_method"]
                            and hit["status"] == predicate["outcome"] and bool(hit["cost"]) == predicate["has_cost"]]}
    if "pain_theme" in predicate:
        if predicate.get("incident_version") in (2, 3):
            previous = [] if predicate["incident_version"] == 2 else None
            current = _inspection_spans(study, index, signals, previous_hits=previous)
            return {"pain_theme": predicate["pain_theme"], "matches": [
                hit for hit in (previous if previous is not None else current)
                if hit["label"] == predicate["pain_theme"] and hit["symptom"] == predicate["symptom"]
                and (predicate["inspection"] != "post_setup" or hit["post_setup"])]}
        return {"pain_theme": predicate["pain_theme"], "matches": [hit.copy() for hit in signals["pain_spans"]
                                                                  if hit["label"] == predicate["pain_theme"]
                                                                  and (not predicate.get("inspection") or _incident(hit, predicate["inspection"]))
                                                                  and ("symptom" not in predicate or _symptom(hit) == predicate["symptom"])]}
    if "stage" in predicate:
        return {"stage": predicate["stage"], "matches": [hit.copy() for hit in signals["purchase"]
                                                        if hit["stage"] == predicate["stage"]]}
    if "sentiment" in predicate:
        return {"classification": signals["sent"].copy(),
                "anchors": [hit.copy() for hit in signals["opinion"] if not predicate.get("include_mixed")
                            or hit["polarity"] in (predicate["sentiment"], "mixed")]}
    if "state" in predicate:
        return {"state": predicate["state"], "matches": [hit.copy() for hit in signals["demand_states"]
                                                        if hit["state"] == predicate["state"]]}
    if "amount_role" in predicate and "bucket" not in predicate:
        role = predicate["amount_role"]
        matching = []
        for fact in signals["prices"]:
            if any(fact[key] != predicate[key] for key in ("currency", "period", "kind")):
                continue
            if (fact["target_id"] or "category_reference") != predicate["target"] or (fact["upper"] is None) != (role == "point"):
                continue
            if study.config.admission_version >= 5 and (fact["omitted_reason"] or any(
                    fact[key] != predicate[key] for key in ("market", "publication_month", "specification"))):
                continue
            matching.append({**fact, "amount": fact["upper"] if role == "high" else fact["value"]})
        return {"amount_role": role, "facts": matching}
    return {"amount_role": predicate["amount_role"], "bucket": predicate["bucket"]}


def _span(study, i, hit, **extra):
    start, end = hit["start"], hit["end"]
    doc = study.rows[i]
    return {**hit, **extra, "document_id": doc["document_id"], "excerpt": doc["focus"][start:end],
            "evidence_ref": study.evidence([i], span=[start, end], coordinate_space="focus", **extra)}


def _examples(study, records, limit=6):
    output, seen = [], set()
    for i, hit in records:
        item = study.rows[i]
        key = item["thread_id"] or item["document_id"]
        if key in seen:
            continue
        seen.add(key)
        output.append(_span(study, i, hit))
        if len(output) >= limit:
            break
    return output


def _coverage(study, members, size, examples, **predicate):
    members = list(dict.fromkeys(members))
    counts = support(study, members)
    return {**counts, "denominator": size, "rate": len(members) / size if size else None,
            "evidence_ref": study.evidence(members, **predicate), "examples": _examples(study, examples)}


def sentiment(study, mid, ids, filters):
    sig = _signals(study)

    def row(records, **predicate):
        grouped = defaultdict(list)
        for i in records:
            grouped[SENTIMENTS.get(sig[i]["sent"]["label"], "unknown")].append(i)
        if mid == "SL07":
            confirmed = len(records) - len(grouped["non_opinion"]) - len(grouped["unknown"])
            return {**predicate, "denominator": len(records),
                    "coverage": confirmed / len(records) if records else None,
                    "labels": [{"label": label, **_coverage(study, grouped[label], len(records),
                                 ((i, span) for i in grouped[label] for span in sig[i]["opinion"]),
                                 sentiment=label, **predicate)} for label in SENTIMENTS.values()],
                    "evidence_ref": study.evidence(records, role="sentiment_population", **predicate)}
        pos, neg = grouped["positive"], grouped["negative"]
        den = len(pos) + len(neg)
        polarity = [*pos, *neg]
        return {**predicate, "positive": len(pos), "negative": len(neg), "denominator": den, "research_documents": len(records),
                "unknown": len(grouped["unknown"]), "non_opinion": len(grouped["non_opinion"]),
                **({"mixed": len(grouped["mixed"]), "neutral": len(grouped["neutral"])}
                   if study.config.admission_version >= 5 else {}),
                "net_sentiment": (len(pos) - len(neg)) / den if den else None,
                "positive_rate": len(pos) / den if den else None, "negative_rate": len(neg) / den if den else None,
                "coverage": den / len(records) if records else None,
                "evidence_ref": study.evidence(polarity, role="positive_or_negative", **predicate),
                "positive_evidence": study.evidence(pos, sentiment="positive", **predicate),
                "negative_evidence": study.evidence(neg, sentiment="negative", **predicate),
                "examples": _examples(study, ((i, span) for i in polarity for span in sig[i]["opinion"]))}

    result = row(ids)
    result["by_group"] = [row(group, group=label) for label, group in sorted(groups_for(study.rows, ids, "group").items())]
    result["by_day"] = [row(group, date=label) for label, group in sorted(groups_for(study.rows, ids, "day").items())]
    result["by_source"] = [row(group, source=label) for label, group in sorted(groups_for(study.rows, ids, "source_id").items())]
    result["methods"] = dict(Counter(sig[i]["sent"]["method"] for i in ids))
    result["runtime"] = getattr(study, "_v2_sentiment_meta", None)
    result["target"] = "in_scope_discussion"
    if getattr(study, "target_domain", "general") != "general":
        result["target"] = "product_clauses"
        result["discussion_methods"] = dict(Counter(sig[i]["discussion_sentiment"]["method"] for i in ids))
        # These two sets intentionally overlap. Keep both views separate from
        # the mutually exclusive document denominator used for SL08 and SL09.
        for direction in ("positive", "negative"):
            mentions = [(i, obs) for i in ids for obs in sig[i]["opinion"]
                        if obs["polarity"] in (direction, "mixed")]
            indices = sorted({i for i, _ in mentions})
            result[direction + "_signals"] = {
                "documents": len(indices), "clauses": len(mentions),
                "threads": len({study.rows[i]["thread_id"] or study.rows[i]["document_id"] for i in indices}),
                "evidence_ref": study.evidence(indices, sentiment=direction, include_mixed=True),
                "examples": _examples(study, mentions, limit=3),
            }
    size = result["denominator"] if mid == "SL09" else sum(item["documents"] for item in result["labels"]
                                                          if item["label"] in {"negative", "positive", "mixed", "neutral"})
    return ("ready" if size >= 100 and result["coverage"] >= .15 else "exploratory" if size else "insufficient_data",
            "" if result["coverage"] else "No supported opinion in the analysis population", result)


REQUESTS = {"PR02": ACTIVE, "PR03": ACTIVE, "OD03": {"feature_request"}, "OD04": {"unmet_need"}}


def demand(study, mid, ids, filters):
    shared = "active_need" if mid in {"PR02", "PR03"} else mid
    return study._artifact(("demand", shared, filters), lambda: _demand(study, mid, ids))


def _demand(study, mid, ids):
    sig = _signals(study)
    accepted = REQUESTS[mid]
    groups = defaultdict(list)
    for i in ids:
        for hit in sig[i]["demand_states"]:
            if hit["state"] in accepted:
                groups[hit["state"]].append((i, hit))
    matches = list(chain.from_iterable(groups.values()))
    key = "active_need" if mid in {"PR02", "PR03"} else mid
    total = _coverage(study, (i for i, _ in matches), len(ids), matches, role=key)
    if key == "active_need" and getattr(study, "condition_plan", None) == "selection_conditions_v1":
        from .selection_conditions import summarize_conditions
        total["selection_conditions"] = summarize_conditions(study, ids, sig, ACTIVE)
    return ("ready" if total["documents"] >= 100 else "exploratory"), "", {**total, "hits": total["documents"], "states": [
        {"state": name, **_coverage(study, (i for i, _ in group), len(ids), group, state=name)}
        for name, group in sorted(groups.items())], "denominator_evidence": study.evidence(ids, role="demand_population")}


def _candidates(study, ids, mode):
    sig = _signals(study)
    records = {}
    for i in ids:
        hits = sig[i]["pain_spans"] if mode == "pain" else [
            item for item in sig[i]["demand_states"] if item["state"] in ACTIVE]
        for hit in hits:
            sentence = hit.get("sentence", "").strip()
            if len(sentence) < 16 and not (mode == 'pain' and study.config.admission_version >= 4):
                continue
            key = (i, sentence.casefold())
            if key not in records or hit.get("state") == "unmet_need":
                records[key] = (i, hit)
    return list(records.values())


def _issue_groups(study, ids):
    # A post can mention two different issues within one sentence. Keep both
    # labels but count the post once per label, independently of embedding fit.
    groups = defaultdict(dict)
    signals = _signals(study)
    for i in ids:
        for hit in signals[i]["pain_spans"]:
            groups[hit["label"]].setdefault(i, hit)
    return [{"cluster_id": f"{study.id}:pain:{label}", "name": label, "document_overlap_possible": True,
             **_coverage(study, members, len(ids), members.items(), role="pain", pain_theme=label)}
            for label, members in sorted(groups.items(), key=lambda pair: -len(pair[1]))]


def _clusters(study, ids, mode, filters):
    def build():
        candidates = _candidates(study, ids, mode)
        all_support = _coverage(study, (i for i, _ in candidates), len(ids), candidates, role=mode)
        sampled = candidates if len(candidates) <= 6000 else sorted(candidates, key=lambda item: stable_id(
            [study.id, study.rows[item[0]]["document_id"], item[1]["start"]]))[:6000]
        texts = [hit["sentence"][:300] for _, hit in sampled]
        data = {"support": {**all_support, "passages": len(candidates), "clustered_passages": len(sampled) if len(sampled) >= 8 else 0},
                "clusters": [], "noise": None, "diagnostics": {"method": "insufficient_support"}}
        if mode == "pain" and study.config.admission_version >= 4:
            data["issue_groups"] = _issue_groups(study, ids)
        if len(sampled) < 8:
            if data.get("issue_groups"):
                data["diagnostics"] = {"method": "product_issue_rules"}
                data["clusters"] = data.pop("issue_groups")
            return data
        try:
            vectors = study.embed(texts, 96)
        except UnavailableDependency:
            # Product signals have already been counted with real evidence.
            # An unavailable encoder must not remove that independent path.
            if study.config.admission_version < 5 or getattr(study, "legacy_targets", False) or not data.get("issue_groups"):
                raise
            data["support"]["clustered_passages"] = 0
            data["diagnostics"] = {"method": "product_issue_rules", "fit": {"state": "unavailable_dependency"}}
            data["clusters"] = data.pop("issue_groups")
            return data
        labels, names, info = topics.cluster_passages(vectors, texts, k=study.config.k_topics,
                                                     enhanced=study.config.profile == "balanced")
        title_entries = {}
        for label in sorted(set(labels) - {-1}):
            members = np.flatnonzero(labels == label).tolist()
            ordered = [sampled[j] for j, _ in _centroid_ids(vectors, members)]
            group = sorted({i for i, _ in ordered})
            states_supported = Counter(hit.get("state") or hit.get("label") for _, hit in ordered)
            unmet = {i for i, hit in ordered if hit.get("state") == "unmet_need"}
            by_group = groups_for(study.rows, group, "group")
            by_day = groups_for(study.rows, group, "day")
            by_source = groups_for(study.rows, group, "source_id")
            data["clusters"].append({"cluster_id": f"{study.id}:{mode}:{int(label)}", "name": _topic_name(names, label),
                                     **support(study, group), "passages": len(members), "terms": names.get(label, []),
                                     "states": dict(states_supported), "representatives": _examples(study, ordered),
                                     "unmet_documents": len(unmet),
                                     "unmet_evidence": study.evidence(unmet, role="explicit_unmet", cluster=int(label)),
                                     "breakdown": {key: [{key: label, "documents": len(items),
                                                          "evidence_ref": study.evidence(items, **{key: label})}
                                                         for label, items in sorted(values.items())]
                                                   for key, values in (("group", by_group), ("day", by_day), ("source", by_source))},
                                     "evidence_ref": study.evidence(group, role=mode, cluster=int(label)),
                                     "document_overlap_possible": True})
            if getattr(study, "grounded_titles", False):
                passages = {i: [] for i in group}
                for j in members:
                    i, hit = sampled[j]
                    passages[i].append(study.rows[i]["focus"][hit["start"]:hit["end"]][:300])
                title_entries[label] = group, data["clusters"][-1]["representatives"], passages
        if title_entries:
            naming = label_groups(study, title_entries, mode=mode)
            for label, row in zip(title_entries, data["clusters"], strict=True):
                titled(row, label, naming)
        noise = [sampled[j][0] for j in np.flatnonzero(labels < 0)]
        data["noise"] = {"passages": len(noise), "evidence_ref": study.evidence(noise, role=mode + "_noise")}
        data["diagnostics"] = {**_diagnostics(info), "selection_cap": 6000, "model": study.model()}
        if title_entries:
            data["diagnostics"]["title_method"] = "representative_phrase_v1"
        if not data["clusters"] and data.get("issue_groups"):
            data["clusters"] = data.pop("issue_groups")
            data["diagnostics"] = {"method": "product_issue_rules", "fit": data["diagnostics"]}
            data["support"]["clustered_passages"] = 0
        return data
    return study._artifact(("passage_clusters", mode, filters), build)


def _inspection_groups(study, ids):
    """Keep inspection subsets separate from all descriptive pain themes."""
    signals = _signals(study)
    legacy = {"inspection": defaultdict(set), "post_setup": defaultdict(set)}
    previous = {"inspection": defaultdict(set), "post_setup": defaultdict(set)}
    groups = {"inspection": defaultdict(set), "post_setup": defaultdict(set)}
    historical = study.config.admission_version < 5 or getattr(study, "legacy_targets", False)
    for i in ids:
        for hit in signals[i]["pain_spans"]:
            if _incident(hit, "inspection"):
                symptom = _symptom(hit)
                if not symptom:
                    continue
                key = (hit["label"], symptom)
                legacy["inspection"][key].add(i)
                if _AFTER_SETUP.search(hit["sentence"]):
                    legacy["post_setup"][key].add(i)
        if historical:
            continue
        old_hits = []
        current_hits = _inspection_spans(study, i, signals[i], previous_hits=old_hits)
        for target, hits in ((previous, old_hits), (groups, current_hits)):
            for hit in hits:
                key = (hit["label"], hit["symptom"])
                target["inspection"][key].add(i)
                if hit["post_setup"]:
                    target["post_setup"][key].add(i)
    # The historical IDs depend on the exact member sets. Register them for
    # snapshot replay only, never expose the broad sets as verified incidents.
    if historical:
        groups = legacy
    else:
        for archive, old_version in ((legacy, {}), (previous, {"incident_version": 2})):
            for mode, themes in archive.items():
                for (label, symptom), members in themes.items():
                    study.evidence(members, pain_theme=label, inspection=mode, symptom=symptom, **old_version)
    version = {} if historical else {"incident_version": 3}
    return {mode + "_groups": [
        {"name": symptom, "theme": label, **support(study, members),
         "evidence_ref": study.evidence(members, pain_theme=label, inspection=mode, symptom=symptom, **version)}
        for (label, symptom), members in sorted(themes.items(), key=lambda row: -len(row[1]))
    ] for mode, themes in groups.items()}


def passages(study, mid, ids, filters):
    if mid == "OD05":
        value = _clusters(study, ids, "need", filters)
    elif mid == "OD06":
        value = {**_clusters(study, ids, "pain", filters), **_inspection_groups(study, ids)}
        if getattr(study, "commerce_version", 1) == 2:
            from .resolutions import groups
            value["resolution_groups"] = groups(study, ids)
    else:
        need, pain = (_clusters(study, ids, mode, filters) for mode in ("need", "pain"))
        sig = _signals(study)
        active = [(i, hit) for i in ids for hit in sig[i]["demand_states"] if hit["state"] in ACTIVE]
        active_ids = {i for i, _ in active}
        need_or_pain = active_ids | {i for i, _ in _candidates(study, ids, "pain")}
        contexts = []
        for name, fields in (("usage", ("use",)), ("price", ("price_cues", "prices"))):
            examples = [(i, hit) for i in ids if i in need_or_pain for field in fields for hit in sig[i][field]]
            contexts.append({"context": name, **_coverage(study, (i for i, _ in examples), len(need_or_pain), examples, role=name)})
        alternatives = [(i, hit) for i in ids for hit in sig[i]["demand_states"]
                        if hit["state"] in {"workaround", "alternative_considered", "alternative_search"}]
        contexts.append({"context": "alternatives_and_workarounds",
                         **_coverage(study, (i for i, _ in alternatives), len(ids), alternatives, role="alternatives")})
        return ("exploratory" if need_or_pain else "insufficient_data", "" if need_or_pain else "No grounded need or pain",
                {"need": need, "pain": pain, "contexts": contexts, "active_need": _coverage(
                    study, active_ids, len(ids), active, role="active_need"), "context_join": "same focus document"})
    if value["diagnostics"].get("method") == "product_issue_rules":
        return "exploratory", "按商品反馈规则归类，主题可能重叠，请核对原文。", value
    if value.get("resolution_groups") and not value["clusters"]:
        return "exploratory", "按同句咨询和实际尝试分别回查。", value
    if value.get("inspection_groups") and not value["clusters"]:
        return "exploratory", "仅有可核查的使用故障语段，未形成聚类。", value
    return ("exploratory" if value["clusters"] else "insufficient_data",
            "" if value["clusters"] else "Fewer than eight eligible passages or noise-only fit", value)


def _facts(study, ids, sig):
    return [(i, fact) for i in ids for fact in sig[i]["prices"]]


def price(study, mid, ids, filters):
    sig = _signals(study)
    if mid == "MI28":
        stages = defaultdict(list)
        for i in ids:
            for hit in sig[i]["purchase"]:
                stages[hit["stage"]].append((i, hit))
        return ("exploratory" if stages else "insufficient_data", "" if stages else "No grounded purchase stage",
                {"stages": [{"stage": stage, **_coverage(study, (i for i, _ in values), len(ids), values, stage=stage)}
                            for stage, values in sorted(stages.items())], "denominator": len(ids), "overlap_possible": True,
                 "evidence_ref": study.evidence(ids, role="purchase_population")})
    facts = _facts(study, ids, sig)
    if mid == "PR24":
        hits = [(i, hit) for i in ids for hit in sig[i]["price_cues"]] + facts
        value = _coverage(study, (i for i, _ in hits), len(ids), hits, role="price_attention")
        by_role = defaultdict(list)
        for i, fact in facts:
            by_role[fact["kind"]].append((i, fact))
        # A dated mention is a window anchor, never the verified date of a campaign.
        days = groups_for(study.rows, {i for i, fact in by_role.get("促销价", ()) if _offer_anchor(fact)}, "day")
        promo_days = [{"date": day, "documents": len(members),
                       "evidence_ref": study.evidence(members, price_role="促销价", day=day, offer_anchor=True)}
                      for day, members in sorted(days.items())]
        return "exploratory", "", {**value, "facts": len(facts), "promotion_days": promo_days, "roles": [
            {"role": role, "mentions": len(records), **_coverage(study, (i for i, _ in records), len(ids), records, price_role=role)}
            for role, records in sorted(by_role.items())], "denominator_evidence": study.evidence(ids, role="price_population")}
    seed_tokens = [s.strip().lower() for s in (getattr(study.config, "seeds", ()) or ()) if len(s.strip()) >= 2]
    grouped_prices = study.config.admission_version >= 5
    detailed = grouped_prices and getattr(study, "commerce_version", 1) == 2
    observed = set()
    cohorts = defaultdict(list)
    omitted = []
    for i, fact in facts:
        fact_kind = fact["kind"]
        if fact_kind == "未分类" and fact.get("period") in ("month", "year", "week", "day"):
            fact_kind = "订阅"
        if (fact.get("omitted_reason") if grouped_prices else study.config.admission_version >= 4 and _PRICE_UNRELATED_FEE_RE.search(str(fact.get("context") or ""))):
            omitted.append((i, fact))
            continue
        if fact["currency"].startswith("unknown") or fact_kind == "未分类":
            omitted.append((i, fact))
            continue
        target_id = fact.get("target_id")
        target_label = fact.get("target_label") or target_id
        if study.config.admission_version >= 3 and not target_id:
            clause_ctx = str(fact.get("context") or "")
            low_ctx = clause_ctx.lower()
            doc_ctx = str(study.rows[i].get("focus") or "").lower()
            has_category_seed = bool(seed_tokens) and (
                any(tok in low_ctx for tok in seed_tokens) or any(tok in doc_ctx for tok in seed_tokens)
            )
            if not has_category_seed or _PRICE_UNRELATED_FEE_RE.search(clause_ctx):
                omitted.append((i, fact))
                continue
            target_id = "category_reference"
            target_label = "品类级参考价"
        if fact["upper"] is None:
            roles = [("point", fact["value"])]
        else:
            roles = [("low", fact["value"]), ("high", fact["upper"])]
        for role, amount in roles:
            key = (fact["currency"], fact["period"], target_id or "category_reference", fact_kind, role)
            if grouped_prices:
                key += (fact["market"], fact["publication_month"], fact["specification"])
                if detailed:
                    # An unknown market, date or bundle is not a shared value.
                    isolated = (fact["market"] == "unknown" or fact["publication_month"] == "unknown"
                                or any(x in fact["specification"] for x in ("bundle", "套装", "含配件", "加赠")))
                    key += (i if isolated else -1,)
                if (i, key, amount) in observed:
                    continue
                observed.add((i, key, amount))
            enriched_fact = fact if fact.get("target_label") else {**fact, "target_label": target_label or "品类级参考价"}
            cohorts[key].append((i, enriched_fact, amount))
    output = []
    for key, observations in sorted(cohorts.items()):
        members, records, values = zip(*observations, strict=True)
        currency, period, target, kind, role = key[:5]
        cohort = {"currency": currency, "period": period, "target": target, "kind": kind, "amount_role": role}
        if study.config.admission_version >= 3:
            cohort['target_label'] = records[0].get('target_label', target)
        if grouped_prices:
            cohort.update(market=key[5], publication_month=key[6], specification=key[7])
        bins = np.histogram_bin_edges(values, bins=min(20, max(1, int(np.sqrt(len(values))))))
        codes = np.clip(np.searchsorted(bins, values, side="right") - 1, 0, len(bins) - 2)
        bucket_rows = []
        for index in range(len(bins) - 1):
            chosen = [n for n in range(len(members)) if codes[n] == index]
            bucket_rows.append({"lower": float(bins[index]), "upper": float(bins[index + 1]),
                                "inclusive_upper": index == len(bins) - 2, "mentions": len(chosen),
                                "evidence_ref": study.evidence((members[n] for n in chosen), bucket=index, **cohort),
                                "examples": _examples(study, ((members[n], records[n]) for n in chosen), limit=2)})
        kde = []
        if len(values) >= 10 and len(set(values)) >= 3:
            from scipy.stats import gaussian_kde
            points = np.linspace(min(values), max(values), 32)
            kde = [{"value": float(point), "density": float(density)} for point, density in zip(
                points, gaussian_kde(values)(points), strict=True)]
        threads = {study.rows[i]["thread_id"] or study.rows[i]["document_id"] for i in members} if grouped_prices else set()
        extra = {}
        if detailed:
            from .target_facts import thread_counts
            extra = thread_counts(study, members)
            extra.update(threads=extra["known_threads"], isolated=key[8] != -1)
        output.append({**cohort, **stats.desc(values), "observations": len(values), "documents": len(set(members)),
                       **({"threads": len(threads)} if grouped_prices else {}), **extra,
                       "buckets": bucket_rows, "kde": kde, "evidence_ref": study.evidence(members, **cohort),
                       "examples": _examples(study, zip(members, records, strict=True))})
    return ("exploratory" if output else "insufficient_data", "" if output else
            ("No amounts with known currency, price role and grounded target" if study.config.admission_version >= 3 else "No amounts with a known currency and price role"),
            {"facts": len(facts), "fact_documents": len({i for i, _ in facts}),
             "cohort_keys": ["currency", "period", "target", "kind", "amount_role"] +
                            (["market", "publication_month", "specification"] if grouped_prices else []),
             "cohorts": output, **(money_facts.summaries(study, ids, facts) if grouped_prices else {}),
             "omitted_mentions": len(omitted), "omitted_examples": _examples(study, omitted),
             "evidence_ref": study.evidence((i for i, _ in facts), role="money_facts"),
             "omitted_evidence": study.evidence((i for i, _ in omitted), role="ambiguous_currency_price_role_or_target"
                                               if study.config.admission_version >= 3 else "ambiguous_currency_or_price_role")})


def entities(study, mid, ids, filters):
    verified_sources = {"v3_alias_migration", "public_catalog_corpus", "cpsc_corpus", "wikidata_corpus"}
    grounded = defaultdict(dict)
    for i in ids:
        text = study.rows[i]["focus"]
        for entity in study.v4_features.get(i, {}).get("entities", ()):
            if (entity.get("kind") != "brand" or entity.get("role") != "domain_brand"
                    or entity.get("source") not in verified_sources or not entity.get("entity_id")):
                continue
            start, end = entity.get("start"), entity.get("end")
            if isinstance(start, int) and isinstance(end, int) and 0 <= start < end <= len(text) and text[start:end] == entity.get("s"):
                grounded[entity["entity_id"]].setdefault(i, entity)
    if not grounded:
        return "unsupported_source", "Verified entity role and grounded spans required", {}
    result = []
    for key, members in sorted(grounded.items()):
        sample = next(iter(members.values()))
        value = {"entity_id": key, "label": sample.get("canonical") or sample.get("s"),
                 "identity_sources": sorted({item["source"] for item in members.values()}),
                 **_coverage(study, members, len(ids), members.items(), entity_id=key)}
        if mid == "MI07":
            value["days"] = [{"date": day, "documents": len(group), "evidence_ref": study.evidence(group, entity_id=key, day=day)}
                             for day, group in sorted(groups_for(study.rows, members, "day").items())]
        result.append(value)
    combined = _coverage(study, (i for records in grounded.values() for i in records), len(ids), (), role="verified_brand_mentions")
    return "exploratory", "", {"entities": result, "covered_documents": combined["documents"], "denominator": len(ids),
                               "rate": combined["rate"], "evidence_ref": combined["evidence_ref"]}
