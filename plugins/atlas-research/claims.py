"""Review relations in one utterance.
Systematically decouple fact truth, object relevance, statistical admission, and viewpoint direction
so genuine counter-examples ('反向') and contextual/minority signals ('旁证') participate in business research
without polluting strict primary denominators.
"""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import re

PROMPT = """你是独立核验员，复核同一发言内多条候选主张的关系。输入：问题、核验规则、材料组。
规则 scope 是研究对象边界，allOf 是每条必须满足的硬性条件数组（开放/对比/市场/舆情研究通常为空）。
请清晰区分四个维度：
1) 事实真伪：只用本人正文核对（主帖无正文才用标题），标题和父评论仅作消歧，不得借用他人动作或理由；错译、混淆主体或对象、代词指代不清标「待核」。
2) 对象相关性：对象属于研究目标直接标「支持」或「反向」；仅涉及相邻产品、参考背景或缺少个别可选条件标「旁证」。
3) 行为状态：区分已行动/亲测/意向/观点/他人转述；没有买过某版本却取消了另一版本绝非取消目标版本。
4) 观点方向与反例：针对研究命题的明确反例、否定、未采用、继续坚持原方案或相反立场，标「反向」并保留真实方向，切勿标为「待核」或抹除！若问题要求区分多种态度/体验（如已取消 vs 考虑取消 vs 续订），符合任意一类且原话真实即可标「支持」或「反向」。

每组第一项是 [日期,角色,标题,上文,本人正文]，第二项按键列出 [对象,事实,性质,动作,后果,短引]。
输出 {"rows":{"原键":["支持或旁证或反向或待核","20字以内理由或缺失条件","直接佐证动作的本人连续英文原话含主语","直接佐证结果的连续原话",{"必要条件原键":"对应本人连续原话"}]}}。
不涉动作、结果或缺失填空串。每个片段最多140字符，严禁拼接。"""


def snap_proof(proof, quote):
    if not proof or not quote:
        return ''
    if proof in quote:
        return proof
    tokens = proof.split()
    norm_p = ' '.join(tokens).lower()
    norm_q = ' '.join(quote.split()).lower()
    if len(norm_p) < min(8, len(norm_q)) or norm_p not in norm_q:
        return ''
    pat = r'\s+'.join(re.escape(tok) for tok in tokens)
    m = re.search(pat, quote, re.I)
    return m.group(0) if m else ''


def denied_target(own, targets):
    # An action span can be genuine while the speaker explicitly disowns its claimed object.
    # Use the complete utterance. A conflicting correction calls for review, never auto-inversion.
    for clause in re.split(r'[.!?;\n]|\b(?:but|yet|however|instead)\b', own, flags=re.I):
        denied = re.search(
            r"\b(?:never|did(?:n['’]t| not)|haven['’]t|don['’]t|have not|do not)\s+(?:ever\s+)?(?:had|have|owned?|own|used?|bought|buy|purchase[d]?|subscribe[d]? to|signed up for|tried|try|switch(?:ed)? to|cancel(?:l?ed)?)\s+(.{1,100})",
            clause,
            re.I,
        )
        if not denied:
            continue
        target = denied[1].casefold()
        for name in targets:
            if not isinstance(name, str):
                continue
            name = name.casefold().strip()
            if len(name) >= 3 and re.search(r'(?<!\w)' + re.escape(name) + r'(?!\w)', target):
                return True
    return False


def ambiguous_action(f, action):
    # Check the object governed by the verb, not another product named later in the sentence.
    phrase = re.search(
        r"\b(?:cancel(?:l?ed)?|return(?:ed)?|refund(?:ed)?|sold|unsubscribed from|dropped|replaced|stopped using)\s+(?:my |our |the )?([^.,;!?]+)",
        action,
        re.I,
    )
    if not phrase:
        return False
    target = re.split(r'\b(?:and|but|then|because|for|with|to|after|before|instead)\b', phrase[1], flags=re.I)[0].strip()
    names = set(re.findall('[a-z0-9]{3,}', (f.get('object', '') + ' ' + f.get('entity', '')).lower()))
    return bool(names and target and not names.intersection(re.findall('[a-z0-9]{3,}', target.lower())))


def classify(f, own, row, required):
    role, reason, action, result, slots = (
        row if isinstance(row, list) and len(row) == 5 else ['待核', '未取得完整核验回执', '', '', {}]
    )
    if role not in ('支持', '旁证', '反向', '待核'):
        role = '待核'
    slots = slots if isinstance(slots, dict) else {}

    def span(v):
        return isinstance(v, str) and 2 <= len(v.strip()) <= 160 and v in own

    proofs = {k: slots[k] for k in required if span(slots.get(k))}
    missing = [k for k in required if k not in proofs]
    if role == '支持' and missing:
        role, reason = '旁证', '缺少 ' + '、'.join(missing)
    if f['mode'] == '已行动':
        if role == '支持' and denied_target(own, [f.get('object'), *proofs.values()]):
            role, reason = '待核', '本人明确否认目标经历，核对具体版本与时间'
        completed = span(action) and re.search(r'\b(?:I|we|my|our)\b', action, re.I)
        if not completed or re.search(
            r"\b(if|might|would|never|not|haven.t|didn.t|don.t|won.t|plan to|intend to|going to|will|could)\b",
            action,
            re.I,
        ):
            f.update(step='', effect='', mode='待核')
            if role == '支持':
                role, reason = '待核', '本人完成动作缺少直接证据'
        elif role == '支持' and ambiguous_action(f, action):
            f.update(step='', effect='', mode='待核')
            role, reason = '待核', '动作直接对象与目标不一致，不能计入已行动'
        elif not span(result):
            f['effect'] = ''
    if role == '支持' and (
        f['mode'] == '待核'
        or (
            f['mode'] == '意向'
            and re.search(r'已(?:经)?(?:完成|买|购|换|转|改用|退|取|停|续|支付|付费|订阅|卖|实施|使用)', f.get('argument', ''))
        )
    ):
        role, reason = '待核', '意向或未核动作不能作为已完成事实'
    if f.get('strictPending') and role == '支持':
        role, reason = '旁证', '未命中目标完成动作短语'
    if f.get('exclude') and role == '支持':
        role, reason = '待核', f['exclude']

    # Decoupled 4-tier admission:
    # - 'primary' ('支持'): enters primary statistical denominators AND report synthesis.
    # - 'counter' ('反向'): verified counter-example / refutation; kept outside primary affirmative denominators
    #   (f['exclude']='反向'), while explicitly admitted into counter-example analysis, signals, and report `against`.
    # - 'contextual' ('旁证'): verified contextual/minority signal; kept outside primary denominators
    #   (f['exclude']='旁证'), while explicitly admitted into long-tail signals and contextual synthesis.
    # - 'excluded' ('待核'): unverified/erroneous/ambiguous; excluded from business claims.
    admission = (
        'primary' if role == '支持'
        else 'counter' if role == '反向'
        else 'contextual' if role == '旁证'
        else 'excluded'
    )
    f['admission'] = admission
    f['relation'] = dict(
        role=role,
        reason=str(reason)[:80],
        slots=proofs,
        missing=missing,
        action=action if span(action) else '',
        outcome=result if span(result) else '',
    )
    if role != '支持':
        f['exclude'] = role


def verify_relations(req, p, doc):
    from extract import window, ask, clean, SLOTS, excerpt

    if req.provider != 'deepseek' or not doc['facts']:
        return
    ev = {r['ref']: r for r in doc['evidence']}
    grouped = defaultdict(list)
    for f in doc['facts']:
        if not f.get('duplicateOf') and not f.get('inherited'):
            grouped[f['ref']].append(f)
    required = list(dict.fromkeys(p.get('must', [])))[:5]

    def verify(group):
        table = []
        for ref, block in group:
            table.append([
                window(ev[ref]),
                {f['id']: [f['object'], f['argument'], f['mode'], f['step'], f['effect'], f['quote']] for f in block},
            ])
        data = ask(
            req,
            'relations',
            PROMPT,
            [clean(req.question), {'scope': p['boundary'], 'allOf': required, 'strict': p['strict']}, table],
            4000,
            [ev[r]['source'] for r, _ in group],
        )
        rows = data.get('rows')
        for ref, block in group:
            for f in block:
                classify(f, excerpt(ev[ref]), rows.get(f['id']) if isinstance(rows, dict) else None, required)

    groups = list(grouped.items())
    with ThreadPoolExecutor(SLOTS) as ex:
        list(ex.map(verify, [groups[j:j + 10] for j in range(0, len(groups), 10)]))
    counts = Counter(f['relation']['role'] for f in doc['facts'] if f.get('relation') and not f.get('duplicateOf'))
    doc['quality']['relations'] = dict(counts)
    doc['quality']['required'] = required
