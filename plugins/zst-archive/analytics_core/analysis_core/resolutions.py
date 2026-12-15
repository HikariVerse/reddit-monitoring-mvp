"""Sentence-level self-reports. Never join an attempted fix to another sentence."""
from collections import defaultdict
from datetime import date
import re

from research import relevance, semantics

from .target_facts import thread_counts


def rx(pattern):
    return re.compile(pattern, re.I)


ISSUES = {
    "磨脚或起泡": rx(r"\b(?:blisters?|rubb?ing|chaf(?:ing|es?)|heel rub)\b|磨脚|起泡|水泡"),
    "鞋面挤压": rx(r"\b(?:too (?:narrow|tight)|pinch(?:es|ing)? (?:my )?toes)\b|挤脚|太窄|夹脚"),
    "充电异常": rx(r"\b(?:(?:won't|doesn't|cannot|can't|not|failed to|stopped|wouldn't) charg(?:e|ing)|charg(?:e|ing) (?:problem|failure|issue)s?)\b|充不进|无法充电|充电故障"),
    "连接中断": rx(r"\b(?:disconnect(?:s|ed|ing|ions?)?|drop(?:s|ped|ping)? out|connection drops?)\b|断连|断开连接|掉线"),
    "漏水": rx(r"\bleak(?:s|ed|ing|age)?\b|漏水|渗水"),
}
METHODS = {
    "调整鞋垫": rx(r"\binsoles?\b|鞋垫"),
    "调整袜子": rx(r"\bsocks?\b|袜子|厚袜|薄袜"),
    "调整系带": rx(r"\b(?:lac(?:es|ing)|heel lock|runner's knot)\b|鞋带|系带"),
    "更换线缆": rx(r"\b(?:cables?|cords?)\b|充电线|数据线|线缆"),
    "更换充电器": rx(r"\b(?:chargers?|adapters?)\b|充电器|适配器"),
    "重置或重新配对": rx(r"\b(?:reset(?:ting)?|re-?pair(?:ing|ed)?)\b|重置|重新配对"),
    "更新固件": rx(r"\bfirmware\b|固件"),
    "更换密封件": rx(r"\b(?:gaskets?|seals?|o-rings?)\b|密封圈|密封条"),
}
TRIED = rx(r"\b(?:i|we)(?:'ve| have)? (?:already |also |even )?(?:tried|used|replaced|swapped|changed|installed|reset|re-?paired|updated|switched to)\b|我(?:已经|也|又|还)?(?:试了|尝试了|换了|用了|重置了|更新了|重新配对了)")
UNCERTAIN = rx(r"\b(?:if|would|should|might|could|haven't|didn't try|never tried|plan to|want to|thinking of|considering)\b|如果|打算|准备|还没|没试|考虑|想试")
ASK = rx(r"[?？]|\b(?:any advice|how (?:can|do) i|any tips|need help)\b|求助|请问|怎么办")
REMAIN = rx(r"\b(?:still (?:won't|can't|doesn't|will not|does not|unable|fails?|happens?|gets?|have|had|rubs?|too|leaks?|disconnects?|drops?|getting|no|not)|"
            r"did(?:n't| not) (?:work|help|fix|solve|stop)|no improvement|no luck|(?:came|comes) back|keeps? (?:leaking|disconnecting))\b|仍然|依然|还是(?:会|无法|不|没|磨|挤|漏|掉|断)|没(?:有)?(?:用|解决|改善)")
RESOLVED = rx(r"\b(?:fixed (?:it|the|my)|solved (?:it|the|my)|(?:now|finally) (?:works?|charges?)|no more|no longer|stopped (?:leaking|disconnecting)|"
              r"(?:it|that) worked|problem is gone|(?:blisters?|leak|rubbing|issue|problem) (?:stopped|went away|is gone))\b|解决了|搞定了|不再|恢复正常|现在能充电")
COST = rx(r"\b(?:spent|paid|extra|cost me|took me|costing)\s+(?:(?:USD|EUR|GBP|CNY)\s*|[£$€¥])?\d+(?:\.\d+)?"
          r"(?:\s*(?:minutes?|hours?|days?|USD|EUR|GBP|dollars?|euros?))?(?!\d)|(?:多花了?|花费了?|花了|耗时)\s*\d+(?:\.\d+)?(?:元|美元|分钟|小时|天)")
OFF_TOPIC = rx(r"\b(?:sponsored|affiliate|coupon|discount code|shipping|delivery|seller|refund|customer service)\b|推广|优惠码|卖家|物流|快递|退款|客服")


def observations(study, index):
    row = study.rows[index]
    if not study.config.seeds:
        return
    anchor = study._artifact(("resolution_scope", study.config.seeds), lambda: relevance.pattern(study.config.seeds))
    coords = row.get("focus_coordinates") or []
    gaps = {b["focus"][0] for a, b in zip(coords, coords[1:])
            if row.get("norm", "")[a["normalized"][1]:b["normalized"][0]].strip()}
    for start, end, text in semantics.sentences(row["focus"]):
        if len(text) > 360 or OFF_TOPIC.search(text) or not anchor.search(text) or any(start < g < end for g in gaps):
            continue
        issues = [name for name, pattern in ISSUES.items() if pattern.search(text)]
        if len(issues) != 1:
            continue
        tried = TRIED.search(text)
        question = ASK.search(text)
        methods = [name for name, pattern in METHODS.items() if tried and pattern.search(text, tried.start())]
        cost = None
        if re.search(r"still (?:have |get )?no (?:issues?|problems?|blisters?)|no longer (?:works?|charges?)|not (?:fixed|resolved)|没有解决了", text, re.I):
            continue
        if question:
            status, method = "question", ""
        elif tried and len(methods) == 1 and not UNCERTAIN.search(text):
            method = methods[0]
            tail = text[tried.end():]
            fail, success = REMAIN.search(tail), RESOLVED.search(tail)
            if success and re.search(r"(?:thought|hoped|wish|not sure|not convinced|以为|希望)\s*(?:that )?$", tail[:success.start()], re.I):
                success = None
            status = ("mixed" if fail and success else "unresolved" if fail else "resolved" if success else "unknown")
            cost = COST.search(tail)
            if cost and re.search(r"(?:not|never|didn't|did not|would have|almost|没有|没|并未)\s*$",tail[:cost.start()],re.I):
                cost = None
            if cost and not re.search(r"[£$€¥元]|美元|小时|分钟|天|USD|GBP|EUR|CNY|minutes?|hours?|days?|dollars?|euros?", cost.group(), re.I):
                cost = None
        else:
            continue
        yield dict(issue=issues[0], method=method, status=status, cost=cost.group() if cost else None,
                   raw=text, start=start, end=end, coordinate_space="focus")


def groups(study, ids):
    records = defaultdict(dict)
    for i in ids:
        for hit in observations(study, i):
            key = (hit["issue"], hit["method"], hit["status"], bool(hit["cost"]))
            records[key].setdefault(i, hit)
    output = []
    for (issue, method, status, has_cost), hits in records.items():
        dates = sorted((row["day"], row["thread_id"]) for i in hits
                       if (row := study.rows[i]).get("day") and row.get("thread_id"))
        # Distinct, dated threads at least a week apart. A long-lived thread
        # and a second report on its middle day do not prove this by themselves.
        repeated = False
        if dates:
            for day, thread in dates:
                for edge, other in (dates[0], dates[-1]):
                    if other != thread and abs((date.fromisoformat(day)-date.fromisoformat(edge)).days) >= 7:
                        repeated = True
                        break
                if repeated:
                    break
        predicate = dict(pain_theme=issue, attempt_method=method, outcome=status, has_cost=has_cost)
        output.append(dict(issue=issue, method=method, status=status, documents=len(hits),
                           **thread_counts(study, hits), dated_threads=len({thread for _, thread in dates}),
                           first_day=dates[0][0] if dates else None, last_day=dates[-1][0] if dates else None,
                           repeated=repeated, cost_example=next(iter(hits.values()))["cost"],
                           evidence_ref=study.evidence(sorted(hits), **predicate)))
    order = ["unresolved", "resolved", "mixed", "unknown", "question"]
    return sorted(output, key=lambda row: (order.index(row["status"]), -row["repeated"], -row["documents"], row["issue"], row["method"]))
