"""Conservative evidence admission uses task-derived phrases, not product rules."""
from graph import *
def contains(text,terms):
    return any(re.search(r'(?<![a-z0-9])'+re.escape(t.lower()).replace(r'\ ',r'[\s\-/]+')+r'(?![a-z0-9])',text.lower()) for t in terms if isinstance(t,str) and len(t.strip())>=2)
def gate(req,p,doc):
    if req.provider=='local' or not doc['facts'] or req.strategy=='reuse':
        return doc
    rule=ask(req,'admission','''生成检索后本地质量门槛JSON。返回 {"scope":["目标品类或事件的英文实体词、缩略语、品牌、型号、通用名称或关键部件（15到30个）"],"niche":["若问题限定人群或场景，给出可直接验证该限定的英文词或短语，无限定给空数组"],"completion":["若strict限定已执行行为，给出直接证明该特定行为已经发生的英文完成时或过去式连续关键词组，不要申请、意向、保修或相似动作；不限定则空数组"]}。niche与scope应是原始帖子会出现的词，不要通用虚词。''',[clean(req.question),p['strict'],p['subjects']],900)
    hints=ask(req,'lexical-scope','''只为本地文本过滤生成极短词元。输出 {"topic":["15个独立出现即可暗示研究品类/事件的英文单词、缩写、品牌、型号、社区名，允许常见复数，禁止通用歧义词"],"scene":["若限定特定人群或特定使用场景，给12个独立英文标志词，含动词和常见变形；否则空数组"],"done":["若严格限定行为只给已经完成特定动作的极短英文动词或搭配（不含任何品牌、人称、商品、占位符，不含相似动作），用过去时及明确办理完成的表达，禁止近义但不同的行为。否则空数组"]}。topic 与 scene 的每项只能是独立单词。''',[clean(req.question),p['strict']],580)
    names=rule.get('scope',[])+hints.get('topic',[])+[y for xs in p['aliases'].values() for y in xs]+p['subjects']
    rule['markers']=hints
    ev={x['ref']:x for x in doc['evidence']}
    primary=[]
    rejected=[]
    for x in doc['facts']:
        r=ev[x['ref']]
        own=excerpt(r)
        context=' '.join([r['title'],r['context'],r['sub'],own])
        direct=contains(own,names)
        supported=direct or contains(context,names)
        niche=not rule.get('niche') or contains(context,rule['niche']+hints.get('scene',[]))
        x.pop('exclude',None)
        x['match']='直接' if direct else '同串' if supported else '待核'
        x['niche']=niche
        if not supported:rejected.append([x['id'],'没有对象锚点']);continue
        if p['strict'] and (not contains(x['quote'],hints.get('done',[])) or x['mode']!='已行动'):
            # Preserve non-completed / counter-example passages for claims verification instead of silently erasing them.
            x['strictPending']=True
        if x.get('duplicateOf'):continue
        primary.append(x)
    excluded=dict(rejected)
    for x in doc['facts']:
        if x['id'] in excluded:x['exclude']=excluded[x['id']]
    doc['admission']=rule
    return doc
def seal(doc):
    valid=[x for x in doc['facts'] if not x.get('duplicateOf') and not x.get('exclude')]
    accepted={x['id'] for x in valid}
    doc['crosslinks']=[]
    groups=defaultdict(list)
    for f in valid:groups[f['object'],f['theme']].append(f)
    for (obj,theme),fs in groups.items():
        n=len(set(x['thread'] for x in fs))
        if n>1:doc['crosslinks'].append(dict(object=obj,theme=theme,threads=n,ids=[x['id'] for x in fs]))
    counter_cnt=sum(1 for x in doc['facts'] if not x.get('duplicateOf') and x.get('admission')=='counter')
    context_cnt=sum(1 for x in doc['facts'] if not x.get('duplicateOf') and x.get('admission')=='contextual')
    doc['quality'].update(retained=len(accepted),primaryCount=len(accepted),counterCount=counter_cnt,contextualCount=context_cnt,sources=len(set(x['ref'] for x in valid)),threads=len(set(x['thread'] for x in valid)),multiSource=sum(n>1 for n in Counter(x['ref'] for x in valid).values()),lowScoreThreads=len(set(x['thread'] for x in valid if x['score']<5)),crossLinks=len(doc['crosslinks']),gateRejected=sum('exclude' in f for f in doc['facts']),nicheThreads=len(set(x['thread'] for x in valid if x.get('niche'))))
    return doc
def build(req,p,update):
    file=CACHE/(key(['snapshot-local2' if req.provider=='local' else 'snapshot',req.token(),p,revision])+'.json')
    if file.exists():
        doc=read(file)
        doc['reused']=True
        return doc
    saved=CACHE/(req.token()+'.linked')
    if saved.exists():
        doc=seal(gate(req,p,read(saved)))
        doc['reused']=True
        save(file,doc)
        return doc
    raw,hit=acquire(req,p,update)
    kg=canonicalize(req,p,raw,update)
    if raw.get('inherited'):
        for x in raw['inherited']:
            x.pop('duplicateOf',None)
            x['inherited']=True
        kg['facts']=raw['inherited']+kg['facts']
        kg['generated']+=len(raw['inherited'])
    update(83,'匹配对象、复核近重复与单条多事实')
    linked=link(p,raw,kg)
    if raw.get('inherited'):
        for f in linked['facts']:
            if f.get('origin')=='local' and any(x.get('origin')!='local' for x in raw['inherited']):f['exclude']='增量线索待核验'
    doc=seal(gate(req,p,linked))
    doc['quality']['pending']=sum(f.get('origin')=='local' for f in doc['facts'])
    doc.update(acquisitionSec=raw['elapsed'],groundSec=kg['groundSec'],reused=hit)
    save(file,doc)
    return doc
