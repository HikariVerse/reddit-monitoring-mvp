"""V5 admission. Keep the reason a document was set aside independently of its sentiment."""
import re

from research import semantics, relevance


def rx(pattern):
    return re.compile(pattern, re.I)


RUN_SHOE = rx(r"\b(?:(?:trail |road )?runnings? (?:shoes?|trainers?)|(?:road|marathon|race day|trail) shoes?)\b|跑鞋|跑步鞋")
SHOE = rx(r"\b(?:shoes?|sneakers?|footwear|trainers?|supershoes?|running\s+shoes?|runnings shoes?)\b|鞋")
RUN = rx(r"\b(?:running|runs?|runners?|jogging|mileage|marathon|trail|road running|plated|track|race day|sprinting|[1-9]\d?k race)\b|跑步|慢跑|路跑|越野|马拉松")
# Require a distinctive model or a sport and a product. A brand by itself is not a product.
MODEL = rx(r"\b(?:novablasts?|gel[- ]?(?:kayano|nimbus|cumulus|pulse)|speedgoats?|magmax|vomero|glycerin|"
           r"adizero|evo sl|endorphin pro|deviate nitro|ultra glide|clifton|bondi|sc elite|glidepacer|ultraventure|"
           r"nike (?:pegasus|alphafly|vaporfly)|brooks (?:ghost|ariel|beast)|nb ?1080)\b")
FOOT = rx(r"\b(?:narrow\w*|wide[rs]?|width|cushion\w*|durab\w*|heel(?:s| drop)?|insoles?|outsoles?|"
          r"arches|arch support|midsole|toe ?box|overpronat\w*|pronation|lacing|blisters?|stability|"
          r"sizing|traction|grip|midfoot|forefoot|underfoot|lugs?|heel-to-toe drop)\b|鞋楦|鞋底|脚感|磨脚|鞋头|缓震|足弓|前掌|后跟|抓地|防滑|尺码|掉跟|开胶")
BRAND = rx(r"\b(?:asics|hokas?|nikes?|adidas|puma|saucony|altra|salomon|new balance|brooks|skechers|mizuno|merrell|norda|anta|mount to coast|topo athletic)\b|亚瑟士|耐克|阿迪达斯|彪马|斯凯奇")
DECISION = rx(r"\b(?:recommend\w*|reco|suggest\w*|buy\w*|bought|budget|costs?|paid|priced?|under|afford\w*|cheap\w*|"
              r"choos\w*|decid\w*|upgrad\w*|prefer\w*|advice|alternatives?|replac\w*|compar\w*|worth|switch\w*|options?|vs|"
              r"looking (?:at|for|to)|thinking of|how (?:do|are|is)|what (?:are|should|do)|which|should i|need|help|new pair)\b|推荐|求购|购买|买|选|对比|比较|预算|到手|价格|值得")
EXPERIENCE = rx(r"\b(?:wore|wear\w*|own(?:ed)?|tried|using|returned|fit[s]?|felt|feel[s]?|comfortable|comfort|uncomfortable|"
                r"faulty|quality|work[s]?|broke|broken|stopped working|worn out|rip(?:s|ped)|fell apart|heavy|stiff|tight|loose|"
                r"love\w*|hate\w*|blown away|terrible|excellent|great|poor|bad|good|better|worse|best|worst|reliable|lasted)\b|体验|用过|穿|挤|痛|太重|舒服|好用|难用|质量|坏了|耐用|出问题")
MONEY = rx(r"[$£€¥₹]\s*\d|\b(?:usd|inr|eur|gbp|aud|cad)\s*\d|\d\s*[k千万元]|\d\s*(?:rupees?|dollars?)\b")
PROMOTION = rx(r"\b(?:flash sale|deals (?:for|on|of)|deal alert|promo code|affiliate|coupon|shop now|clearance|"
               r"declutter\w*|brand new.{0,32}for sale|free shipping|limited offer)\b|\[(?:fs|wts|sale|deal)\]|优惠券|限时促销|转卖|闲置出售")
CHANNEL = rx(r"\b(?:undelivered|parcel|shipping delay|(?:mis|not |never )deliver\w*|delivery|missing package|courier|"
             r"(?:best|reliable|trusted) sellers?|(?:where|anywhere) to donate|order (?:missing|cancelled|lost)|lost in transit|"
             r"didn'?t arrive|hasn'?t arrived|tracking number)\b|配送|快递|物流|丢件|未收到|未发货")
PRODUCT = rx(r"\b(?:hear|sound|audio|earbuds?|headphones?|batter(?:y|ies)|charg\w*|microphone|power station|grind\w*|burrs?|"
             r"coffee|software|keyboard|subscription|screen|lag|headset|vacuum|mattress|watch|tent|backpack|camera|laptop|jacket|mouse|monitor)\b|电池|充电|耳机|磨豆|咖啡|电源|软件|键盘|音质|续航|摄像|电脑|帐篷|背包|手表")
CHANNEL_INTENT = rx(r"\b(?:delivery|shipping|logistics|fulfil+l?ment|seller|courier|returns?|retailer|channel)\b|物流|配送|渠道|卖家|履约|售后|退货")
PROMO_INTENT = rx(r"\b(?:promotions?|discounts?|deal[s]?|coupon|offers?|resale)\b|促销|折扣|优惠券|转售")
OTHER_USE = rx(r"\b(?:soccer|football|basketball|volleyball|pickle(?:ball)?|tennis|squash|hikes?|hiking|climbs?|climbing|"
               r"festival|office|casual|dress (?:code|pants)|everyday (?:comfortable )?(?:wear|shoes?)|commuting|for work|"
               r"lock laces|shoe laces|rain boots|walking shoes?)\b|足球|篮球|网球|通勤|上班|休闲穿|登山|徒步|鞋带")
COMPETING_TARGET = rx(r"\b(?:backpack|pack(?:ing)? list|travel bag|gear list|outfit|suitcase|wardrobe|cargo space|luggage|"
                      r"inventory|carry.on|loadout|checklist|toiletries|dress code|dress pants|bag (?:hunt|size|capacity|comparison)|equipment list)\b|背包|行李|装箱|穿搭|物品清单|收纳")
INCIDENTAL = rx(r"\b(?:wearing (?:his|her|their)|(?:his|her) .{0,30}still (?:had|wearing)|had (?:his|her).{0,30}on|"
                r"photo of|screenshot of|accountability buddy|(?:select|track)ing .{0,20}(?:watch|post run)|movement speed|"
                r"pack(?:ed|ing)? (?:a |my )?(?:pair of )?running shoes|fits? .{0,36}(?:pairs? of|running) shoes)\b|装得下|随身物品|照片里的")
SPORT_SHOE = rx(r"\b(?:trail running|road running|running in|for (?:my |a )?(?:runs?|running|training|[1-9]\d?k)|"
                r"running (?:in|with|during)|marathon|easy run|race day|daily trainer|race shoes?|(?:run|jog)(?:ning)? \d+)\b|越野跑|路跑|跑步穿")
RUN_GROUP = rx(r"running|runners|marathon|couchto[1-9]k|sprinting|runningshoe|跑步|跑鞋")
UNRELATED = rx(r"\b(?:bag|backpack|pants|luggage|watch|clothes|shorts|leggings|t-shirt|bottle|parcel|shipping|delivery|"
               r"chatgpt|perplexity|fitness tracker|socks?|headphones?)\b|包里|背包|袜子|衣服|手表|耳机|物流|配送")


def focus_segments(chunks):
    parts, positions, offset = [], [], 0
    for start, end, sentence in chunks:
        parts.append(sentence)
        positions.append({"focus": [offset, offset + len(sentence)], "normalized": [start, end]})
        offset += len(sentence) + 1
    return {"focus": "\n".join(parts), "focus_coordinates": positions}


def as_context(result, role):
    return {**result, "method": "context:" + role, "scope_role": role, "focus": "", "focus_coordinates": []}


EVENT_ONLY = rx(r"\b(?:weekly|monthly|daily) .{0,60}(?:questions?|thread|roundup)|\b(?:survey|questionnaire|megathread|ask right here)\b|每周答疑|调查问卷")
ADJACENT = rx(r"\b(?:recovery footwear|lifting|hiit|crossfit|shoe ?laces?|lock laces|gym (?:only|training)|gear check|commute|in transit|insoles? for)\b|鞋带|健身房专用|寄存")
SHOE_INTENT = rx(r"\b(?:new|which|what|better|good|best|cheap\w*|right|proper|my first|recommend\w*|switch(?:ing)? to)"
                 r"(?: [a-z]+){0,4} (?:running )?(?:shoes?|trainers?)\b|(?:running )?shoes? (?:feel|are too|for|under|recommend\w*|hurt|last|fall|cause|have been)|跑鞋.*(?:穿|推荐|买|偏|太|舒|选|磨|脚|鞋底|开胶)")
RUNNING_PURPOSE = rx(r"\b(?:for (?:\d+k |a |my )?(?:runs?|running|jogging|training|marathon)|running (?:shoes?|trainers?)|"
                     r"(?:running|runs?) (?:a |the )?(?:race|marathon)|trail running|road running|running in)\b|跑步穿|跑鞋|马拉松")


def classify_shoe(doc, text, direct, anchor, expanded, purpose):
    title = doc.title or next(semantics.sentences(text[:140]), (0, 0, ""))[2]
    titled = bool(anchor.search(title) or MODEL.search(title))
    runner = bool(RUN_GROUP.search(doc.group))
    shoe = bool(SHOE.search(text) or MODEL.search(text))
    sport_context = runner or RUN.search(title) or SPORT_SHOE.search(text) or RUNNING_PURPOSE.search(text)
    equivalent = shoe and (RUN_SHOE.search(text) or
                            (sport_context and (SHOE.search(title) or MODEL.search(title) or
                              (MODEL.search(text) and (FOOT.search(text) or DECISION.search(text))) or
                              re.search(r"(?i)\b(?:race|plated|marathon|road|trail) shoes?\b", text))))
    if not direct and not (expanded and equivalent):
        return "unknown"
    if EVENT_ONLY.search(title):
        return "unknown"
    purchasing = DECISION.search(title) or SHOE_INTENT.search(title) or re.search(r"\b(?:I|my)\b", title, re.I)
    if PROMOTION.search(title) or (PROMOTION.search(text[:440]) and not purchasing and not FOOT.search(text[:440])):
        return "core" if PROMO_INTENT.search(purpose) else "promotion"
    feedback = any((anchor.search(sentence) or MODEL.search(sentence)) and not CHANNEL.search(sentence)
                   and (EXPERIENCE.search(sentence) or FOOT.search(sentence)) for _, _, sentence in semantics.sentences(text))
    if not feedback and (CHANNEL.search(title) or (CHANNEL.search(text) and not FOOT.search(text))):
        return "core" if CHANNEL_INTENT.search(purpose) else "channel"
    if COMPETING_TARGET.search(title) or (COMPETING_TARGET.search(text) and not (titled or FOOT.search(text) or BRAND.search(title) or SHOE_INTENT.search(title))) or (
            INCIDENTAL.search(text) and not (FOOT.search(text) or MODEL.search(title))):
        return "incidental"
    if ADJACENT.search(title + "\n" + text[:280]) and not ADJACENT.search(purpose):
        return "adjacent"
    other = OTHER_USE.search(title) or OTHER_USE.search(text[:540])
    if other and not (SPORT_SHOE.search(title) or (SPORT_SHOE.search(text) and (runner or BRAND.search(title))) or
                      OTHER_USE.search(purpose)):
        return "adjacent"
    if not direct and not (MODEL.search(title) or SHOE.search(title) or SHOE_INTENT.search(text) or RUN_SHOE.search(text)):
        return "unknown"
    if not direct and not (runner or RUN_SHOE.search(text) or SPORT_SHOE.search(text) or RUN.search(title)):
        return "unknown"
    if not SHOE.search(title) and not MODEL.search(title) and not SHOE_INTENT.search(text):
        if re.search(r"(?i)shin splints?|pain|injury|hurt|knee|restart|受伤|训练计划", title + "\n" + text[:280]):
            return "adjacent"
    anchored = SHOE.search(title) or titled or (runner and (FOOT.search(title) or DECISION.search(title) or SHOE_INTENT.search(text)))
    interest = FOOT.search(text) or DECISION.search(text) or MONEY.search(text) or EXPERIENCE.search(text)
    if not interest and direct and anchored and re.search(r"\bor\b|还是", title, re.I):
        # A short A-or-B comparison can lack every generic decision keyword.
        from .target_facts import entities, model_relationships
        interest = model_relationships(title, entities(title, "footwear", ()))
    if anchored and (interest or re.search(r"(?i)\bswitched?\b|换到|换了", text)):
        return "core"
    nearby = " ".join(text[max(0, hit.start() - 104):hit.end() + 110] for hit in anchor.finditer(text))
    if direct and (DECISION.search(nearby) or FOOT.search(nearby) or (BRAND.search(nearby) and EXPERIENCE.search(nearby))):
        return "core"
    if re.search(r"(?i)training|injury|shin splints?|pain|play(?:ed|ing)|练习|训练|运动损伤", title):
        return "adjacent"
    if direct and not (titled or runner):
        return "incidental"
    return "unknown"

def thread_key(doc):
    return (doc.source_id, doc.dataset_id, doc.thread_id) if doc.thread_id else None


def refine(documents, pairs, seeds, context, excluded):
    """Keep explicit user boundaries even if a model or thread suggests a related product."""
    anchor = relevance.pattern(seeds)
    purpose = str(context.get("purpose") or "")
    expanded = context.get("width") in ("balanced", "broad") and not context.get("reviewedPlan")
    query = str(context.get("query") or " ".join(seeds))
    shoes = bool(RUN_SHOE.search(query + " " + " ".join(seeds)))
    product = bool(PRODUCT.search(query) or re.search(r"选品|产品|预算|耐用|价格|product|purchase|pricing", purpose, re.I))
    vacuum = bool(context.get("consumerVersion") and re.search(r"扫地机|扫拖|robot(?:ic)? vac|roomba|robovac", query, re.I))
    foreign = rx(r"\b(?:lawn ?mower\w*|mowing|hair dryer|bladeless fan|pool cleaner|grass cutter)\b|割草机|吹风机")
    eligible = set()
    result = []
    for doc, (text, match) in zip(documents, pairs, strict=True):
        direct = bool(match["focus"])
        if (excluded and excluded.search(text)) or match["method"].startswith(("excluded:", "context:")):
            role = "incidental" if "incidental" in match["method"] else "adjacent" if "adjacent" in match["method"] else "rejected"
            result.append((text, {**match, "scope_role": role, "focus": "", "focus_coordinates": []}))
            continue
        if vacuum and (foreign.search(text) or "lawnmower" in doc.group.lower()):
            role = "adjacent"
        elif shoes:
            role = classify_shoe(doc, text, direct, anchor, expanded, purpose)
        elif direct and product and PROMOTION.search(doc.title or text[:128]) and not PROMO_INTENT.search(purpose):
            role = "promotion"
        elif direct and product and CHANNEL.search(doc.title or text[:128]) and not CHANNEL_INTENT.search(purpose):
            role = "channel"
        elif direct and product and COMPETING_TARGET.search(doc.title) and not anchor.search(doc.title):
            role = "incidental"
        else:
            role = "core" if direct else "unknown"
        if role == "core":
            if shoes:
                chunks = list(semantics.sentences(text))
                # Keep entire source sentences and a bounded window around direct mentions.
                # Also keep separate, attributed model/attribute passages from the same review.
                include = set()
                for n, (_, _, sentence) in enumerate(chunks):
                    if anchor.search(sentence) or MODEL.search(sentence) or BRAND.search(sentence) or SHOE.search(sentence):
                        include.update(range(max(0, n - 1), min(len(chunks), n + 3)))
                    elif FOOT.search(sentence) or MONEY.search(sentence):
                        include.add(n)
                match = {**match, **focus_segments(chunks[n] for n in sorted(include)),
                         "method": "target_product_context" if direct else "supported_product_alias"}
            if doc.kind == "post" and thread_key(doc) and match["focus"]:
                eligible.add(thread_key(doc))
            result.append((text, {**match, "scope_role": "core"}))
        elif role == "unknown" and not direct:
            result.append((text, {**match, "scope_role": "unknown"}))
        else:
            result.append((text, as_context(match, role)))
    if context.get("consumerVersion") and eligible and not shoes and context.get("width") != "exact":
        # Require an in-scope parent and first-person behaviour. No transfer of
        # a parent's product/diagnosis onto an unattributed comment.
        outcome = rx(r"\b(?:i|we|my|our)\b.{0,80}\b(?:returned|refund|switched|stopped working|got a replacement|sent it back|fixed|paid|gave up|solved)\b|我.{0,40}(?:退货|换货|退款|修好|改买)")
        for index, (doc, (text, match)) in enumerate(zip(documents, result, strict=True)):
            if doc.kind != "comment" or match["scope_role"] != "unknown" or thread_key(doc) not in eligible:
                continue
            if (excluded and excluded.search(text)) or (vacuum and foreign.search(text)):
                continue
            support = [chunk for chunk in semantics.sentences(text) if outcome.search(chunk[2])]
            if support:
                result[index] = (text, {**match, **focus_segments(support), "method": "supported_thread_outcome", "scope_role": "core"})
    if expanded and shoes and eligible:
        for index, (doc, (text, match)) in enumerate(zip(documents, result, strict=True)):
            if doc.kind != "comment" or match["scope_role"] != "unknown" or thread_key(doc) not in eligible:
                continue
            support = [chunk for chunk in semantics.sentences(text)
                       if (FOOT.search(chunk[2]) or MODEL.search(chunk[2])) and not UNRELATED.search(chunk[2])]
            if support:
                result[index] = (text, {**match, **focus_segments(support), "method": "supported_thread_attribute",
                                        "scope_role": "core"})
    return result
