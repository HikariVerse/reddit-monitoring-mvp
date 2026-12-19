from scope import *
from operators import *
from claims import verify_relations
def verification_brief(p,facts):
    # Match the saved quotation, not the title, a neighbour or the whole thread.
    # These are sampling prompts, and never classified as actions or sentiment.
    checks=[
        (r'\b(returned|refund|replaced|switched|cancelled|canceled|stopped using)\b|退货|换成|退款|停用','退换与替代','先核对动作对象、时态和执行者，再判断是否需要更换供应商。','回访出现退换措辞的发言人，分开记录本人实际退换、建议他人退换和未完成申请。'),
        (r'\b(broke|broken|cracked|failed|leak\w*|damag\w*|wear|pain|issue\w*)\b|损坏|漏水|故障|疼痛','使用与故障','按原文记录的环境和时长安排样品复测。','用相同工况复测目标产品和对照样品，若无法复现，保留为个案。'),
        (r'\b(price|expensive|cost|afford|cheaper|worth|discount|budget)\b|价格|降价|预算|涨价','价格与预算','核对价格所对应的型号、币种和促销条件。','对同规格报价做两档付费意愿测试，同时记录未成交原因。'),
        (r'\b(versus|vs|unlike|prefer|better|worse|instead|compared)\b|相比|更好|不如','同条件比较','只对照相同用途下明确提到的两个对象。','控制用途、版本和价格后复测偏好，记录偏好反转的条件。'),
        (r'\b(wish|need|looking for|hope|want)\b|希望|需要|想要','需求措辞','先核对需求场景和现有替代办法。','用可操作原型验证用户是否愿意放弃现有办法，另记仅口头表示兴趣的情况。')]
    from local_focus import relevant,candidate_ok
    focused=relevant(p.get('decision',''))
    if focused:
        checks=[(pattern,label,action,'逐条打开例句，记录能确认和不能确认的条件。另查同一讨论串中的反例。')
                for _,_,pattern,label,action in focused]
    findings=[]
    missing=[]
    for pattern,label,action,test in checks:
        samples={}
        for f in facts:
            if f.get('origin')=='local' and re.search(pattern,f['quote'],re.I) and candidate_ok(label,f['quote'],p.get('decision','')):
                samples.setdefault(f['thread'],f)
        if not samples:
            missing.append(label)
            continue
        examples=list(samples.values())[:4]
        matched=list(dict.fromkeys(re.search(pattern,f['quote'],re.I).group(0).lower() for f in examples))
        findings.append(dict(section='核查线索',title=label+' · '+ ' / '.join(matched),
            why='所列原话含对应措辞。请逐条核对是否谈论目标对象及提问中的使用条件。',
            boundary='按不同讨论串列举例句，尚未判定立场或实际行为。不能把例句数量当作发生率。',
            support=[f['id'] for f in examples],against=[],action=action,test=test))
    if focused:
        summary='仅按原文措辞筛选出 '+str(len(findings))+' 个核查方向，尚不能据此判断实际行为或原因。'
        if missing:summary+='当前引文未匹配「'+'、'.join(missing)+'」，请在证据中心检索完整片段。'
        return dict(headline=p['title'],summary=summary,findings=findings,
                    next=findings[0]['action'] if findings else '请扩大样本或补充别名，再核对原文。')
    return dict(headline=p['title'],summary='本地精读按原话中的措辞整理待核查线索。请打开例句确认主体、情境和反例。' if findings else '当前样本仅建立了原文索引，未找到可归组的核查线索。',
        findings=sorted(findings,key=lambda f:-len(f['support']))[:4],next='先检查「'+findings[0]['title']+'」是否与目标对象直接相关。' if findings else '换用对象别名或扩展日期后再检索。')

def compose(req,p,doc,parts):
    facts=filtered(doc)
    if not facts:return dict(headline='没有通过核验的材料',summary='当前范围内不足以回答此问题。不能推出目标事件不存在。',findings=[],next='请检查对象别名和归档覆盖。')
    if req.provider=='local':
        return verification_brief(p,facts)
    lines={}
    # Per-theme diversity and rare-case retention precede compression.
    pools=group(facts,'theme','object','stance')
    ordered=[]
    for block in pools.values():
        block.sort(key=lambda f:(not f.get('niche'),not direct(f),not bool(f['scene']),-len(f['argument'])))
    for j in range(max(map(len,pools.values()))):
        ordered.extend(b[j] for b in pools.values() if j<len(b))
    for x in ordered[:170]:
        if len(dump(lines).encode("utf-16-le"))>38000:break
        lines[x['id'][:8]]=[x['object'],x['theme'],x['scene'],x['mode'],x['stance'],x['date'][:7],x['argument'],x.get('niche',False),x['ref'],x['thread'],x.get('relation',{}).get('slots',{})]
    aggregates={k:[{a:v for a,v in r.items() if a in ['theme','scene','bucket','object','trigger','action','outcome','n','pro','con','first','base']} for r in part['rows'][:7]] for k,part in parts.items()}
    prompt="""商业研究负责人。基于偏向性抽取集给出中文决策简报，直接回答问题，以条件差异和可推翻的假设为核心。输入末项是材料字典，顺序为对象、属性、场景、性质、取向、发言月份、事实、限定人群线索是否存在。涉及具体群体优先选最后字段为真的记录。聚合为同格去重讨论串，不能外推比例、市占率或趋势。不可将同月不同说话者当同一个人，不能以发帖日断定事件日期。输出 {"headline":"具体、简洁、有条件的建议，40字内","summary":"100字内的研究回答和边界","findings":[{"section":"动态短栏目","title":"决策判断","why":"列举2至3种具体条件及其后果，解释证据如何改变业务决策","support":["材料原键"],"against":["真正反驳的原键"],"boundary":"写出反例内容或缺少反例及替代解释","action":"具体行动，缺乏依据可空","test":"验收或后续验证设计，空泛则省略"}],"next":"优先排查的一个不确定问题"}。每个判断只用2至4个最有力支持，单例明说。禁止在正文写编号、总体趋势、主因、最常见、市场表现等断言。按价值取舍，不凑固定项数，最多7个。对选品给具体采购、试用与验收条件，竞品说明决策何时翻转，舆情区别当事人叙述和观点，列出日期及真实对立论据。"""
    prompt+='标题和正文均只允许描述样本记录，统计无比较设计时禁止“导致、转向、放大、留人、决定、触发、流失、最主要”等强推断。对用户指定的动作逐个区分；若没有该动作的确证，直说未见，并把相关动作另列。'
    prompt+='末尾三项为发言键、讨论串键及限定条件原话。同键为同一发言，禁止推断人数。标题与摘要不要写数词和统计值，计量由程序显示。不要引入与目标无关的产品、邻近品类、其他套餐的事实。标题与摘要只能复述已引用的结论。缺一方不得做强弱排序，不能用结果反推动因。'
    draft=ask(req,'brief',prompt,[clean(req.question),req.outputs,p['required'],aggregates,lines],4800)
    refs=list(dict.fromkeys(k for f in draft.get('findings',[]) for k in f.get('support',[])+f.get('against',[]) if k in lines))
    if refs:
        draft=ask(req,'review','''审稿并返回相同字段的完整 JSON。仅采用材料字典中的键，不增添判断。材料字段是对象、主题、场景、性质、取向、发言月份、原子事实、是否有目标人群标志。最后三项是发言键、串键和必要条件原话。标题摘要禁止写数量，所有统计交给程序。同键不能拆分成不同的人，禁止报告人数。核对标题、摘要、数字、建议与每项证据是否一致。删除错配方向、未经证明的原因和对比，重写越界标题。删去未直接支持的条目和错误反例。区分实际行为和意向、案例和趋势、月份和事件时间。修正过强措辞与对象错配。行动建议不是已发生事实，明确验证方法。面向业务人员，标题简洁，单个发现若无直接支持则整项删除。严格保留 support、against 数组和 title、section、why、boundary、action、test 字符串，不在正文中写编号。''',[clean(req.question),draft,{k:lines[k] for k in refs}],4600)
    by={x['id'][:8]:x for x in facts}
    accepted=[]
    for f in draft.get('findings',[]):
        for k in ('support','against'):
            f[k]=[by[i]['id'] for i in dict.fromkeys(f.get(k,[])) if i in refs]
        if not f['support']:continue
        f['against']=[i for i in f['against'] if i not in f['support']]
        accepted.append(f)
    draft['findings']=accepted
    if not accepted:draft.update(headline='可追溯材料不足以支撑业务判断',summary='请从下方记录核实适用条件。')
    return draft
def study(req,update):
    t=time.time()
    update(2,'研究规划')
    frozen=CACHE/(req.token()+'.final')
    if frozen.exists() and read(frozen)['archive']==revision:
        doc=read(frozen)
        doc['reused']=True
        doc['analysis']={k:operate(doc,k) for k in doc['analysis']}
        doc['charts']=charts(doc['analysis'])
        doc['metrics']['replaySec']=round(time.time()-t,3)
        return doc
    p=plan(req)
    doc=build(req,p,update)
    verify_relations(req,p,doc)
    seal(doc)
    update(86,'条件对照、路径与关系')
    requested=list(p['operators'])
    if not req.capabilities and 'operators' not in req.edit:
        if doc['quality']['crossLinks']>=5 and 'network' not in requested:requested.append('network')
        if sum(x['mode']=='已行动' for x in filtered(doc))>=9 and 'paths' not in requested:requested.append('paths')
    doc['plan']=p
    parts={k:operate(doc,k) for k in requested}
    doc.update(version='2.1',request=req.payload(),plan=p,analysis=parts,charts=charts(parts),archive=revision)
    update(91,'核对判断与反例')
    doc['report']=compose(req,p,doc,parts)
    for f in doc['report']['findings']:
        block=[x for x in doc['facts'] if x['id'] in f['support']]
        f['sources']=len(set(x['ref'] for x in block))
        f['threads']=threads(block)
        f['modes']=frequency(block,'mode')
    doc['metrics']=dict(elapsed=round(time.time()-t,3),usage=usage(req.token()),device=device,acquisitionSec=doc.pop('acquisitionSec'),groundSec=doc.pop('groundSec'))
    return doc
