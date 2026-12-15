"""Span-grounded targets, observations and relations for version 5 research.

All intervals refer to the stored focus. A name in an options list is a mention,
not an endorsement. A clause with multiple possible owners is left unbound.
"""
import re
from functools import lru_cache

from research import relevance, semantics
from .product_scope import RUN_SHOE, SHOE, rx


# Canonical names, localized surfaces and distinctive model families. Generic
# words (e.g. "on", "cloud", "pro") alone never identify a manufacturer.
FOOTWEAR = {
    "ASICS": (r"asics|亚瑟士|爱世克斯", r"novablasts?|gel[ -]?(?:kayanos?|nimbus|cumulus|pulse|excite|contend|zaraca|1130)|gt[ -]?2000|superblast|metaspeed"),
    "HOKA": (r"hokas?(?: one one)?|霍卡", r"speedgoats?|clifton|bondi|cielo x1|mach x"),
    "Nike": (r"nikes?|耐克", r"vomero(?: plus)?|vaporfly|alphafly|pegasus|winflo|run defy"),
    "Puma": (r"puma|彪马", r"magmax|deviate nitro(?: elite)?|velocity nitro|skyrocket lite|glidepacer pro|softride sway"),
    "Skechers": (r"skechers|sketchers|斯凯奇", r"go ?run consistent"),
    "adidas": (r"adidas|阿迪达斯", r"adizero(?: boston| evo sl)?|evo sl|galaxy(?= [0-9])|duramo(?: rc| sl)?|ultraboost"),
    "New Balance": (r"new balance|nbs?|新百伦", r"(?:nb ?|fresh foam x? ?)?1080v\d+|nb ?880(?:v\d+)?|sc elite"),
    "Saucony": (r"saucony|索康尼", r"endorphin (?:pro|speed)|triumph(?= \d)"),
    "Brooks": (r"brooks|布鲁克斯", r"glycerin(?: max)?|adrenaline gts|ghost max|ariel(?= \d)|addiction(?= \d)"),
    "Salomon": (r"salomon|萨洛蒙", r"ultra glides?|aero glides?|speedcross"),
    "Decathlon": (r"decathlon|迪卡侬", r"jogflow(?: [0-9]{3})?|kiprun"),
    "Norda": (r"norda", None),
    "Mount to Coast": (r"mount to coast|m2c", None),
    "Mizuno": (r"mizuno|美津浓", r"wave rider"),
    "Merrell": (r"merrell|迈乐", r"mtl skyfire"),
    "Altra": (r"altra", r"olympus 275"),
    "Anta": (r"anta|安踏", None),
    "Li-Ning": (r"li[ -]?ning|李宁", r"feidan"),
    "Topo Athletic": (r"topo athletic", r"ultraventure"),
    "The North Face": (r"(?:the )?north face", r"altamesa 500(?: v\d+)?"),
    "On": (r"on running", r"cloudmonster|cloudsurfer|cloudrunner"),
}
DOMAINS = {
    "footwear": RUN_SHOE,
    "audio": rx(r"headphones?|earbuds?|earphones?|headsets?|open[ -]ear|shokz|earcups?|耳机|音箱"),
    "power": rx(r"\b(?:power station|portable power|ecoflow|jackery|bluetti|solar generator)\b|储能|移动电源|户外电源"),
    "keyboard": rx(r"keyboards?|keycaps?|switches|keychron|键盘|键帽|轴体"),
    "home": rx(r"vacuum|roborock|cleaner|吸尘|扫地机"),
    "coffee": rx(r"grinder|espresso|coffee|磨豆|咖啡"),
    "outdoor": rx(r"backpacks?|\btents?\b|sleeping bags?|背包|帐篷|睡袋"),
    "ai": rx(r"\b(?:ai|llm|cursor|claude|gpt|chatgpt|windsurf|copilot|deepseek|coding|chatbot|openai)\b|大模型|人工智能"),
}
EXTRA = {
    "coffee": {"1Zpresso": r"1zpresso", "Timemore": r"timemore|泰摩", "Baratza": r"baratza",
               "Comandante": r"comandante", "KINGrinder": r"kingrinder", "Fellow": r"fellow (?:ode|opus)"},
    "outdoor": {"Osprey": r"osprey", "Gregory": r"gregory", "Deuter": r"deuter", "Naturehike": r"naturehike|挪客",
                "Decathlon": r"decathlon|迪卡侬", "Big Agnes": r"big agnes", "The North Face": r"the north face|北面"},
}
SHOE_ATTRIBUTES = {
    "鞋楦与宽度": r"\b(?:toe ?box|narrow(?:er|est|ness)?|width|wide(?:r|st)?|pinch\w*|squeeze\w*|cramped|forefoot|midfoot)\b|鞋楦|鞋头|偏窄|宽度|挤脚|太挤|宽脚",
    "尺码与贴合": r"\b(?:fit(?:s|ted|ting)?|siz(?:e\w*|ing)|too (?:tight|loose|short|long)|heel slip|true to size)\b|偏码|偏大|偏小|尺码|掉跟|合脚|不跟脚",
    "缓震与脚感": r"\b(?:cushion\w*|shock absorption|midsole|responsive|bounce|plush|springy|stiff|firmness|too (?:hard|soft))\b|缓[震振]|回弹|脚感|中底|太硬|太软",
    "支撑与稳定": r"\b(?:stabil\w*|unstable|stable|support\w*|(?:over)?pronat\w*|arch(?:es)?)\b|足弓|支撑|稳定|内旋",
    "抓地与防滑": r"\b(?:grip\w*|traction|slippery|slipp?ing|skid\w*|lugs?)\b|抓地|打滑|防滑",
    "耐用与磨损": r"\b(?:durab\w*|worn out|wear(?:s|ing)? (?:out|down)|outsole|rubber|(?:sole|upper) (?:split|tore|peel\w*)|ripped|fell apart|lasted)\b|耐用|开胶|磨损|脱底|破洞|断底",
    "跟差与鞋底高度": r"\b(?:(?:heel[ -]to[ -]toe|heel|zero|\d+ ?mm) (?:height|drop)|stack height|rear foot stack)\b|跟差|前后掌落差|鞋底厚度",
    "穿着舒适度": r"\b(?:comfort\w*|discomfort|uncomfortable|blisters?|chaf\w*|breathab\w*|hurt(?:s|ing)? my (?:feet|toes|heels?)|lightweight)\b|透气|舒服|舒适|磨脚|脚疼|起泡|轻便",
}
OTHER_ATTRIBUTES = {
    "coffee": {"研磨与调节": r"\b(?:grind size|grind quality|burrs?|fines|uniformity|consistency|clicks?|adjust\w*|clump\w*)\b|研磨|细粉|刀盘|调节|均匀"},
    "outdoor": {"容量与收纳": r"\b(?:capacity|compartment\w*|pockets?|storage|volume)\b|容量|收纳|隔层",
                "负重与背负": r"\b(?:straps?|hip belt|load|back support|suspension)\b|肩带|背负|负重"},
}
ATTRS = {key: [(attr, rx(pattern)) for attr, pattern in values.items()]
         for key, values in {"footwear": SHOE_ATTRIBUTES, **OTHER_ATTRIBUTES}.items()}

@lru_cache(maxsize=1)
def footwear_matcher():
    branches, keys = [], {}
    for brand, (name, model) in FOOTWEAR.items():
        for is_model, pattern in ((True, model), (False, name)):
            if not pattern:
                continue
            key = "alias" + str(len(keys))
            keys[key] = (brand, is_model)
            version = r"(?:[ -]?v?\d{1,2}s?)?" if is_model else ""
            branches.append(rf"(?P<{key}>(?:{pattern}){version})")
    return rx(r"(?<![a-z0-9])(?:" + "|".join(branches) + r")(?![a-z0-9])"), keys


def domain_for(seeds):
    from .commercial import BRAND_CATALOG
    topic = " ".join(seeds)
    for category, pattern in DOMAINS.items():
        if pattern.search(topic):
            return category
    if footwear_matcher()[0].search(topic):
        return "footwear"
    return next((cfg["domain"] for name, cfg in BRAND_CATALOG.items() if name.casefold() in {s.casefold() for s in seeds}), "general")


NEXT_VERSION = rx(r"\s+(?:vs\.?|versus|or|还是)\s+v?(\d{1,2})(?=\s*(?:$|[?？!,，;；]|\.(?!\d)))")


def entities(text, domain, seeds, *, generations=False):
    from .commercial import _extract_brands_in_text, BRAND_CATALOG
    found = []
    if domain == "footwear":
        matcher, keys = footwear_matcher()
        for m in matcher.finditer(text):
            brand, is_model = keys[m.lastgroup]
            raw = m.group()
            model = None
            if is_model:
                model = re.sub(r"(?<=\d)s$", "", raw, flags=re.I).title()
                model = re.sub(r"(?<=[a-z])(?=\d{1,2}$)", " ", model)
            found.append((brand, m.start(), m.end(), model))
            # Accept a shortened second generation only in an explicit comparison
            # that ends there. Exclude sizes, amounts, distances and dates.
            if generations and model and (version := re.fullmatch(r"(.+?) [V]?(\d{1,2})", model)):
                other = NEXT_VERSION.match(text, m.end())
                if other and 0 < abs(int(version[2]) - int(other[1])) <= 2:
                    found.append((brand, other.start(1), other.end(1),
                                  model[:-len(version[2])] + other[1]))
    else:
        for brand, a, b, _ in _extract_brands_in_text(text, seeds):
            actual = BRAND_CATALOG[brand]["domain"]
            if domain != "general" and actual != domain:
                continue
            if domain == "general" and actual == "ai" and not DOMAINS["ai"].search(" ".join(seeds)):
                continue
            found.append((brand, a, b, None))
        for brand, pattern in EXTRA.get(domain, {}).items():
            found.extend((brand, m.start(), m.end(), None) for m in re.finditer(
                rf"(?<![a-z0-9])(?:{pattern})(?![a-z0-9])", text, re.I))
    return [{"entity_id": "brand:" + name, "canonical": name, "model": model, "s": text[a:b], "raw": text[a:b],
             "t": "MODEL" if model else "BRAND", "target": name, "start": a, "end": b, "coordinate_space": "focus"}
            for name, a, b, model in sorted(found, key=lambda item: item[1])]

USED = rx(r"\b(?:i|we|i've|we've|i have|we have)\s+(?:(?:am|been|currently|recently|already|usually|used to|just)\s+){0,3}(?:wear\w*|wore|running in|run in|own(?:ed)?|tried|use|using|bought|got|have a pair|have(?= (?:a pair of |[a-z0-9]{2,20})))\b|我(?:穿|用|买|入手|试过)|穿了|用过")
PLANNED = rx(r"\b(?:if|may|might|should|would|could|plan\w*|consider\w*|thinking of|want(?:ing)? to|intend|will|looking to|hope to|going to|tempted to|before i)\b|[?？]|打算|计划|想换|想买|准备|考虑|是否|要不要|如果")
NEGATED = rx(r"\b(?:didn't|never|not|haven't|won't|don't|couldn't|wouldn't|no longer)\b|(?:没|不)(?:有|会|再|想)?(?:从|换|改|用)")
RECOMMEND = rx(r"\b(?:i(?:'d)? (?:highly )?recommend|i suggest|would recommend|my advice is)\b|我推荐|我建议|亲测推荐")
REQUEST = rx(r"\b(?:need(?:ing)?|want(?:ing)?|to buy|lacked|i(?:'m| am)? (?:need|want|seek|wish|look)\w*|looking (?:for|to)|any (?:good|recommendations?)|"
             r"concerned (?:about|that)|worried|worry|afraid|recommendations?|recommend me|please suggest|help me|"
             r"(?:is|are) .{0,60}(?:good|worth)|(?:what|which|where|should|can|could) (?:i|we|you))\b|"
             r"求推荐|推荐一下|想要|有没有|怎么选|担心|希望|请问|需要|打算|计划|能不能|[?？]")
POS = rx(r"\b(?:lov(?:e|ed|ing)|great|excellent|good|amazing|comfortable|comfy|perfect\w*|awesome|fantastic|"
         r"stable|solid|reliable|impressive|superb|durable|brilliant|quiet|worth it|works well|fits? (?:me )?well|"
         r"really like|highly recommend|super okay|never slip\w*)\b|"
         r"(?:很|更|真|非常|比较|挺|特别|超)?(?:舒适|舒服|喜欢|满意|好用|给力|合脚|出色|稳定性好|不错|耐穿)|没有磨脚|不磨脚|不打滑")
NEG = rx(r"\b(?:hate\w*|terrible|bad|worse|worst|awful|horrible|uncomfortable|unstable|poor|disappoint\w*|"
         r"too (?:narrow|wide|tight|stiff|loose|small|big|short|long(?! (?:agonizing|waiting|thinking|deciding))|heavy|firm|soft|hard|noisy|expensive|slow)|"
         r"not (?:very |that )?(?:comfortable|good|great|reliable|stable|durable|worth it)|(?:a little |unreasonably |very )narrow|"
         r"fell apart|pinch(?:es|ed)?|cramped|slippery|broke|ripped|snapped|failed|cracked|flimsy|unreliable|"
         r"(?:gave|gives?|giving) me blisters|hurts? (?:my )?(?:feet|toes|heel|ears?)|wore out|wears? out|"
         r"stopped working|keeps? disconnecting|battery (?:dies|drains) (?:quickly|fast))\b|"
         r"不(?:太|够)?(?:好用|舒服|舒适|满意|喜欢|合脚|耐用|稳定)|偏窄|太(?:窄|挤|小|大|硬|软|重|贵|滑|吵|差)|磨脚|开胶|打滑|断裂|坏了|掉电快|漏音严重|很差|失望")
CLAUSES = rx(r"[,，;；]|\b(?:but|whereas|while|however|although|yet|except|and (?=(?:the|my|its|their|i|it)\b))\b|但(?:是)?|而且|可是|不过|然而")
SHIPPING = rx(r"\b(?:delivery|ordered via|shipping|package|retailer|store|website|customer (?:service|support)|courier|"
              r"seller|warehouse|checkout|warranty|refund|arrived)\b|物流|运费|快递|配送|店铺|客服|卖家|退货")
NOT_SHOE = rx(r"\b(?:bags?|backpacks?|bottles?|watch|shirts?|socks?|jeans|pants|shorts|shoes? rack|chatgpt|perplexity|gels?|headphones?)\b|书包|背包|裤子|手表|袜子|耳机")
MOVEMENT = rx(r"\b(?:switched|moved|migrated|upgraded|replaced)\b|换(?:成|了|到)|改用")
CONTRAST = rx(r"\b(?:vs\.?|versus|better than|worse than|compared (?:to|with)|or should i (?:get|buy))\b|对比|相比|还是选|不如")
CHANGE_ZH = rx(r"改用|换(?:成|到|为|了)|转(?:向|到|用)")
PRODUCT_VERB = rx(r"\b(?:are|is|was|were|have|has|feel\w*|works?|seems?|i|my|the|its|they|it|this|these|which)\b|这|我|穿|用")
PERSON = rx(r"\b(?:my|i|we|i've|i'm|i'd|i'll|our)\b|我|穿了|用过")
REFERENCE = rx(r"^(?:its|it|they|their|these|those|this|that|which|so|had them|(?:the|my) (?:toe|heel|fit|grip|lugs?|sole|midsole|upper|battery|sound|cushion|arch|size))\b|^(?:这双|它|这款|鞋头|鞋底|缓震|支撑|脚感)")
NEW_SUBJECT = rx(r"\b(?:another|other|different|alternative|replacement|newer models?|gait analysis|they said|my budget|some shoes|someone else|i hear)\b|换一双|别的|另外|听说|求推荐")
SWITCH = rx(r"^(?:it['’]s|it is|that['’]s|that is|this|these|those|their|its|the)\s+(?:a |my |the )?"
            r"(?:new|old|previous|next|second|third|latest|prior|friend['’]s)\s+(?:pair|ones?|models?|shoes?|version|generation|brand|product)\b|^(?:这是|这双|这款)(?:新款|旧款|新一代|上一代)")
INTENT_SWITCH = rx(r"\band\s+(?=(?:want|need|plan|consider|am looking|looking|hope|intend|would like|might|will|"
                   r"am considering)\b)|(?:又|还|也)(?=想买|打算|准备买|考虑买)")
CONDITION = rx(r"\b(?:(?:wet|dry|muddy|rocky|flat|icy|rough) (?:roads?|trails?|pavement|surfaces?|terrain)|"
               r"(?:long|daily|tempo|easy|training|trail|road) (?:runs?|running)|(?:wide|narrow|flat) feet|"
               r"\d+(?:\.\d+)?\s?(?:km|miles?|mi|k(?= (?:race|run)\b)|hours?|kg)|pavement|marathon|treadmill|midfoot|forefoot|"
               r"commuting|office|flights?|gaming|camping|hardwood|carpet)\b|雨天|湿滑路面|长跑|慢跑|越野|宽脚|扁平足|通勤|办公|露营")


def model_relation(sentence, before, between):
    """Require a directed transition before attributing a switch."""
    negative = NEGATED.search(sentence)
    planned = PLANNED.search(sentence)
    if ((re.search(r"\b(?:switch\w*|mov\w*|migrat\w*|upgrad\w*) from (?:my |the )?$", before, re.I)
         and re.fullmatch(r"\s+to (?:my |the )?", between, re.I))
        or (re.search(r"\breplac(?:e[ds]?|ing) (?:my |the )?$", before, re.I)
            and re.fullmatch(r"\s+with (?:my |the )?", between, re.I))
        or (re.search(r"从\s*$", before) and CHANGE_ZH.fullmatch(between.strip()))):
        return "switch", ("negated" if negative else "planned" if planned else
                          "reported" if MOVEMENT.search(sentence) and re.search(r"\b(?:i|we)(?:'ve)?\s+(?:just |recently |have )?(?:switched|moved|migrated|upgraded|replaced)\b|我(?:已经|刚)?从", before, re.I)
                          else "unconfirmed")
    if (re.search(r"\bor\b|还是", between, re.I) or
            re.search(r"\bbetween\b", before, re.I) and re.search(r"\band\b", between, re.I)):
        return "choice", "negated" if negative else "considered"
    if CONTRAST.search(between):
        return "compare", "negated" if negative else "question" if re.search(r"[?？]", sentence) else "reported"
    return "co_mention", "unconfirmed"


def model_relationships(text, hits, *, detailed=False):
    """Keep model comparisons out of the brand network, including same-brand pairs."""
    result = []
    models = [hit for hit in hits if hit["model"]]
    # "vs." is an abbreviation, not a sentence boundary. Keep offsets unchanged.
    segmented = re.sub(r"\bvs\.\s*", lambda m: "vs" + " " * (len(m.group()) - 2), text, flags=re.I)
    for start, end, _ in semantics.sentences(segmented):
        sentence = text[start:end]
        local = [hit for hit in models if start <= hit["start"] < end]
        if len(local) != 2:
            continue
        left, right = local
        if left["model"] == right["model"] and left["canonical"] == right["canonical"]:
            continue
        between = text[left["end"]:right["start"]]
        if not detailed and not (CONTRAST.search(between) or re.search(r"\bor\b|还是", between, re.I)
                or re.search(r"\bbetween\b", sentence, re.I) and re.search(r"\band\b", between, re.I)):
            continue
        def without_brand(prefix, hit):
            brand = next((h for h in hits if not h["model"] and h["canonical"] == hit["canonical"]
                          and h["end"] <= hit["start"] and not text[h["end"]:hit["start"]].strip()), None)
            return prefix[:brand["start"] - hit["start"]] if brand else prefix

        relation, state = (model_relation(sentence, without_brand(text[start:left["start"]], left),
                                          without_brand(between, right)) if detailed else
                           ("compare", "negated" if NEGATED.search(sentence) else "reported"))
        a, b = local if relation == "switch" else sorted(local, key=lambda item: (item["canonical"], item["model"]))
        result.append(dict(brand_a=a["canonical"], model_a=a["model"], brand_b=b["canonical"], model_b=b["model"],
                           relation_type=relation, state=state,
                           source=a, target=b, raw=sentence, start=start, end=end, coordinate_space="focus"))
    return result


def relationships(text, hits, parsed):
    """Use the dependency-aware pair extractor, adding adjacent CJK and abbreviated pairs."""
    records = semantics.relations(text, hits, parsed)
    for start, end, sentence in semantics.sentences(text):
        local = [hit for hit in hits if start <= hit["start"] < end]
        for left, right in zip(local, local[1:]):
            if left["canonical"] == right["canonical"]:
                continue
            between = text[left["end"]:right["start"]]
            switch = CHANGE_ZH.search(between)
            if not (switch or CONTRAST.search(between) or re.search(r"\b(?:choose )?between\b", sentence, re.I)
                    and re.search(r"\band\b", between, re.I)):
                continue
            records.append({"source": left, "target": right, "sentence": sentence, "start": start, "end": end,
                            "coordinate_space": "focus", "method": "adjacent_target_pair",
                            "state": "reported", "type": "替换/切换" if switch else "比较"})
    unique = {}
    for record in records:
        kind = {"替换/切换": "switch", "比较": "compare", "替代方案": "alternative"}.get(record["type"])
        if not kind:
            continue
        sentence = record["sentence"]
        a, b = record["source"]["canonical"], record["target"]["canonical"]
        if a == b:
            continue
        if kind == "compare":
            a, b = sorted((a, b))
        status = record["state"]
        if NEGATED.search(sentence) or status == "negated":
            status = "negated"
        elif kind == "switch":
            if PLANNED.search(sentence) or status == "planned":
                status = "planned"
            elif not MOVEMENT.search(sentence) or not PERSON.search(sentence):
                status = "unspecified"
        else:
            # Questions can compare alternatives without claiming a purchase or switch.
            status = "reported"
        key = (record["start"], a, b, kind)
        unique.setdefault(key, {**record, "brand_a": a, "brand_b": b, "relation_type": kind, "state": status,
                                "direction": "undirected" if kind == "compare" else "directed"})
    return list(unique.values())[:24]

def attribute_hits(clause, domain):
    from .commercial import _extract_attributes_in_text
    found = []
    for key, pattern in ATTRS.get(domain, ()):
        m = pattern.search(clause)
        if m:
            found.append((key, m.start(), m.end()))
    common = _extract_attributes_in_text(clause, domain)
    for attr, a, b in common:
        if attr == "售后与保修" and clause[a:b].lower() == "replacement" and not re.search(
                r"(?i)\b(?:warranty|refund|return|support|defect\w*|rma|sent me)\b", clause):
            continue
        if domain == "footwear" and attr not in ("价格与性价比", "做工与质量", "售后与保修"):
            continue
        if attr == "软件与App" and clause[a:b].lower() == "via":
            continue
        if attr == "速度与延迟" and SHIPPING.search(clause):
            continue
        if attr == "佩戴与舒适度" and (domain in ("coffee", "power", "home") or
                re.search(r"(?i)\b(?:bag|backpack|in my pocket|into|in the case)\b", clause)):
            continue
        found.append((attr, a, b))
    return sorted(found, key=lambda item: item[1])


def polarity(clause, request):
    neg, pos = NEG.search(clause), POS.search(clause)
    if neg and pos and neg.start() <= pos.start() < neg.end():
        pos = None
    if neg and pos and pos.start() <= neg.start() < pos.end():
        neg = None
    if request and not ((neg or pos) and PERSON.search(clause) and not PLANNED.search(clause)
                        and not REQUEST.search(clause)):
        return "neutral"
    if pos and not neg and re.search(r"\b(?:not|never|isn't|aren't|wasn't)\s+(?:very\s+)?$|不(?:太|够)?$", clause[:pos.start()], re.I):
        return "negative"
    if neg and not pos and re.search(r"\b(?:no|not|never|isn't|aren't|wasn't)\s+(?:too\s+)?$|不|没(?:有)?$", clause[:neg.start()], re.I):
        return "neutral"
    return "mixed" if neg and pos else "positive" if pos else "negative" if neg else "neutral"


def summarize(labels):
    directions = set(labels) - {"neutral"}
    if not directions:
        return "neutral"
    return next(iter(directions)) if len(directions) == 1 else "mixed"


def segments(text, hits=(), *, legacy=False):
    starts = {item["start"] for item in hits}
    # A conjunction before a new named target starts a separate predicate.
    # Lists without a verdict must stay together ("I tried A and B").

    for start, end, sentence in semantics.sentences(text):
        left = 0
        boundaries = list(CLAUSES.finditer(sentence))
        if starts:
            if not legacy:
                boundaries.extend(INTENT_SWITCH.finditer(sentence))
            boundaries.extend(m for m in re.finditer(r"\band\s+", sentence, re.I) if start + m.end() in starts
                              and (POS.search(sentence[:m.start()]) or NEG.search(sentence[:m.start()])))
        for boundary in sorted(boundaries, key=lambda m: m.start()):
            if boundary.start() < left:
                continue
            yield start + left, start + boundary.start(), start, end, sentence
            left = boundary.end()
        yield start + left, end, start, end, sentence


def observations(text, parsed, domain, seeds, anchor, coordinates=(), original="", *, legacy=False, detailed=False):
    hits = entities(text, domain, seeds, generations=not legacy)
    relations = relationships(text, hits, parsed)
    opinions, attributes = [], []
    previous = None
    previous_requested = False
    # Admission may splice distant sentences together. Whitespace-only joins
    # preserve adjacency, omitted source material ends an antecedent chain.
    breaks = {b["focus"][0] for a, b in zip(coordinates, coordinates[1:])
              if original[a["normalized"][1]:b["normalized"][0]].strip()}
    offset = 0
    for a, b, start, end, sentence in segments(text, hits, legacy=legacy):
        if b <= a or not text[a:b].strip():
            continue
        left, right = a + len(text[a:b]) - len(text[a:b].lstrip()), b - (len(text[a:b]) - len(text[a:b].rstrip()))
        clause = text[left:right]
        if left in breaks:
            previous = None
        while offset < len(hits) and hits[offset]["start"] < left:
            offset += 1
        local = []
        while offset < len(hits) and hits[offset]["start"] < right:
            local.append(hits[offset])
            offset += 1
        names = {hit["canonical"] for hit in local}
        requested = bool(REQUEST.search(clause) or PLANNED.search(clause))
        if legacy and requested and USED.search(clause) and re.search(r"(?i)\b(?:was|were|felt|used to|wore|loved)\b", clause):
            requested = False
        experience = USED.search(clause) or re.search(
            r"(?i)\bi (?:(?:initially|still|already|previously) )?(?:started (?:walking|running) in|tried on|have been wearing)\b", clause)
        # A predicate must precede its object in the same clause. Test the
        # nearest endpoint only once for a joint brand + model mention.
        gap = clause[experience.end():local[0]["start"] - left] if experience and local else ""
        direct = bool(experience and local and not requested and experience.end() + left <= local[0]["start"]
                         and not re.search(r"(?i)\b(?:instead of|unlike|similar to|like|before|after|without|rather than)\b", gap)
                         and (not re.search(r"(?i)\b(?:have|got|have a pair)$", experience.group())
                              or re.fullmatch(r"(?i)\s*(?:(?:an?|the|my|some|new|old|pair|of|few|pairs|two|three|these|those)\s+)*", gap)))
        firsthand = bool(experience and (legacy or direct) and not NEGATED.search(clause[:experience.end()])
                         and not PLANNED.search(clause[:experience.end()]) and not re.search(
                             r"(?i)\b(?:in (?:my )?mind|shortlist|gait analysis|analysis at|asked|considering|options|store|shop)\b", clause))
        if re.search(r"(?i)\b(?:in (?:my )?mind|shortlist|thinking of|options|choices)\b", clause):
            requested = True
        models = {x["model"] for x in local if x["model"]}
        for hit in local:
            hit["role"] = ("recommended" if RECOMMEND.search(clause) and not requested and not NEGATED.search(clause)
                           else "used" if firsthand and len(names) == 1 and len(models) <= 1 and (not legacy or experience.end() <= hit["start"])
                           else "considered" if requested else "mentioned")
            cue = (experience if hit["role"] == "used" else RECOMMEND.search(clause) if hit["role"] == "recommended"
                   else REQUEST.search(clause) or PLANNED.search(clause) if hit["role"] == "considered" else None)
            if cue:
                hit["usage_span"] = {"raw": cue.group(), "start": left + cue.start(), "end": left + cue.end(),
                                     "coordinate_space": "focus"}
        if SHIPPING.search(clause) or (domain == "footwear" and (NOT_SHOE.search(clause) and not (local or SHOE.search(clause))
                                                              or re.search(r"(?i)\bgait analysis\b", clause))):
            previous = None
            continue
        if domain != "ai" and DOMAINS["ai"].search(clause) and not (local or anchor.search(clause)):
            previous = None
            continue
        attrs = attribute_hits(clause, domain)
        owner = None
        if len(names) == 1 and len(models) <= 1:
            owner = next((x for x in local if x["model"]), local[0])
        elif (not names and previous and not NEW_SUBJECT.search(clause) and (legacy or not SWITCH.search(clause)) and (
                (not requested and REFERENCE.search(clause) and not previous_requested)
                or re.search(r"(?i)^had them on (?:my )?feet", clause)
                or (requested and previous["start"] >= start and re.match(r"(?i)^the (?:fit|grip|heel|sole|toe box)\b", clause))
                or (previous_requested and re.search(r"(?i)\b(?:that|it)\b.{0,35}\b(?:my budget|price limit)\b", clause)))):
            owner = previous
        # Resolve at most one dependent clause. Never chain pronouns across a list or a new question.
        previous = owner if local and not CONTRAST.search(clause) else None
        previous_requested = requested
        brand, model = (owner["canonical"], owner["model"]) if owner else (None, None)
        anchored = names or anchor.search(clause) or (domain == "footwear" and SHOE.search(clause)) or attrs or brand
        if not anchored:
            continue
        direction = polarity(clause, requested)
        if direction == "positive" and (re.search(r"(?i)\bgood (?:advice|brands?|deal|price|quality brands?)\b", clause)
                                        or (not PRODUCT_VERB.search(clause) and not (names or attrs))):
            direction = "neutral"
        if len(names) > 1 or len(models) > 1 or CONTRAST.search(clause) or not (attrs or PRODUCT_VERB.search(clause) or len(clause) > 5):
            direction = "neutral"
        conditions = [{"raw": m.group(), "start": left + m.start(), "end": left + m.end(), "coordinate_space": "focus"}
                      for m in CONDITION.finditer(clause)]
        usage = owner["role"] if owner else "mentioned"
        usage_span = owner.get("usage_span") if owner else None
        trial = re.search(r"(?i)^had them on (?:my )?feet", clause)
        if owner and requested and not legacy:
            usage = "considered"
            cue = REQUEST.search(clause) or PLANNED.search(clause)
            usage_span = ({"raw": cue.group(), "start": left + cue.start(), "end": left + cue.end(),
                           "coordinate_space": "focus"} if cue else None)
        elif owner and trial:
            usage = "used"
            usage_span = {"raw": trial.group(), "start": left, "end": left + trial.end(), "coordinate_space": "focus"}
        base = {"start": left, "end": right, "sentence": clause, "raw": clause, "brand": brand, "model": model,
                "owner_start": owner["start"] if owner else None, "owner_end": owner["end"] if owner else None,
                "usage_state": usage, "usage_span": usage_span, "conditions": conditions,
                "coordinate_space": "focus", "polarity": direction, "method": "target_clause_v5"}
        if direction != "neutral":
            opinions.append(base)
        for attr, l, r in attrs:
            attributes.append({**base, "attribute": attr, "attribute_start": left + l,
                               "attribute_end": left + r, "state": "requested" if requested else "observed"})
    return {"mentions": hits, "attributes": attributes, "relations": relations, "opinions": opinions,
            "model_relations": model_relationships(text, hits, detailed=detailed)}

def bind_study(study, signals, parsed):
    from .money_facts import extract
    seeds = {s.strip().lower() for s in study.config.seeds}
    domain = domain_for(tuple(sorted(seeds)))
    anchor = relevance.pattern(seeds)
    for i, result in signals.items():
        text = study.rows[i]["focus"]
        row = study.rows[i]
        detailed = getattr(study, "commerce_version", 1) == 2
        facts = observations(text, parsed.get(i, {}), domain, seeds, anchor,
                             row.get("focus_coordinates") or (), row.get("norm", ""),
                             legacy=getattr(study, "legacy_targets", False), detailed=detailed)
        result["targets"] = facts
        result["prices"] = extract(text, detailed=detailed, mentions=facts["mentions"], group=row["group"], day=row["day"], original=row.get("norm"),
                                   category=study.config.seeds[0] if len(study.config.seeds) == 1 else None)
        if not any(stage["stage"] == "budget" for stage in result["purchase"]):
            result["purchase"].extend({**hit, "stage": "budget"} for hit in result["prices"] if hit["kind"] == "预算")
        if domain == "general":
            continue
        # Retain whole-discussion predictions for diagnostics only. A request,
        # a worry and a contradictory experience cannot enter the binary base.
        result["discussion_sentiment"] = result["sent"]
        opinions = facts["opinions"]
        kind = summarize(x["polarity"] for x in opinions)
        result["opinion"] = opinions
        result["sent"] = {"method": "target_clause_v5", "label": {
            "positive": "正面", "negative": "负面", "mixed": "含混", "neutral": "非观点",
        }[kind]}
    study.target_domain = domain


def target_claim(signals, predicate):
    matches = signals["targets"]
    if "model_a" in predicate:
        relevant = [rel for rel in matches["model_relations"]
                    if all(rel[k] == predicate[k] for k in ("brand_a", "brand_b", "model_a", "model_b"))
                    and rel["relation_type"] == predicate["relation"] and rel["state"] == predicate["relation_state"]]
    elif "brand_a" in predicate:
        relevant = [rel for rel in matches["relations"] if all(rel[k] == predicate[k] for k in ("brand_a", "brand_b"))
                    and rel["relation_type"] == predicate["relation"] and rel["state"] == predicate.get("relation_state", "reported")]
    elif "attribute" in predicate:
        relevant = [attr for attr in matches["attributes"] if attr["attribute"] == predicate["attribute"]
                    and ("brand" not in predicate or attr["brand"] == predicate["brand"])
                    and ("model" not in predicate or attr["model"] == predicate["model"])
                    and ("polarity" not in predicate or attr["polarity"] == predicate["polarity"])
                    and (predicate.get("role") != "pr07_attr_neg" or attr["polarity"] == "negative")]
    elif predicate.get("role") == "brand_nsi":
        relevant = [hit for hit in matches["opinions"] if hit["brand"] == predicate["brand"]]
    else:
        relevant = [hit for hit in matches["mentions"] if hit["canonical"] == predicate["brand"]
                    and ("model" not in predicate or hit["model"] == predicate["model"])
                    and ("mention_role" not in predicate or hit["role"] == predicate["mention_role"])]
    return {"matches": relevant, "method": "target_clause_v5"}


def brand_breakdown(study, signals, name, ids):
    roles, models = {}, {}
    examples = []
    for i in ids:
        first = True
        for hit in signals[i]["targets"]["mentions"]:
            if hit["canonical"] != name:
                continue
            roles.setdefault(hit["role"], set()).add(i)
            if hit["model"]:
                models.setdefault(hit["model"], set()).add(i)
            if first and len(examples) < 2:
                row = study.rows[i]
                a, b = hit["start"], hit["end"]
                examples.append({"document_id": row["document_id"], "group": row["group"], "day": row["day"],
                                 "start": a, "end": b, "raw": hit["raw"], "coordinate_space": "focus",
                                 "excerpt": row["focus"][max(0, a - 80):b + 96]})
                first = False
    return {"examples": examples,
            "roles": {key: {"documents": len(docs), "evidence_ref": study.evidence(docs, brand=name, mention_role=key)}
                      for key, docs in sorted(roles.items())},
            "models": [{"model": model, "documents": len(docs),
                        "evidence_ref": study.evidence(docs, brand=name, model=model)}
                       for model, docs in sorted(models.items(), key=lambda item: (-len(item[1]), item[0]))[:12]]}


def unconfirmed_pairs(study, signals, ids):
    groups = {}
    for i in ids:
        for rel in signals[i]["targets"]["relations"]:
            if rel["state"] != "reported":
                key = (rel["brand_a"], rel["brand_b"], rel["relation_type"], rel["state"])
                groups.setdefault(key, set()).add(i)
    return [{"brand_a": a, "brand_b": b, "relation_type": kind, "state": state, "documents": len(docs),
             "evidence_ref": study.evidence(docs, brand_a=a, brand_b=b, relation=kind, relation_state=state)}
            for (a, b, kind, state), docs in sorted(groups.items(), key=lambda item: (-len(item[1]), item[0]))[:20]]


def thread_counts(study, members):
    threads = [study.rows[i]["thread_id"] for i in set(members)]
    return dict(known_threads=len({key for key in threads if key}),
                missing_thread_documents=sum(not key for key in threads))


def model_pairs(study, signals, ids):
    groups = {}
    for i in ids:
        for rel in signals[i]["targets"]["model_relations"]:
            key = tuple(rel[k] for k in ("brand_a", "model_a", "brand_b", "model_b", "state", "relation_type"))
            groups.setdefault(key, set()).add(i)
    rows = []
    detailed = getattr(study, "commerce_version", 1) == 2
    ordered = sorted(groups.items(), key=lambda x: (x[0][-1] == "co_mention", -len(x[1]), x[0]))
    for (a, ma, b, mb, state, kind), members in (ordered if detailed else ordered[:20]):
        pair = dict(brand_a=a, model_a=ma, brand_b=b, model_b=mb)
        extra = thread_counts(study, members) if detailed else {}
        rows.append(dict(**pair, **extra, relation_type=kind, state=state, documents=len(members),
                         evidence_ref=study.evidence(members, **pair, relation=kind, relation_state=state)))
    return rows


def feedback_groups(study, signals, ids):
    """Same document may provide separate opinions on different models and attributes."""
    groups, examples = {}, {}
    legacy = getattr(study, "legacy_targets", False)
    used, conditions = {}, {}
    for i in ids:
        for item in signals[i]["targets"]["attributes"]:
            if not item["brand"] or item["polarity"] == "neutral":
                continue
            key = (item["brand"], item["model"] or "", item["attribute"], item["polarity"])
            if not legacy:
                if item.get("usage_state") == "used" and item.get("state") == "observed":
                    used.setdefault(key, set()).add(i)
                # One conditional claim must not stand in for the whole group.
                values = tuple(sorted({c["raw"].casefold() for c in item.get("conditions", ())}))
                if conditions.setdefault(key, values) != values:
                    conditions[key] = None
            if "start" in item and len(groups.get(key, ())) < 2 and i not in groups.get(key, ()):
                examples.setdefault(key, []).append({**item, "document_id": study.rows[i]["document_id"]})
            groups.setdefault(key, set()).add(i)
    rows = []
    for key, members in groups.items():
        brand, model, attr, direction = key
        threads = {study.rows[i]["thread_id"] or study.rows[i]["document_id"] for i in members
                   if legacy or study.rows[i]["thread_id"]}
        labels = dict(brand=brand, model=model or None, attribute=attr, polarity=direction)
        extra = {}
        if not legacy:
            values = conditions[key]
            mixed = values is None or len(values) > 3
            extra["experience"] = {"usedDocuments": len(used.get(key, ())),
                                   "mixedConditions": mixed, "conditions": [] if mixed else list(values)}
        if getattr(study, "commerce_version", 1) == 2:
            extra.update(thread_counts(study, members))
        rows.append({**labels, **extra, "documents": len(members), "threads": len(threads),
                     "examples": examples.get((brand, model, attr, direction), []),
                     "evidence_ref": study.evidence(members, role="model_feedback", **labels)})
    shown = sorted(rows, key=lambda row: (-row["threads"], -row["documents"], row["brand"], row["model"] or "",
                                          row["attribute"], row["polarity"]))
    if getattr(study, "commerce_version", 1) != 2:
        shown = shown[:40]
    # Only count the model rows actually returned. One review may discuss several
    # models, or praise and criticise the same model in separate clauses.
    by_attribute = {}
    for row in shown:
        if row["model"]:
            key = (row["brand"], row["model"], row["attribute"], row["polarity"])
            products = by_attribute.setdefault(row["attribute"], {})
            for i in groups[key]:
                products.setdefault(i, set()).add((row["brand"], row["model"]))
    coverage = []
    for attr, members in by_attribute.items():
        threads = {study.rows[i]["thread_id"] for i in members if study.rows[i]["thread_id"]}
        coverage.append({"attribute": attr, "documents": len(members), "known_threads": len(threads),
                         "shared_documents": sum(len(products) > 1 for products in members.values()),
                         "missing_thread_documents": sum(not study.rows[i]["thread_id"] for i in members)})
    return {"feedback": shown, "feedback_coverage": coverage, "feedback_truncated": len(rows) > len(shown)}
