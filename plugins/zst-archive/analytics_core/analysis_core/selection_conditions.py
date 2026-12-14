"""Selection questions are a separate cohort from PR02's historical active states."""
import re
from collections import defaultdict

from research.semantics import sentences
from .product_feedback import purchase_signals
from .target_facts import attribute_hits


# Compact question titles and requests without a first-person subject.
ASK = re.compile(
    r"^(?:please\s+)?(?:suggest\b|help me (?:buy|choose|pick)|recommendations?\b|"
    r"(?:[\w'-]+ ){1,5}(?:recommendations?|reco|suggestions?)\b)|"
    r"\b(?:which|what)\b[^.!?\n]{0,85}\b(?:should i (?:buy|pick|choose)|do you (?:recommend|reco))\b|"
    r"\bany recommended\b|求推荐|求建议|怎么选|哪款适合", re.I)
EXCLUDE = re.compile(
    r"\b(?:not looking for|don['’]t need|no more|no recommendations?|"
    r"my (?:[\w'-]+ ){0,4}recommendations?|i recommend|thanks for (?:the |your )?(?:suggestions?|recommendations?))\b"
    r"|不用推荐|不求推荐|不需要推荐", re.I)
UNRELATED = re.compile(r"\b(?:fit (?:this|the|my) (?:criteria|budget)|narrow(?:ed|ing)? (?:it |them )?down|pinch of salt|support (?:team|service))\b", re.I)

# Narrow only facts already admitted and replayable above. Do not merge
# related but distinct requirements (ANC vs transparency, width vs size).
_CUES = {
    "价格与性价比": {"预算": "budget|预算", "价格": "price|pricing|价格", "优惠": "discount|折扣",
                  "订阅": "subscription|订阅", "性价比": "value for money|性价比"},
    "鞋楦与宽度": {"宽脚": "wide|宽脚", "鞋头": "toe box|toebox|鞋头", "宽度": "width|宽度"},
    "尺码与贴合": {"尺码": "size|sizes|sizing|尺码", "掉跟": "heel slip|掉跟"},
    "支撑与稳定": {"稳定性": "stable|stability|稳定", "足弓": "arch|arches|足弓", "支撑": "support|支撑"},
    "缓震与脚感": {"缓震": "cushion|cushioning|cushioned|缓震|缓振", "中底": "midsole|中底", "回弹": "bounce|回弹"},
    "抓地与防滑": {"抓地力": "grip|traction|抓地", "防滑": "防滑"},
    "佩戴与舒适度": {"舒适度": "comfort|comfortable|舒适", "重量": "weight|重量", "头梁": "headband|头梁"},
    "音质表现": {"低音": "bass|低音", "高音": "treble|高音", "音质": "audio quality|sound quality|音质"},
    "连接与蓝牙": {"无线连接": "wireless|无线", "蓝牙": "bluetooth|蓝牙", "多点连接": "multipoint|多点连接"},
    "降噪与通透": {"主动降噪": "anc|主动降噪", "降噪": "noise cancelling|noise canceling|noise cancellation|降噪",
                  "通透模式": "transparency mode|通透模式"},
    "麦克风与通话": {"麦克风": "mic|microphone|麦克风", "通话质量": "call quality|通话质量"},
    "清洁与避障": {"拖地": "mop|mops|mopping|拖地", "地毯": "carpet|地毯", "避障": "obstacle avoidance|避障",
               "吸力": "suction|吸力", "宠物毛发": "pet hair|宠物毛发", "建图": "mapping|建图"},
    "防水与耐用": {"防水": "waterproof|防水", "耐用性": "durability|durable|耐用"},
    "容量与收纳": {"容量": "capacity|容量", "隔层": "compartment|compartments|隔层"},
    "研磨与调节": {"研磨粗细": "grind size|研磨粗细", "细粉": "fines|细粉", "刀盘": "burr|burrs|刀盘"},
    "续航与电池": {"续航": "battery life|runtime|续航", "电池": "battery|电池"},
    "售后与保修": {"保修": "warranty|保修", "退款": "refund|退款"},
}
_DIRECT_LABELS = {(attr, alias): label for attr, values in _CUES.items()
                  for label, aliases in values.items() for alias in aliases.split("|")}


def _direct_label(fact, signals, domain):
    name = fact["attribute"]
    if name == "清洁与避障" and domain != "home":
        return None
    if name == "价格与性价比" and any(p["kind"] == "预算" and p["start"] == fact["start"] and p["end"] == fact["end"]
                                   for p in signals["prices"]):
        return "预算"
    return _DIRECT_LABELS.get((name, fact["raw"].casefold()))


def condition_facts(text, signals, domain, active):
    # The legacy state list keeps only one hit per state. Recover repeat requests
    # before measuring same-sentence support, preserving original Unicode offsets.
    selection = active & {"explicit_need", "recommendation_request", "purchase_inquiry",
                          "alternative_search", "solution_search"}
    anchors = {h["start"] for h in signals["demand_states"] if h["state"] in selection}
    anchors.update(h["start"] for h in purchase_signals(text) if h.get("state") in selection)
    spans = list(sentences(text))
    requests = [(a, b) for a, b, s in spans if not EXCLUDE.search(s)
                and (ASK.search(s) or any(a <= i < b for i in anchors))]
    if not requests:
        return {}
    facts = {}
    for a, b, sentence in spans:
        request = min(requests, key=lambda span: abs(a - span[0]))
        direct = request[0] == a
        attrs = attribute_hits(sentence, domain)
        attrs.extend(("价格与性价比", f["start"] - a, f["end"] - a)
                     for f in signals["prices"] if f["kind"] == "预算" and a <= f["start"] < b)
        for name, left, right in attrs:
            if UNRELATED.match(sentence, left) or (name in facts and (facts[name]["direct"] or not direct)):
                continue
            facts[name] = dict(start=a+left, end=a+right, raw=text[a+left:a+right], coordinate_space="focus",
                               direct=direct, request_start=request[0], request_end=request[1], attribute=name)
    facts["__request__"] = dict(start=requests[0][0], end=requests[0][1], raw=text[slice(*requests[0])],
                                coordinate_space="focus", direct=True)
    return facts


def summarize_conditions(study, ids, sig, active):
    grouped = defaultdict(dict)
    cues = defaultdict(lambda: defaultdict(list))
    detailed = getattr(study, "target_facts_version", 1) == 2
    for i in ids:
        for name, fact in condition_facts(study.rows[i]["focus"], sig[i], study.target_domain, active).items():
            grouped[name][i] = fact["direct"]
            if detailed and fact["direct"] and name != "__request__":
                cue = _direct_label(fact, sig[i], study.target_domain)
                if cue:
                    cues[name][cue].append(i)
    population = grouped.pop("__request__", {})
    rows = []
    for name, members in grouped.items():
        threads = {study.rows[i]["thread_id"] for i in members if study.rows[i]["thread_id"]}
        direct = [i for i in members if members[i]]
        direct_threads = {study.rows[i]["thread_id"] for i in direct if study.rows[i]["thread_id"]}
        rows.append(dict(attribute=name, documents=len(members), direct=sum(members.values()), threads=len(threads),
                         direct_threads=len(direct_threads),
                         direct_ref=study.evidence(direct, selection_condition=name, same_sentence=True),
                         evidence_ref=study.evidence(members, selection_condition=name)))
        if detailed:
            details = []
            for cue, selected in sorted(cues[name].items()):
                count = len({study.rows[i]["thread_id"] for i in selected if study.rows[i]["thread_id"]})
                if count >= 2:
                    details.append(dict(label=cue, documents=len(selected), threads=count,
                                        evidence_ref=study.evidence(selected, selection_condition=name,
                                                                    same_sentence=True, direct_topic=cue)))
            rows[-1]["direct_topics"] = details
    rows.sort(key=lambda row: (-row["direct_threads"], -row["direct"], -row["documents"], row["attribute"]))
    return dict(method=study.condition_plan, total=len(population), rows=rows,
                evidence_ref=study.evidence(population, selection_condition="__request__"))
