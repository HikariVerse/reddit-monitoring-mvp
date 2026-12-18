"""Review relations in one utterance. Secondary material stays accessible outside denominators."""
from collections import Counter,defaultdict
from concurrent.futures import ThreadPoolExecutor
import re

PROMPT="""你是独立核验员，复核同一发言内多条候选主张的关系。问题、核验规则、材料组。规则scope是研究对象边界，allOf是每条必须满足的条件数组。请先核对每项事实本身的实际对象，不能因出现在同一个标题、父评论、场所或讨论串就纳入邻近对象、其他产品、同品牌不同套餐。对象不是直接目标时标旁证。若问题要求区分多种状态，一条符合一种即可，不要求同时拥有相反经历。观点只证明有人如此表态。每组第一项是[日期,角色,标题,上文,本人正文]，第二项按键列出[对象,事实,性质,动作,后果,短引]。只用正文，主帖无正文才用标题。标题和上文只能消歧，不得借用别人的身份、动作或理由。通读同组材料，优先服从否定、更正、时间顺序及对象限定。逐个核对持有或使用、对象和子型号、场景、行为主体和方向、发生状态、动因与结果。仅偏好或先后发生不能证明动因。没有买过某版本却取消了另一版本，绝非取消该版本。区分建议、预期、他人经历、亲历。反向案例保留真实方向，不得合并。
输出 {"rows":{"原键":["支持或旁证或反向或待核","20字以内理由或缺失条件","直接佐证动作的本人连续英文原话含主语","直接佐证结果的连续原话",{"必要条件原键":"对应本人连续原话"}]}}。不涉动作、结果或缺失填空串。支持须原话直接支持该事实且满足所有必需项，必需项可以由同一发言的不同片段支撑。对象明确排除、事件否定或问题的反例标反向。仅相关、条件不足、尚未行动标旁证。错译、混淆对象或主体、代词歧义标待核。每个片段最多120字符，严禁拼接。"""

def denied_target(own,targets):
    # An action span can be genuine while the speaker explicitly disowns its claimed object.
    # Use the complete utterance. A conflicting correction calls for review, never auto-inversion.
    for clause in re.split(r'[.!?;\n]|\b(?:but|yet|however|instead)\b',own,flags=re.I):
        denied=re.search(r"\b(?:never|did(?:n['’]t| not)|haven['’]t|don['’]t|have not|do not)\s+(?:ever\s+)?(?:had|have|owned?|own|used?|bought|buy|purchase[d]?|subscribe[d]? to|signed up for|tried|try|switch(?:ed)? to|cancel(?:l?ed)?)\s+(.{1,100})",clause,re.I)
        if not denied:continue
        target=denied[1].casefold()
        for name in targets:
            if not isinstance(name,str):continue
            name=name.casefold().strip()
            if len(name)>=3 and re.search(r'(?<!\w)'+re.escape(name)+r'(?!\w)',target):return True
    return False

def ambiguous_action(f,action):
    # Check the object governed by the verb, not another product named later in the sentence.
    phrase=re.search(r"\b(?:cancel(?:l?ed)?|return(?:ed)?|refund(?:ed)?|sold|unsubscribed from|dropped|replaced|stopped using)\s+(?:my |our |the )?([^.,;!?]+)",action,re.I)
    if not phrase:return False
    target=re.split(r'\b(?:and|but|then|because|for|with|to|after|before|instead)\b',phrase[1],flags=re.I)[0].strip()
    names=set(re.findall('[a-z0-9]{3,}',(f.get('object','')+' '+f.get('entity','')).lower()))
    return bool(names and target and not names.intersection(re.findall('[a-z0-9]{3,}',target.lower())))

def classify(f,own,row,required):
    role,reason,action,result,slots=(row if isinstance(row,list) and len(row)==5 else ['待核','未取得完整核验回执','','',{}])
    if role not in ('支持','旁证','反向','待核'):role='待核'
    slots=slots if isinstance(slots,dict) else {}
    def span(v):return isinstance(v,str) and 2<=len(v.strip())<=160 and v in own
    proofs={k:slots[k] for k in required if span(slots.get(k))}
    missing=[k for k in required if k not in proofs]
    if role=='支持' and missing:role,reason='旁证','缺少 '+ '、'.join(missing)
    if f['mode']=='已行动':
        if role=='支持' and denied_target(own,[f.get('object'),*proofs.values()]):
            role,reason='待核','本人明确否认目标经历，核对具体版本与时间'
        completed=span(action) and re.search(r'\b(?:I|we|my|our)\b',action,re.I)
        if not completed or re.search(r"\b(if|might|would|never|not|haven.t|didn.t|don.t|won.t|plan to|intend to|going to|will|could)\b",action,re.I):
            f.update(step='',effect='',mode='待核')
            if role=='支持':role,reason='待核','本人完成动作缺少直接证据'
        elif role=='支持' and ambiguous_action(f,action):
            f.update(step='',effect='',mode='待核')
            role,reason='待核','动作直接对象与目标不一致，不能计入已行动'
        elif not span(result):f['effect']=''
    if role=='支持' and (f['mode']=='待核' or
       f['mode']=='意向' and re.search(r'已(?:经)?(?:完成|买|购|换|转|改用|退|取|停|续|支付|付费|订阅|卖|实施|使用)',f.get('argument',''))):
        role,reason='待核','意向或未核动作不能作为已完成事实'
    if f.get('exclude') and role=='支持':role,reason='待核',f['exclude']
    f['relation']=dict(role=role,reason=str(reason)[:80],slots=proofs,missing=missing,
                       action=action if span(action) else '',outcome=result if span(result) else '')
    if role!='支持':f['exclude']=role

def verify_relations(req,p,doc):
    from extract import window,ask,clean,SLOTS,excerpt
    if req.provider!='deepseek' or not doc['facts']:return
    ev={r['ref']:r for r in doc['evidence']}
    grouped=defaultdict(list)
    for f in doc['facts']:
        if not f.get('duplicateOf') and not f.get('inherited'):grouped[f['ref']].append(f)
    required=list(dict.fromkeys(p.get('must',[])))[:5]
    def verify(group):
        table=[]
        for ref,block in group:
            table.append([window(ev[ref]),{f['id']:[f['object'],f['argument'],f['mode'],f['step'],f['effect'],f['quote']] for f in block}])
        data=ask(req,'relations',PROMPT,[clean(req.question),{'scope':p['boundary'],'allOf':required,'strict':p['strict']},table],3600,[ev[r]['source'] for r,_ in group])
        rows=data.get('rows')
        for ref,block in group:
            for f in block:
                classify(f,excerpt(ev[ref]),rows.get(f['id']) if isinstance(rows,dict) else None,required)
    groups=list(grouped.items())
    with ThreadPoolExecutor(SLOTS) as ex:
        list(ex.map(verify,[groups[j:j+8] for j in range(0,len(groups),8)]))
    counts=Counter(f['relation']['role'] for f in doc['facts'] if f.get('relation') and not f.get('duplicateOf'))
    doc['quality']['relations']=dict(counts)
    doc['quality']['required']=required
