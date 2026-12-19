"""Bilingual retrieval and quote anchors. This is not an action classifier."""
import re

# question cue, retrieval vocabulary, quotation cue, review label, distinction to verify
CUES = [
    ('取消|退订|续订|cancel', 'cancelled subscription unsubscribe renewal',
     r"\b(?:cancel(?:led|ed|ling|ing|s|lation)?|unsubscrib\w*|unsubbed|not renewing)\b|取消订阅|退订|不再续订",
     '取消与续订', '分别核对本人已取消、正在考虑、假设和否定表达，确认取消的是哪项订阅。'),
    ('退[换货]|退款|return|refund', 'returned refund replacement',
     r'\b(?:return(?:ed|ing|s)?(?!\s+(?:to|from)\b)|refund\w*|exchange[d]?)\b|退货|退款|换货',
     '退换与售后', '核对是否已退换、由谁申请，以及退换前的使用条件。'),
    ('借阅|图书馆|borrow|library', 'library borrowing loans ebooks',
     r'\b(?:librar(?:y|ies)|borrow\w*|loans?|libby|overdrive)\b|图书馆|借阅',
     '借阅条件', '逐条核对地区、图书馆支持、借阅格式和设备限制。'),
    ('换机|换表|换牌|转投|改用|switch', 'switched changed from',
     r'\b(?:switch(?:ed|ing)?|moved from|changed from|went from|went back to)\b|换机|换表|改用',
     '更换与替代', '区分实际换用、考虑换用和他人建议，记录更换前后的型号。'),
    ('不适|佩戴|舒适|耳痛|comfort', 'uncomfortable hurts fit pain',
     r'\b(?:hurts?|pain\w*|(?:un)?comfort\w*|sore|fit|fall out)\b|不适|佩戴|疼痛',
     '佩戴体验', '核对尺寸、佩戴时长和不适部位，再检查有无后续处理。'),
    ('续航|电池|battery', 'battery charge runtime',
     r'\b(?:batter(?:y|ies)|charg(?:e|ing)|runtime|drain\w*)\b|续航|电池',
     '续航与充电', '核对设备代际、使用时长、定位和常亮设置，避免跨条件比较。'),
    ('维修|维护|故障|repair', 'maintenance repair broken replacement',
     r'\b(?:maintenan\w*|repairs?|broken|breaks?|clog\w*|replac\w*|fail\w*)\b|维护|维修|故障',
     '维护与故障', '核对故障前的使用频率、耗材、保修范围和实际支出。'),
    ('涨价|成本|费用|价格|price|cost', 'price cost expensive fees',
     r'\b(?:prices?|pricier|expensive|costs?|fees?|cheaper|pricey)\b|费用|成本|涨价|价格',
     '价格与费用', '确认币种、付费周期与套餐，区分真实账单和预估报价。'),
]

def relevant(question):
    return [cue for cue in CUES if re.search(cue[0], question, re.I)][:4]

def quote_start(text, term, cues):
    for _, _, pattern, _, _ in cues:
        match = re.search(pattern, text, re.I)
        if match:
            return max(0, match.start() - 75)
    return max(0, text.lower().find(term) - 75)

def candidate_ok(label, quote, question):
    """Accept only subscription-related cancellation cues for billing questions."""
    if label != '取消与续订' or not re.search(r'订阅|退订|续费|subscription|unsubscribe', question, re.I):
        return True
    return bool(re.search(
        r'\b(?:subscriptions?|membership|account|sub|unsub\w*|renew\w*|billing|plan|cancel(?:led|ed|ling|ing)? (?:my|our) (?:service|monthly|annual|premium|paid))\b|订阅|退订|续费',
        quote, re.I))

