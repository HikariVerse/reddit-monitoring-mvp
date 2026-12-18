from scope import *
from operators import *
from actions import apply_predicate
def validate_actions(req,p,doc):
    active=[f for f in filtered(doc) if f['mode']=='已行动' and not f.get('inherited')]
    if req.provider=='local' or req.strategy=='reuse':return
    if p['strict'] and not doc.get('predicate'):
        constraint=ask(req,'predicate','找出消费者本人针对商品已经完成的唯一必要交易行为。忽略用户对研究员的指令（列出、找出、整理、区分、生成等），忽略后续分析维度。返回 JSON {"verb":"必要的消费者行为，中文动词2到4字","past":"对应的一个英文消费行为过去式动词，单一词"}。不作语义拓展。',clean(req.question),160)
        doc['predicate']=constraint
        apply_predicate(doc)
        seal(doc)
        return
    audit={}
    for j in range(0,len(active),50):
        table={f['id'][:8]:[f["entity"],f["argument"],f["claim"],f["reason"],f["theme"],f["scene"]] for f in active[j:j+50]}
        prompt="""对已有中文抽取做独立动作审计。输入为问题、严格标志和字典[实体,核验摘要,抽取主张,抽取后果]。仅当已明确发生具体行动时保留。若严格限定“只列某行为”则只允许完全匹配的目标行为，排除相似操作（例如只要退货时排除单纯换货、保修换新、申请或退款意向，除非明确退回商品），目标品类、故障与操作对象必须明确对应，排除同主题的其他产品、假设、代办和结果不明的推断。排除仅观点、缺乏主体、行为方向不确定者。输出 {"verified":{"原键":["简短实际动作","直接报告的后果"]}}，每项不超过10字，动作尽量归并同义词，切换必须区分方向。不得凭目的推断后果，未说明用空串。不返回被排除键。"""
        o=ask(req,'actions',prompt,[clean(req.question),p['strict'],table],2400)
        if isinstance(o.get('verified'),dict):audit.update(o['verified'])
    for x in active:
        vals=audit.get(x['id'][:8])
        if not isinstance(vals,list) or len(vals)!=2 or not vals[0]:
            x.update(step='',effect='',mode='待核')
            if p['strict']:x['exclude']='非目标动作'
        else:x.update(step=str(vals[0]),effect=str(vals[1] or ''))
    seal(doc)
def compose(req,p,doc,parts):
    facts=filtered(doc)
    if not facts:return dict(headline='没有通过核验的材料',summary='当前范围内不足以回答此问题。不能推出目标事件不存在。',findings=[],next='请检查对象别名和归档覆盖。')
    if req.provider=='local':
        return dict(headline=p['title'],summary='本地索引按发言中的英文关键词聚合，每条选取一个代表词。月份标记发言时间，社区标记来源。线索未经语义核验，不能据此判断立场或实际行为。',findings=[],next='')
    if p['strict']:
        return dict(headline=f'仅保留 {threads(facts)} 个讨论串中的已完成行为',summary='按原话、动作短语与目标匹配逐项筛选。明确行为不代表已核验交易，退回与退款完成分别判断。',findings=[dict(title=x['argument'],why=x['claim'],section='动作核验',support=[x['id']],against=[],boundary='结果以同一发言明确交代的部分为限。',action=x['effect'] or '',test='') for x in facts],next='可从原文核对渠道、时间与后续处理。')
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
        lines[x['id'][:8]]=[x['object'],x['theme'],x['scene'],x['mode'],x['stance'],x['date'][:7],x['argument'],x.get('niche',False)]
    aggregates={k:[{a:v for a,v in r.items() if a in ['theme','scene','bucket','object','trigger','action','outcome','n','pro','con','first','base']} for r in part['rows'][:7]] for k,part in parts.items()}
    prompt="""商业研究负责人。基于偏向性抽取集给出中文决策简报，直接回答问题，以条件差异和可推翻的假设为核心。输入末项是材料字典，顺序为对象、属性、场景、性质、取向、发言月份、事实、限定人群线索是否存在。涉及具体群体优先选最后字段为真的记录。聚合为同格去重讨论串，不能外推比例、市占率或趋势。不可将同月不同说话者当同一个人，不能以发帖日断定事件日期。输出 {"headline":"具体、简洁、有条件的建议，40字内","summary":"100字内的研究回答和边界","findings":[{"section":"动态短栏目","title":"决策判断","why":"列举2至3种具体条件及其后果，解释证据如何改变业务决策","support":["材料原键"],"against":["真正反驳的原键"],"boundary":"写出反例内容或缺少反例及替代解释","action":"具体行动，缺乏依据可空","test":"验收或后续验证设计，空泛则省略"}],"next":"优先排查的一个不确定问题"}。每个判断只用2至4个最有力支持，单例明说。禁止在正文写编号、总体趋势、主因、最常见、市场表现等断言。按价值取舍，不凑固定项数，最多7个。对选品给具体采购、试用与验收条件，竞品说明决策何时翻转，舆情区别当事人叙述和观点，列出日期及真实对立论据。"""
    prompt+='标题和正文均只允许描述样本记录，统计无比较设计时禁止“导致、转向、放大、留人、决定、触发、流失、最主要”等强推断。对用户指定的动作逐个区分；若没有该动作的确证，直说未见，并把相关动作另列。'
    draft=ask(req,'brief',prompt,[clean(req.question),req.outputs,p['required'],aggregates,lines],4800)
    refs=list(dict.fromkeys(k for f in draft.get('findings',[]) for k in f.get('support',[])+f.get('against',[]) if k in lines))
    if refs:
        draft=ask(req,'review','''审稿并返回相同字段的完整 JSON。仅采用材料字典中的键，不增添判断。材料字段是对象、主题、场景、性质、取向、发言月份、原子事实、是否有目标人群标志。删去未直接支持的条目和错误反例。区分实际行为和意向、案例和趋势、月份和事件时间。修正过强措辞与对象错配。行动建议不是已发生事实，明确验证方法。面向业务人员，标题简洁，单个发现若无直接支持则整项删除。严格保留 support、against 数组和 title、section、why、boundary、action、test 字符串，不在正文中写编号。''',[clean(req.question),draft,{k:lines[k] for k in refs}],4600)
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
def refresh_strict(doc):
    if not doc.get('predicate'):return
    apply_predicate(doc)
    seal(doc)
    fs=filtered(doc)
    lookup={f['id']:f for f in fs}
    doc['report']=compose(Request(**doc['request']),doc['plan'],doc,{})
    for f in doc['report']['findings']:
        x=lookup[f['support'][0]]
        f.update(threads=1,modes={'已行动':1},section=x['witness'])
def study(req,update):
    t=time.time()
    update(2,'研究规划')
    frozen=CACHE/(req.token()+'.final')
    if frozen.exists() and read(frozen)['archive']==revision:
        doc=read(frozen)
        refresh_strict(doc)
        doc['reused']=True
        doc['analysis']={k:operate(doc,k) for k in doc['analysis']}
        doc['charts']=charts(doc['analysis'])
        doc['metrics']['replaySec']=round(time.time()-t,3)
        return doc
    p=plan(req)
    doc=build(req,p,update)
    validate_actions(req,p,doc)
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
        f['threads']=threads(block)
        f['modes']=frequency(block,'mode')
    doc['metrics']=dict(elapsed=round(time.time()-t,3),usage=usage(req.token()),device=device,acquisitionSec=doc.pop('acquisitionSec'),groundSec=doc.pop('groundSec'))
    return doc
