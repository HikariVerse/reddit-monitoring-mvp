"""Versioned money observations. Unknown units and incidental fees remain evidence."""
from collections import defaultdict
from decimal import Decimal
import re

from research import semantics, relevance

UNIT = r"(?:US\$|CA\$|AU\$|HK\$|NZ\$|INR|USD|CAD|AUD|EUR|GBP|CNY|JPY|HKD|NZD|RMB|Rs\.?|人民币|[$€£¥￥₹])"
SUFFIX = r"(?:INR|USD|CAD|AUD|EUR|GBP|CNY|JPY|HKD|NZD|RMB|rupees?|dollars?|bucks?|euros?|pounds?|人民币|美元|欧元|英镑|日元|元)"
NUMBER = r"(?:\d{1,3}(?:,\d{2}){1,2},\d{3}(?:\.\d{1,2})?|\d{1,3}(?:,\d{3}){1,2}(?:\.\d{1,2})?|\d{1,3}(?:\.\d{3}){1,2}(?:,\d{1,2})?|\d{1,8}(?:[.,]\d{1,2})?)"
MONEY = re.compile(
    rf"(?<![A-Za-z0-9_.])(?:(?P<pre>{UNIT})[ \t]*)?(?P<lower>{NUMBER})(?:[ \t]*(?P<scale>[k千万]))?"
    rf"(?:[ \t]*(?:–|—|-|~|\bto\b|至|到)[ \t]*(?:(?P<unit2>{UNIT})[ \t]*)?(?P<upper>{NUMBER})(?:[ \t]*(?P<scale2>[k千万]))?)?"
    rf"(?:[ \t]*(?P<post>{SUFFIX}))?(?![A-Za-z0-9_]|[.,]\d)", re.I)
TRANSLATE = str.maketrans("０１２３４５６７８９，．＄Ｋ～", "0123456789,.$K~")
SCALES = {"k": 1000, "千": 1000, "万": 10000}
CURRENCIES = {**semantics.CURRENCIES, "rmb": "CNY", "人民币": "CNY", "美元": "USD", "欧元": "EUR",
              "英镑": "GBP", "日元": "JPY", "￥": "unknown_yen_yuan", "₹": "INR", "rupee": "unknown_rupee",
              "rupees": "unknown_rupee", "rs": "unknown_rupee", "rs.": "unknown_rupee"}
MARKETS = {"US": r"\b(?:in|from|for)\s+(?:the\s+)?(?:US|USA|United States)\b|美国",
           "IN": r"\bindia\b|印度", "GB": r"\b(?:UK|Britain|United Kingdom)\b|英国",
           "CA": r"\bcanada\b|加拿大", "AU": r"\baustralia\b|澳大利亚|澳洲",
           "CN": r"\bchina\b|中国", "DE": r"\bgermany\b|德国", "JP": r"\bjapan\b|日本"}
NON_MONEY = re.compile(r"^\s*(?:%|percent\b|(?:km|kilomet\w*|miles?|races?|marathons?|runs?|running|steps?|mi|meters?|"
                       r"mins?|minutes?|seconds?|secs?|times?|mph|hours?|days?|months?|years?|pounds? of|lbs?|kg|mg|g|mm|cm|pairs?|shoes?|people|likes?|followers?)\b|"
                       r"公里|英里|米|次|双|人|小时|天|年|个月)", re.I)
BUDGET = re.compile(r"\b(?:budget|under|up to|at most|no more than|less than|maximum|max|not to spend more than|"
                    r"within|can spend|willing to pay|around|afford|ideally below)\b|预算|不超过|以内|买得起", re.I)
PAID = re.compile(r"\b(?:paid|purchased|bought|spent|ordered|got (?:it|them) for|cost me)\b|实付|买了|买成|成交价|花了", re.I)
PRICE = re.compile(r"\b(?:price|retails?|costs?|msrp|rrp|listed|priced|list price|asking price)\b|标价|售价|定价|原价|报价", re.I)
DEAL = re.compile(r"\b(?:sale|deal[s]?|coupon|promo(?:tion)?|discounted|marked down|on offer|now only)\b|促销|折后|到手价|优惠价", re.I)
SHIPPING = re.compile(r"\b(?:shipping|postage|delivery fee|shipping fee|freight|import duty|tax(?:es)?|customs)\b|运费|税费|邮费|快递费", re.I)
ADDON = re.compile(r"\b(?:cable|adapter|charger|case|straps?|eartips?|ear tips?|spare battery|insoles?|socks?|laces?)\b|保护壳|耳套|配件|充电线|鞋带|鞋垫", re.I)
BUNDLE = re.compile(r"\b(?:bundle|set of \d+|\d+[- ]pack|pair of .{0,24} and|(?:with|including|plus) (?:an? )?(?:extra |additional |spare )?"
                    r"(?:battery|panel|case|charger|cable|pack|insoles?|socks?|laces?|accessories))\b|套装|含配件|含鞋垫|加赠|\d+件套", re.I)
SPEC = re.compile(r"\b(?:\d+(?:[.]\d+)? ?(?:GB|TB|Wh|kWh|mAh)|(?:US|EU|UK|size) ?\d+(?:[.]\d+)?)\b|[0-9]{2}码", re.I)
NOT_PAID = re.compile(r"\b(?:if|would|could|might|not|never|didn't|considering|planning|haven't|before)\b|还没|没买|想买|[?？]", re.I)
BOUNDARY = re.compile(r"(?<!\d),(?!\d)|[,，;；](?!\d)|\b(?:but|whereas|instead|while|versus|vs|plus)\b|但是|而且|另外", re.I)


def value(raw, scale):
    decimal = re.search(r"[.,](\d{1,2})$", raw)
    whole = raw[:decimal.start()] if decimal else raw
    number = whole.replace(".", "").replace(",", "") + ("." + decimal[1] if decimal else "")
    return float(Decimal(number) * SCALES.get((scale or "").lower(), 1))


def market_and_unit(markers, context, group):
    codes = {CURRENCIES.get(u.lower(), u.upper()) for u in markers}
    markets = [key for key, pattern in MARKETS.items() if re.search(pattern, context, re.I)]
    market = markets[0] if len(markets) == 1 else "unknown"
    source = "explicit" if codes else "missing"
    if "unknown_dollar" in codes and codes & {"USD", "CAD", "AUD", "HKD", "NZD"}:
        codes.remove("unknown_dollar")
    if "unknown_yen_yuan" in codes and codes & {"CNY", "JPY"}:
        codes.remove("unknown_yen_yuan")
    if "unknown_rupee" in codes and ("INR" in codes or market == "IN" or re.search("india", group, re.I)):
        codes.discard("unknown_rupee")
        if "INR" not in codes:
            source = "rupee_with_market" if market == "IN" else "rupee_with_community"
        codes.add("INR")
    currency = next(iter(codes)) if len(codes) == 1 else "unknown_mixed" if codes else "unknown"
    return currency, market, source


def amount_role(left, right, role):
    if re.search(r"(?:costs?|price is|priced at)\s+(?:around|about|roughly)\s*$|售价约\s*$", left, re.I):
        return "标价"
    if re.match(r"\s*(?:more|extra|less|cheaper|higher|difference|or so more)\b", right, re.I) or re.search(
            r"(?:extra|another|difference of|贵了?|便宜了?|差价)\s*$", left, re.I):
        return "价差"
    if re.match(r"\s*(?:off\b|优惠|折扣|立减)", right, re.I) or re.search(r"(?:save|discount of|立减|优惠了?)\s*$", left, re.I):
        return "优惠额"
    context = left + " " + right
    if SHIPPING.search(context) and (SHIPPING.search(left[-25:]) or SHIPPING.match(right.strip())):
        return "运费"
    if ADDON.search(context) and not BUNDLE.search(context):
        return "配件"
    cues = []
    for name, rule in (("预算", BUDGET), ("实付", PAID), ("标价", PRICE), ("促销价", DEAL), ("订阅", semantics.PRICE_RE["订阅"])):
        if name == "实付" and NOT_PAID.search(context):
            continue
        cues.extend((len(left) - m.end(), name) for m in rule.finditer(left))
        cues.extend((m.start() + 9, name) for m in rule.finditer(right[:36]))
    if PAID.search(left[-48:]) and not NOT_PAID.search(context) and not re.search(r"\b(?:msrp|list price)\b|标价", left[-18:], re.I):
        return "实付"
    if cues:
        return min(cues)[1]
    if role == "promotion":
        return "促销价"
    if re.search(r"(?:\b(?:for|at|is)\b|售价)\s*$", left, re.I):
        return "标价"
    return "未分类"


PACKAGE = re.compile(r"\b(?:pack of \d+|\d+\s*(?:pairs?|pieces?|units?|pcs)|single pair|two pairs?|three pairs?|"
                     r"refurbished|pre[- ]owned|open[- ]box|second[- ]hand|used pair|brand new)\b|二手|翻新|全新|单件|\d+双", re.I)


def offer_details(context):
    # Keep simultaneous size, packaging and accessory qualifiers. A size such
    # as UK 10 describes the shoe and does not identify the country of sale.
    qualifiers = sorted({m.group().casefold() for pattern in (SPEC, BUNDLE, PACKAGE)
                         for m in pattern.finditer(context)})
    location = SPEC.sub(" ", context)
    markets = [key for key, pattern in MARKETS.items() if re.search(pattern, location, re.I)]
    return (" · ".join(qualifiers) or "unspecified",
            markets[0] if len(markets) == 1 else "unknown", len(markets) > 1)


def extract(text, *, detailed=False, mentions=(), group="", day=None, role="core", category=None, original=None):
    if not any(c.isdigit() for c in text):
        return []
    facts = []
    previous = None
    contiguous = None
    for start, end, sentence in semantics.sentences(text):
        prior, previous = previous, (start, end, sentence)
        normalized = sentence.translate(TRANSLATE)
        if not re.search(r"\d", normalized):
            continue
        cuts = list(BOUNDARY.finditer(normalized))
        for match in MONEY.finditer(normalized):
            m = match
            a, b = m.span()
            begin = max((c.end() for c in cuts if c.end() <= a), default=0)
            finish = min((c.start() for c in cuts if c.start() >= b), default=len(sentence))
            left, right = sentence[begin:a], sentence[b:finish]
            markers = [m[k] for k in ("pre", "unit2", "post") if m[k]]
            kind = amount_role(left, right, role)
            if m["pre"] == "$" and re.match(r"\s*US\b", right, re.I):
                b += re.match(r"\s*US\b", right, re.I).end()
                markers.append("USD")
            if re.search(r"(?:[$€£₹]|\b(?:USD|AUD|INR|EUR|CAD))[^()]{0,22}\(\s*$", left, re.I) and markers:
                kind = "换算参考"
            if not markers:
                cue = re.search(r"(?:budget(?: of)?|under|at most|up to|max(?:imum)?|around|less than|paid|spent|price|costs?|"
                                r"预算|不超过|花了|实付|售价|标价)(?:\s+(?:is|about|around|of|falls|below|for|than)){0,3}[ ~:\\\\约为在]*$",
                                left[-54:], re.I)
                if re.search(r"(?i)\b(?:bmi|weight|age|foot size|height|time|shoe size|pace|speed|feet size|sizes?)\b|体重|身高|年龄|尺码", left[-44:]) and not re.search(r"(?i)budget|price|预算|价格", left[-28:]):
                    continue
                if not cue or kind not in ("预算", "标价", "实付") or NON_MONEY.match(right):
                    continue
                if not (m["scale"] or m["scale2"]) and int(re.sub(r"\D", "", m["lower"])) < 10:
                    continue
            if not markers and re.search(r"\b(?:run|race|mile|distance|marathon|pace)\b", right[:17], re.I):
                continue
            if m["post"] and m["post"].lower().startswith("pound") and kind == "未分类":
                continue
            lower = value(m["lower"], m["scale"] or (m["scale2"] if len(m["lower"]) < 3 else None))
            upper = value(m["upper"], m["scale2"] or m["scale"]) if m["upper"] else None
            if lower > 10_000_000 or upper is not None and not lower <= upper <= 10_000_000:
                continue
            context = sentence[begin:finish]
            currency, market, source = market_and_unit(markers, context, group)
            period = next((key for key, name in (("monthly", r"mo(?:nth)?\b|月"), ("annual", r"yr\b|year\b|年"),
                                                  ("weekly", r"week\b|周"), ("daily", r"day\b|天"))
                           if re.match(rf"\s*(?:/|per\s+)\s*(?:{name})", right, re.I)), "unspecified")
            if period != "unspecified" and kind == "未分类":
                kind = "订阅"
            local = [h for h in mentions if start + begin <= h["start"] < start + finish]
            if not local and re.search(r"(?:which|that)\s+(?:cost|was|is)|(?:priced|bought) (?:for|at)", left, re.I):
                local = [h for h in mentions if start <= h["start"] < start + begin and start + begin - h["end"] < 64]
            resolution = "local"
            # Allow a bare receipt after a single, explicit purchase. A competing
            # object, hypothetical, previous quote or other fee breaks the link.
            if (not local and prior and kind == "实付" and not begin and
                    re.fullmatch(r"\s*(?:I\s+(?:paid|spent)|it\s+cost\s+me|我?实付|我?花了)\s*", left, re.I) and
                    re.fullmatch(r"\s*(?:for (?:it|them))?[.!。！\s]*", right, re.I)):
                before, until, phrase = prior
                matches = [h for h in mentions if before <= h["start"] < until and h.get("model")]
                if contiguous is None:
                    contiguous = " ".join((original or text).split())
                if (len(matches) == 1 and start - matches[0]["end"] < 90 and PAID.search(phrase)
                        and not NOT_PAID.search(phrase) and len(phrase) < 145
                        and not re.search(r"\b(?:and|or|vs|but|with|also|instead|another)\b|[+&$₹£€¥￥]|还有|另外|和|或者", phrase, re.I)
                        and {h["canonical"] for h in mentions if before <= h["start"] < until} == {matches[0]["canonical"]}
                        and " ".join(text[before:end].split()) in contiguous):
                    local = matches
                    context = text[before:start + finish]
                    currency, market, source = market_and_unit(markers, context, group)
                    resolution = "previous_purchase"
            brands = {h["canonical"] for h in local}
            models = {h["model"] for h in local if h["model"]}
            if brands and re.search(r"\(\s*$", left) and kind in ("未分类", "预算"):
                kind = "标价"
            spec = BUNDLE.search(context) or SPEC.search(context)
            specification = spec.group().casefold() if spec else "unspecified"
            conflict = False
            if detailed:
                specification, market, conflict = offer_details(context)
            name, target = None, None
            if len(brands) == 1 and len(models) <= 1:
                name = " ".join([*brands, *models])
                target = ("model:" if models else "brand:") + name.casefold()
            elif not brands and category and not models:
                name, target = category, "category:" + category.casefold()
            month = day[:7] if day else "unknown"
            omitted = ("market" if conflict else "currency" if currency.startswith("unknown") else
                       "role" if kind not in ("预算", "实付", "标价", "促销价", "订阅") else
                       "target" if not target else
                       "specification" if kind != "预算" and not target.startswith("model:") and
                       (not category or target != "category:" + category.casefold() or
                        not re.search(r"\d", category)) else
                       "context" if role != "core" else None)
            facts.append({"value": lower, "upper": upper, "raw": text[start + a:start + b], "start": start + a, "end": start + b,
                          "currency": currency, "currency_source": source, "kind": kind, "context": context,
                          "target_id": target, "target_label": name or "", "period": period, "market": market,
                          "publication_month": month, "specification": specification, "scope_role": role,
                          "omitted_reason": omitted, "coordinate_space": "focus" if role == "core" else "normalized",
                          "target_resolution": resolution if local else "category" if target else "unresolved", "method": "localized_money_v5"})
            if len(facts) >= 32:
                return facts
    return facts


def outside_core(study, i):
    row = study.rows[i]
    facts = extract(row["norm"], group=row["group"], day=row["day"], role=row["scope_role"])
    if row["scope_role"] == "promotion":
        # A deals roundup can contain dozens of other products on separate lines.
        anchor = relevance.pattern(study.config.seeds)
        facts = [fact for fact in facts if anchor.search(fact["context"])]
    return facts


def group_evidence(study, records):
    groups = defaultdict(list)
    for i, fact in records:
        groups[(fact["scope_role"], fact["kind"], fact["currency"])].append((i, fact))
    output = []
    for (role, kind, currency), values in sorted(groups.items(), key=lambda x: (-len(x[1]), x[0])):
        members = sorted({i for i, _ in values})
        output.append({"scope_role": role, "kind": kind, "currency": currency, "mentions": len(values),
                       "documents": len(members),
                       "examples": [{k: fact[k] for k in ("raw", "value", "upper", "target_label", "market", "publication_month",
                                                         "specification", "omitted_reason", "currency_source")}
                                    for _, fact in values[:3]],
                       "evidence_ref": study.evidence(members, money_scope=role, kind=kind, currency=currency)})
    return output


def money_claim(study, index, predicate, signals):
    role = predicate["money_scope"]
    entries = signals[index]["prices"] if role == "core" else outside_core(study, index)
    return {"facts": [x for x in entries if x["kind"] == predicate["kind"] and x["currency"] == predicate["currency"]]}


def summaries(study, ids, facts):
    context = []
    if set(ids) == set(study.core) and study.evidence_parent is None:
        for i, row in enumerate(study.rows):
            if row.get("scope_role") in ("promotion", "channel"):
                context.extend((i, fact) for fact in outside_core(study, i))
    return {"price_groups": group_evidence(study, facts), "context_amounts": group_evidence(study, context)}
