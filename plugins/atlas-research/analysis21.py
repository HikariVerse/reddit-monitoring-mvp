from scope import *
from operators import *
from claims import verify_relations


def verification_brief(p, facts):
    # Match the saved quotation, not the title, a neighbour or the whole thread.
    # These are sampling prompts, and never classified as actions or sentiment.
    checks = [
        (r'\b(returned|refund|replaced|switched|cancelled|canceled|stopped using)\b|退货|换成|退款|停用', '退换与替代', '先核对动作对象、时态和执行者，再判断是否需要更换供应商。', '回访出现退换措辞的发言人，分开记录本人实际退换、建议他人退换和未完成申请。'),
        (r'\b(broke|broken|cracked|failed|leak\w*|damag\w*|wear|pain|issue\w*)\b|损坏|漏水|故障|疼痛', '使用与故障', '按原文记录的环境和时长安排样品复测。', '用相同工况复测目标产品和对照样品，若无法复现，保留为个案。'),
        (r'\b(price|expensive|cost|afford|cheaper|worth|discount|budget)\b|价格|降价|预算|涨价', '价格与预算', '核对价格所对应的型号、币种和促销条件。', '对同规格报价做两档付费意愿测试，同时记录未成交原因。'),
        (r'\b(versus|vs|unlike|prefer|better|worse|instead|compared)\b|相比|更好|不如', '同条件比较', '只对照相同用途下明确提到的两个对象。', '控制用途、版本和价格后复测偏好，记录偏好反转的条件。'),
        (r'\b(wish|need|looking for|hope|want)\b|希望|需要|想要', '需求措辞', '先核对需求场景和现有替代办法。', '用可操作原型验证用户是否愿意放弃现有办法，另记仅口头表示兴趣的情况。'),
    ]
    from local_focus import relevant, candidate_ok
    focused = relevant(p.get('decision', ''))
    if focused:
        checks = [(pattern, label, action, '逐条打开例句，记录能确认和不能确认的条件。另查同一讨论串中的反例。') for _, _, pattern, label, action in focused]
    findings = []
    missing = []
    for pattern, label, action, test in checks:
        samples = {}
        for f in facts:
            if f.get('origin') == 'local' and re.search(pattern, f['quote'], re.I) and candidate_ok(label, f['quote'], p.get('decision', '')):
                samples.setdefault(f['thread'], f)
        if not samples:
            missing.append(label)
            continue
        examples = list(samples.values())[:4]
        matched = list(dict.fromkeys(re.search(pattern, f['quote'], re.I).group(0).lower() for f in examples))
        findings.append(dict(
            section='核查线索',
            title=label + ' · ' + ' / '.join(matched),
            why='所列原话含对应措辞。请逐条核对是否谈论目标对象及提问中的使用条件。',
            boundary='按不同讨论串列举例句，尚未判定立场或实际行为。不能把例句数量当作发生率。',
            support=[f['id'] for f in examples],
            against=[],
            action=action,
            test=test,
        ))
    if focused:
        summary = '仅按原文措辞筛选出 ' + str(len(findings)) + ' 个核查方向，尚不能据此判断实际行为或原因。'
        if missing:
            summary += '当前引文未匹配「' + '、'.join(missing) + '」，请在证据中心检索完整片段。'
        return dict(
            headline=p['title'],
            summary=summary,
            findings=findings,
            next=findings[0]['action'] if findings else '请扩大样本或补充别名，再核对原文。',
        )
    return dict(
        headline=p['title'],
        summary='本地精读按原话中的措辞整理待核查线索。请打开例句确认主体、情境和反例。' if findings else '当前样本仅建立了原文索引，未找到可归组的核查线索。',
        findings=sorted(findings, key=lambda f: -len(f['support']))[:4],
        next='先检查「' + findings[0]['title'] + '」是否与目标对象直接相关。' if findings else '换用对象别名或扩展日期后再检索。',
    )


def _compact_fact_row(x):
    role = x.get('relation', {}).get('role') or ('支持' if not x.get('exclude') else x.get('exclude'))
    return [
        x['object'],
        x['theme'],
        x['scene'],
        x['mode'],
        x['stance'],
        x['date'][:7],
        x['argument'],
        bool(x.get('niche', False)),
        role,
        'R:' + x['ref'][:6],
        'T:' + x['thread'][:8],
    ]


def _order_diverse(facts):
    if not facts:
        return []
    pools = group(facts, 'theme', 'object', 'stance')
    if not pools:
        return list(facts)
    ordered = []
    for block in pools.values():
        block.sort(key=lambda f: (not f.get('niche'), not direct(f), not bool(f['scene']), -len(f['argument'])))
    max_len = max(len(b) for b in pools.values())
    for j in range(max_len):
        ordered.extend(b[j] for b in pools.values() if j < len(b))
    seen = {x['id'] for x in ordered}
    for x in facts:
        if x['id'] not in seen:
            ordered.append(x)
    return ordered


def _build_aggregates(parts):
    agg = {}
    for k, part in parts.items():
        rows = []
        for r in part.get('rows', [])[:12]:
            row = {
                a: v for a, v in r.items()
                if a in ('theme', 'scene', 'bucket', 'object', 'trigger', 'action', 'outcome', 'kind', 'mode', 'left', 'right', 'n', 'pro', 'con', 'first', 'acted', 'base', 'communities', 'counterN')
            }
            if k == 'stances' and r.get('positions'):
                row['positions'] = {st: {'n': b['n'], 'sample': b['examples'][0]['argument'] if b.get('examples') else ''} for st, b in r['positions'].items()}
            if k == 'opportunities' and r.get('contexts'):
                row['contexts'] = dict(list(r['contexts'].items())[:4])
            rows.append(row)
        entry = {'denominator': part.get('denominator', 0), 'rows': rows}
        if part.get('pairs'):
            entry['pairs'] = [
                {
                    'scene': pr['scene'],
                    'theme': pr['theme'],
                    'n': pr['n'],
                    'sameSource': pr.get('sameSource', 0),
                    'sides': [{'object': s['object'], 'pro': s['pro'], 'con': s['con'], 'acted': s['acted']} for s in pr['sides']],
                }
                for pr in part['pairs'][:8]
            ]
        agg[k] = entry
    return agg


def _cluster_facts(all_facts, cluster_size=150):
    by_theme = defaultdict(list)
    for f in all_facts:
        by_theme[f.get('theme') or '未归类'].append(f)
    # Sort themes by size descending; pack large themes alone and group rare long-tail themes together.
    sorted_themes = sorted(by_theme.items(), key=lambda kv: -len(kv[1]))
    clusters = []
    tail_buf = []
    tail_names = []
    for theme, items in sorted_themes:
        if len(items) >= 25:
            for j in range(0, len(items), cluster_size):
                part = items[j:j + cluster_size]
                label = theme if len(items) <= cluster_size else f'{theme}（分片 {j // cluster_size + 1}）'
                clusters.append((label, part))
        else:
            if tail_buf and len(tail_buf) + len(items) > cluster_size:
                clusters.append(('长尾与细分议题：' + '、'.join(tail_names[:6]), tail_buf))
                tail_buf, tail_names = [], []
            tail_buf.extend(items)
            tail_names.append(theme)
    if tail_buf:
        clusters.append(('长尾与细分议题：' + '、'.join(tail_names[:6]), tail_buf))
    return clusters


def _hierarchical_memos(req, p, all_facts):
    clusters = _cluster_facts(all_facts, cluster_size=150)
    prompt = """你是资深商业与用户研究分析师，正在执行大规模知识库的分主题证据综合（Map 阶段）。
输入：[研究问题, 当前专题名称, 专题内的全部核验事实字典]。
事实字段顺序为 [对象, 属性主题, 场景, 性质, 取向, 发言月份, 事实论据, 是否命中限定人群, 核验角色(支持/反向/旁证), 发言短键, 讨论串短键]。
请充分消化该专题下全部事实（包括高频规律、真实反例「反向」、以及珍贵的少数/长尾信号「旁证」与低频意外场景），输出 JSON：
{"cluster_summary":"60字内本专题核心洞察与分歧概述","insights":[{"section":"建议业务栏目","title":"具体有条件的研究判断","detail":"具体条件、人群/型号差异、机制及后果（60-120字）","support":["2到5个支持原键"],"against":["真正反向/反例原键，无则空数组"],"counter_note":"反例内容或边界说明","minority_signal":"值得关注的少数/长尾/旁证发现，无则空串","action":"具体可落地业务建议"}]}
要求：仅引用输入字典中存在的 8 位原键；支持原键优先选角色为「支持」的事实，反例优先选角色为「反向」或相反取向的事实；不遗漏重要反例和意外长尾发现；每个专题提炼 1-4 条高价值洞察。"""

    def run_cluster(item):
        label, block = item
        cmap = {x['id'][:8]: _compact_fact_row(x) for x in block}
        res = ask(req, 'synthesize-cluster', prompt, [clean(req.question), label, cmap], 2800)
        valid_insights = []
        for ins in res.get('insights', []) if isinstance(res, dict) else []:
            if not isinstance(ins, dict):
                continue
            sup = [k for k in dict.fromkeys(ins.get('support') or []) if k in cmap]
            ag = [k for k in dict.fromkeys(ins.get('against') or []) if k in cmap and k not in sup]
            if not sup and not ag:
                continue
            valid_insights.append({
                'section': str(ins.get('section') or label)[:24],
                'title': str(ins.get('title') or '')[:80],
                'detail': str(ins.get('detail') or '')[:220],
                'support': sup[:5],
                'against': ag[:4],
                'counter_note': str(ins.get('counter_note') or '')[:140],
                'minority_signal': str(ins.get('minority_signal') or '')[:140],
                'action': str(ins.get('action') or '')[:140],
            })
        return {
            'cluster': label,
            'fact_count': len(block),
            'summary': str(res.get('cluster_summary') or '')[:140] if isinstance(res, dict) else '',
            'insights': valid_insights,
        }

    with ThreadPoolExecutor(min(SLOTS, max(1, len(clusters)))) as ex:
        return list(ex.map(run_cluster, clusters))


def compose(req, p, doc, parts):
    primary = filtered(doc)
    all_admitted = filtered(doc, include_secondary=True)
    if not all_admitted:
        return dict(
            headline='没有通过核验的材料',
            summary='当前范围内不足以回答此问题。不能推出目标事件不存在。',
            findings=[],
            next='请检查对象别名和归档覆盖。',
        )
    if req.provider == 'local':
        return verification_brief(p, primary or all_admitted)

    counters = [f for f in all_admitted if f.get('admission') == 'counter']
    contextual = [f for f in all_admitted if f.get('admission') == 'contextual']
    ordered_primary = _order_diverse(primary)
    ordered_counters = _order_diverse(counters)
    ordered_contextual = _order_diverse(contextual)
    by = {x['id'][:8]: x for x in all_admitted}

    aggregates = _build_aggregates(parts)
    memos = []
    if len(all_admitted) > 450:
        memos = _hierarchical_memos(req, p, all_admitted)

    # Build a rich, untruncated (up to 600 facts) stratified evidence dictionary:
    # 1) Every key cited in hierarchical cluster memos (guarantees 100% traceability),
    # 2) Diverse primary facts across themes/objects/stances,
    # 3) Verified counter-examples ('反向') so findings always have real `against` references,
    # 4) High-value contextual / minority signals ('旁证') for open & long-tail discovery.
    lines = {}
    def add_fact(x):
        k = x['id'][:8]
        if k not in lines:
            lines[k] = _compact_fact_row(x)

    for memo in memos:
        for ins in memo.get('insights', []):
            for k in ins.get('support', []) + ins.get('against', []):
                if k in by:
                    add_fact(by[k])
    for x in ordered_primary[:460]:
        if len(lines) >= 520:
            break
        add_fact(x)
    for x in ordered_counters[:80]:
        if len(lines) >= 575:
            break
        add_fact(x)
    for x in ordered_contextual[:45]:
        if len(lines) >= 600:
            break
        add_fact(x)

    prompt = """你是资深商业与市场研究负责人。基于完整的核验知识库、业务算子聚合结果（以及大规模研究时的分专题综合备忘录），撰写一份高价值、可落地的中文决策研究报告。
输入材料字典字段顺序为：[对象, 属性主题, 场景, 性质(已行动/亲测/意向/观点/转述/提问), 取向(支持/质疑/权衡/中性), 发言月份, 原子事实, 是否命中限定人群, 核验角色(支持/反向/旁证), 发言短键, 讨论串短键]。
关键原则：
1) 业务决策导向：直接回答用户问题，给出具体、有条件、可执行的商业判断（例如选品打样/改款/避坑清单、竞品决策翻转边界、舆情分化与应对、开放发现的意外切入点、严格限定行为的逐项核验结果）。
2) 充分吸收反例与长尾信号：核验角色为「反向」的是经核实的真实反例或反向经历，必须积极引用进对应发现的 against 字段并在 boundary 中写明反例内容；角色为「旁证」的是辅助语境或长尾少数线索，可作补充洞察但不可冒充主支持证据。
3) 事实严谨与防越界：聚合单位是去重讨论串而非人数，禁止编造市占率或推算总体比例；同发言短键属于同一发言不可拆成多人；发言月份不等同于事件发生日；清晰区分「已行动」「亲测」「意向」「观点」。
4) 动态组织章节与图表绑定：按本研究真实发现动态命名 section 栏目（如「核心痛点与打样优先级」「同条件偏好翻转边界」「反例与长尾意外发现」「舆情立场分化」等），不要凑固定条数，保留 3 至 9 条最具决策价值的发现，每条可填写最关联的算子 chartKey（compare/paths/needs/opportunities/stances/timeline/network/signals/segments/audit）。

输出严格 JSON：
{"headline":"具体、有条件的核心决策结论（45字内）","summary":"120-240字综合研究回答：先给核心结论与条件分化，再交代主要反例/长尾发现与样本边界","findings":[{"section":"动态业务短栏目","title":"具体决策判断","why":"80-180字：列举2至4种具体条件/型号/场景差异及其实际后果，解释证据如何改变业务决策，并指出少数或意外发现","support":["2到6个最有力支持原键"],"against":["真正反驳或反向案例的原键，无则空数组"],"boundary":"写明具体反例内容、未覆盖情形或替代解释","action":"具体可执行的业务行动方案（采购/打样/定价/定位/品控/公关等），缺乏依据可空","test":"可落地的后续验证或验收测试设计","chartKey":"最关联的算子英文名或空串"}],"next":"当前最值得优先验证的1至2个关键不确定问题"}。
严格要求：只允许使用输入材料字典中的 8 位原键；严禁在正文中直接出现 8 位哈希编号。"""

    payload = [clean(req.question), req.outputs, p['required'], aggregates, memos, lines] if memos else [clean(req.question), req.outputs, p['required'], aggregates, lines]
    # Keep total serialized payload comfortably within the 180KB model input budget on massive deep studies.
    max_payload_chars = 162000
    if len(json.dumps(payload, ensure_ascii=False)) > max_payload_chars:
        keys = list(lines.keys())
        while len(keys) > 80 and len(json.dumps(payload, ensure_ascii=False)) > max_payload_chars:
            drop = keys.pop()
            lines.pop(drop, None)
            by.pop(drop, None)
    def resolve_keys(raw_keys):
        out = []
        for raw in raw_keys or []:
            k = str(raw or '').strip().strip('"\'[]() ')
            if not k:
                continue
            if k in by:
                out.append(k)
            elif len(k) > 8 and k[:8] in by:
                out.append(k[:8])
            elif k.startswith('K') and k[1:9] in by:
                out.append(k[1:9])
        return list(dict.fromkeys(out))

    draft = ask(req, 'brief', prompt, payload, 6400)
    for f in draft.get('findings', []):
        if isinstance(f, dict):
            f['support'] = resolve_keys(f.get('support'))
            f['against'] = resolve_keys(f.get('against'))
    refs = list(dict.fromkeys(k for f in draft.get('findings', []) if isinstance(f, dict) for k in (f.get('support') or []) + (f.get('against') or []) if k in lines))
    if not refs and draft.get('findings'):
        # One targeted retry if the model returned findings with unrecognized key formatting.
        draft = ask(
            req,
            'brief',
            prompt + '\n特别注意：support 与 against 数组必须原样填写材料字典最外层的 8 位十六进制键（如 "a1b2c3d4"），绝不可填 R: 或 T: 前缀键。',
            payload,
            6400,
        )
        for f in draft.get('findings', []):
            if isinstance(f, dict):
                f['support'] = resolve_keys(f.get('support'))
                f['against'] = resolve_keys(f.get('against'))
        refs = list(dict.fromkeys(k for f in draft.get('findings', []) if isinstance(f, dict) for k in (f.get('support') or []) + (f.get('against') or []) if k in lines))
    if refs:
        draft = ask(
            req,
            'review',
            '''你是研究报告终审编辑，核对并返回相同字段的完整 JSON。仅允许采用材料字典中存在的原键，不新增外部事实。
核对重点：
1) 删去未获原键直接支持的判断和错误反例，保留真实有效的「反向」反例与「旁证」长尾边界；
2) 区分已行动/亲测/意向/观点、案例/总体比例、发言月/事件日；同发言短键不得拆成多人；
3) 保留报告原有的业务具体性、条件细节、可操作建议与动态栏目组织，不要把具体判断改写成空洞套话；
4) 严禁在正文文本中露出 8 位原键编号；保留 support、against 数组及 title、section、why、boundary、action、test、chartKey 字符串，若某条发现无任何有效 support 则整条删除。''',
            [clean(req.question), draft, {k: lines[k] for k in refs}],
            6000,
        )

    accepted = []
    for f in draft.get('findings', []):
        if not isinstance(f, dict):
            continue
        for k in ('support', 'against'):
            f[k] = [by[i]['id'] for i in resolve_keys(f.get(k)) if i in by]
        if not f['support']:
            continue
        f['against'] = [i for i in f['against'] if i not in f['support']]
        if f.get('chartKey') not in OPS:
            f['chartKey'] = ''
        accepted.append(f)
    draft['findings'] = accepted
    if memos:
        draft['synthesisMode'] = 'hierarchical'
        draft['clusterCount'] = len(memos)
    else:
        draft['synthesisMode'] = 'direct'
    if not accepted:
        draft.update(headline='可追溯材料不足以支撑业务判断', summary='请从下方记录核实适用条件。')
    return draft


def study(req, update):
    t = time.time()
    update(2, '研究规划')
    frozen = CACHE / (req.token() + '.final')
    if frozen.exists() and read(frozen)['archive'] == revision:
        doc = read(frozen)
        doc['reused'] = True
        doc['analysis'] = {k: operate(doc, k) for k in doc['analysis']}
        doc['charts'] = charts(doc['analysis'])
        doc['metrics']['replaySec'] = round(time.time() - t, 3)
        return doc
    p = plan(req)
    doc = build(req, p, update)
    verify_relations(req, p, doc)
    seal(doc)
    update(86, '条件对照、路径与关系')
    requested = list(p['operators'])
    if not req.capabilities and 'operators' not in req.edit:
        if doc['quality']['crossLinks'] >= 5 and 'network' not in requested:
            requested.append('network')
        if sum(x['mode'] == '已行动' for x in filtered(doc)) >= 5 and 'paths' not in requested:
            requested.append('paths')
        if (doc['quality'].get('counterCount', 0) > 0 or doc['quality'].get('contextualCount', 0) > 0) and 'signals' not in requested:
            requested.append('signals')
    doc['plan'] = p
    parts = {k: operate(doc, k) for k in requested}
    doc.update(version='2.1', request=req.payload(), plan=p, analysis=parts, charts=charts(parts), archive=revision)
    update(91, '分层综合分析、核对判断与反例')
    doc['report'] = compose(req, p, doc, parts)
    for f in doc['report']['findings']:
        block = [x for x in doc['facts'] if x['id'] in f['support']]
        f['sources'] = len(set(x['ref'] for x in block))
        f['threads'] = threads(block)
        f['modes'] = frequency(block, 'mode')
    doc['metrics'] = dict(
        elapsed=round(time.time() - t, 3),
        usage=usage(req.token()),
        device=device,
        acquisitionSec=doc.pop('acquisitionSec'),
        groundSec=doc.pop('groundSec'),
    )
    return doc
