"""Ground using opaque fact keys and an independently returned substring."""
from extract import *

EMPTY = {'', '未说明', '不详', '无', '无明确', '未提及', '未知', 'null', 'None', '其他', '-', '0', '无明确结果', '无明确动作'}


def _proof_match(proof, quote):
    if not proof or not quote:
        return False
    if proof in quote:
        return True
    norm_p = ' '.join(proof.lower().split())
    norm_q = ' '.join(quote.lower().split())
    return len(norm_p) >= min(8, len(norm_q)) and norm_p in norm_q


def ground(req, p, lex, ev, group):
    facts = [x for xs in group for x in xs]
    lookup = {'K' + f['id'][:7]: f for f in facts}
    if len(lookup) != len(facts):
        raise ValueError('fact key collision')
    menu = {}
    for col, letter in zip(['subjects', 'aspects', 'conditions', 'actions', 'outcomes'], 'OTCAE'):
        menu[col] = {letter + str(i + 1): t for i, t in enumerate(lex[col])}

    def decoded(v, col):
        s = str(v or '').strip()
        return '' if s in EMPTY else menu[col].get(s, s if not re.fullmatch('[OTCAE][0-9]+', s) and len(s) <= 14 else '')

    packets = []
    for xs in group:
        r = ev[xs[0]['ref']]
        packets.append([window(r), {'K' + x['id'][:7]: [x['entity'], x['aspect'], x['quote']] for x in xs}])
    prompt = """复核研究证据。输入：问题、严格标志、动态分类表、若干[来源,候选事实字典]。来源=[日期,角色,楼主标题,父评论,本人正文]。候选值=[实体,候选描述,原文短引]。每个K开头的键是一条独立事实。只保留确实相关且能被该短引直接支持的事实，原文供消歧。删除错配、无关、广告、译反、指代不清、泛问和夸大因果。标题及父评论绝非评论者亲历。同一来源可有多条不同事实，不得混用键。
返回JSON {"ok":[["K原键","从该键短引中连续照抄的英文核心词组","对象族代码O","属性代码T","场景代码C","性质","立场","动作代码A","后果代码E","独立中文事实或论据"]]}。核验词组精确复制短引中连续4至10个词，不到4词全抄。分组优先使用给定代码，例如T2。确实不匹配可用不超过8字的新中文标签代替代码，不要硬套，保留珍贵的少数/长尾新发现。单一对象族，不混合竞品。不确定的场景、动作、后果填空字符串，绝不猜测。中文事实32字内，具体写明条件、理由或行为结果，不能超越原话。性质只填 已行动/亲测/意向/观点/转述/提问。已行动需要明确本人已实施动作及动词；状态、设备故障体验是亲测。打算/将来/假设、朋友行为和建议不是已行动。立场针对该对象及本属性，只填支持/质疑/权衡/中性。仅已行动填动作，明确实际结果才填后果。严格任务仍保留明确否定、意向和反例用于核查，不得当作已行动。"""
    with inflight:
        obj = ask(
            req,
            'ground-keyed',
            prompt,
            [clean(req.question), {'strict': p['strict'], 'required': p['required']}, menu, packets],
            5400,
            [ev[xs[0]['ref']]['source'] for xs in group],
        )
    out = {}
    for line in obj.get('ok', []):
        if not isinstance(line, list) or len(line) != 10:
            continue
        fid, proof, sub, att, ctx, mode, stance, act, effect, argument = [str(t or '').strip() for t in line]
        if fid not in lookup:
            continue
        x = lookup[fid]
        quote = x['quote']
        proof = proof.strip('“”" ')
        if len(proof) < min(6, len(quote)) or not _proof_match(proof, quote):
            continue
        family, theme, scene, step, effect = [decoded(v, col) for v, col in zip((sub, att, ctx, act, effect), menu)]
        if mode not in MODES or stance not in STANCES or not theme or not family or not argument:
            continue
        if mode == '已行动':
            if x['mode'] in ('意向', '提问', '转述') or not step or not re.search(r'\b(i|me|my|our|we|us|mine)\b', excerpt(ev[x['ref']]), re.I):
                mode = '待核'
            if re.search(r"\b(i would|i plan|i might|if i|i will|i want|i'm considering|i never|i haven.t)\b", quote, re.I):
                mode = '意向'
        if mode != '已行动':
            step = effect = ''
        out[x['id']] = dict(
            x,
            family=family,
            theme=theme,
            scene=scene,
            mode=mode,
            stance=stance,
            step=step,
            effect=effect,
            argument=argument,
            proof=proof,
        )
    return list(out.values())
