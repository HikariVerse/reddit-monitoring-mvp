"""Multi-claim extraction. Ground spans before any rollup."""
from ranking import *
from search import spec
from difflib import SequenceMatcher
from threading import Lock
gpu=Lock()
inflight=threading.BoundedSemaphore(SLOTS)
MODES=['已行动','亲测','意向','观点','转述','提问']
STANCES=['支持','质疑','权衡','中性']
def window(r):
    data=[clean(x) for x in packet(r)]
    # A validated ISO day is metadata, not a telephone number.
    data[0]=datetime.date.fromisoformat(r['date']).isoformat()
    if len(''.join(data[2:]))>710:raise ValueError('片段过长')
    return data
def batch(req,p,rows):
    payload={str(i):window(x) for i,x in enumerate(rows)}
    anchors={k:p[k] for k in ['subjects','conditions','aspects','actions','required','strict']}
    prompt="""日期与授权语料范围已在本地校验，不要求单条发言证明月份、社区或全局统计条件。只对单条陈述做语境化开放抽取。输入为问题、参考词及逐条记录，记录格式[日期,角色,主帖标题,父评论,本人正文]。只提取明确与研究对象相关的事实或有论据的立场。跳过广告、无关、词义错配、泛问、假设中虚构经历和指代不清材料。评论中的标题和父评论只可补上下文，不代表本人。每条可提取0到4个互不重叠的独立事实，尤其不要漏掉同一条里不同对象、条件、属性、应对动作、长尾意外体验及反向结果。每个事实配不同的连续精确原话。输出 {"facts":[["编号","具体对象或型号","属性或命题","场景","行为或主张","结果或理由","性质","取向","已做动作类别","连续英文原话"]]}。属性和场景尽量复用参考词，未覆盖时大胆用新词记录长尾新发现，中文简短，每个标签不超过9字；场景没有交代填空字符串。保留品牌和型号。行为或主张、结果或理由分开用中文具体概述，各不超过30字，结果未知留空。性质只选 已行动/亲测/意向/观点/转述/提问：已行动要求第一人称明确已实施的具体行为，亲测仅指本人体验，想做、建议、将来、如果绝非已行动。已做动作类别只对已行动填一个短动词，其他留空。取向针对本行对象或主张选 支持/质疑/权衡/中性，非泛情绪。每行原话必须从本人正文逐字复制连续5至20个词（正文为空主帖可用标题），要能证明该事实，禁改写和省略。保留明确反例、否定、继续维持原方案及意向并准确区分，不能因为严格限定而删除反例。材料不足返回空数组。"""
    with inflight:
        data=ask(req,'extract',prompt,[clean(req.question),anchors,payload],6000,[x['source'] for x in rows])
    out=[]
    rejected=Counter()
    if data.get('quarantined'):rejected['quarantined']=len(rows)
    seen=set()
    for line in data.get('facts',[]):
        if not isinstance(line,list) or len(line)!=10 or str(line[0]) not in payload:
            rejected['schema']+=1;continue
        r=rows[int(line[0])]
        fields=[str(x or '').strip() for x in line[1:]]
        obj,facet,context,claim,basis,mode,stance,action,quote=fields
        if not claim and facet:claim=facet
        quote=quote.strip('“”" ')
        text=excerpt(r)
        start=text.find(quote)
        if start<0:
            # Tolerate minor whitespace differences while anchoring strictly back to exact verbatim slice in text.
            words=[w for w in quote.split() if w]
            if len(words)>=3:
                pat=r'\s+'.join(re.escape(w) for w in words)
                m=re.search(pat,text)
                if m:
                    start=m.start()
                    quote=text[m.start():m.end()]
        if start<0 or len(quote)<8 or len(quote)>280:
            rejected['span']+=1;continue
        if mode not in MODES or stance not in STANCES or not all([obj,claim,facet]):
            rejected['fields']+=1;continue
        sig=(r['ref'],start,len(quote))
        if sig in seen:rejected['repeat']+=1;continue
        seen.add(sig)
        original=mode
        if mode=='已行动' and re.search(r"\b(?:i(?:'d| would| might| plan| want| am going| intend| will|'ll| was thinking)|if i|should i|i'm considering|i haven.t|i never)\b",quote,re.I) and not re.search(r'\b(?:but|already|ended up|finally)\b',quote,re.I):
            mode='意向'
        if mode=='已行动' and (not action or not re.search(r"\b(i|me|my|our|we|us|mine)\b",text,re.I)):
            mode='待核'
        if mode!='已行动':action=''
        out.append(dict(id=key(sig)[:14],ref=r['ref'],entity=obj,aspect=facet,condition=context,claim=claim,reason=basis,mode=mode,originalMode=original,stance=stance,action=action,quote=quote,at=start,origin='2.1'))
    return out,rejected
def extract(req,p,rows,tick):
    with ThreadPoolExecutor(SLOTS) as ex:
        chunks=[rows[i:i+16] for i in range(0,len(rows),16)]
        facts=[]
        rejects=Counter()
        for n,(fs,rs) in enumerate(ex.map(lambda b:batch(req,p,b),chunks)):
            facts+=fs
            rejects.update(rs)
            tick(n+1,len(chunks))
        return facts,dict(rejects)
def followup(req,p,facts):
    # Stratified sample across themes, objects, and stances (including counter-examples & minority signals)
    buckets=defaultdict(list)
    for f in facts:
        buckets[(f.get('aspect',''),f.get('stance',''))].append(f)
    sample=[]
    for b in buckets.values():
        sample.append(b[0])
    for b in buckets.values():
        sample.extend(b[1:3])
    sample=sample[:160]
    return ask(req,'challenge','''从研究问题和已抽取事实里找值得验证的矛盾、被遗漏的使用场景、竞品替代方案或长尾反例，形成能带来新信息增量与视角互补的反证或开放补充检索。返回 {"question":"具体待验假设或待补发现方向","terms":["3到5个新英文检索短式，每式含对象英文常用名/别名及增量场景词共2-3词"],"queries":["3到4个完整英文语义反证或长尾探索问句"],"continue":true}。若明显无新信息增量才可为false。''',[clean(req.question),[[x[k] for k in ['entity','condition','aspect','claim','reason','mode','stance']] for x in sample]],850)
def local_leads(rows,p):
    """Index verbatim repeated terms. No claim, stance or action inference."""
    from local_focus import relevant, quote_start
    cues=relevant(p.get("decision",""))
    documents=[excerpt(r) for r in rows]
    vec=TfidfVectorizer(stop_words='english',ngram_range=(1,2),min_df=2,sublinear_tf=True,token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z0-9]{2,}\b")
    try:
        matrix=vec.fit_transform(documents)
        terms=vec.get_feature_names_out()
    except ValueError:
        matrix=None
    out=[]
    for i,(r,text) in enumerate(zip(rows,documents)):
        if not text.strip():continue
        term=''
        if matrix is not None:
            row=matrix[i]
            for j in row.indices[row.data.argsort()[::-1]]:
                t=str(terms[j])
                if t in text.lower() and t not in p['terms']:
                    term=t
                    break
        start=quote_start(text,term,cues)
        quote=text[start:start+190]
        out.append(dict(id=key([r['ref'],'local'])[:14],ref=r['ref'],entity=r['sub'],aspect=term or '单条线索',condition=r['date'][:7],claim=quote,reason='',mode='待核',originalMode='待核',action='',stance='中性',quote=quote,at=start,origin='local'))
    return out
def legacy(old):
    if not old:return [],[]
    if old['version']=='2.1':return old['evidence'],old['facts']
    fs=[]
    for x in old['knowledge']:
        fs.append(dict(id=key([x['ref'],x['at'],len(x['quote'])])[:14],ref=x['ref'],entity=x['entity'],aspect=x['aspect'],condition='',claim=x['relation'],reason=x['outcome'],mode='亲测' if x['mode']=='亲历' else x['mode'],originalMode=x['mode'],stance='中性',action='',quote=x['quote'],at=x['at'],origin='2.0'))
    return old['evidence'],fs
def learn(req,p,update):
    start=time.time()
    limits=p['limits']
    selected=[]
    facts=[]
    seen=set()
    counts=Counter()
    old=existing(req)
    original,prev=legacy(old)
    original_ids={r['source'] for r in original}
    def within(r):
        return p['start']<=r['date']<=p['end'] and (not req.communities or r['sub'].casefold() in {s.casefold().removeprefix('r/') for s in req.communities})
    first=[dict(r,phase=0,round=0,via='V2 复用') for r in original if within(r)] if req.strategy!='fresh' else []
    qty=limits['excerpts']
    if req.strategy=='reuse':
        by={x['ref']:x for x in first}
        terms=req.edit.get('filter','').strip().lower().split()
        kept=[x for x in prev if x['ref'] in by and (not terms or any(t in dump(x).lower() for t in terms))]
        refs=list(dict.fromkeys(x['ref'] for x in kept))[:qty if req.excerpts else len(by)]
        return dict(evidence=[by[r] for r in refs],facts=[x for x in kept if x['ref'] in refs],coverage=[],baseCount=len(original),elapsed=round(time.time()-start,2))
    incremental=req.parent and req.strategy=='extend'
    if not incremental:first=first[:qty]
    for r in first:
        counts[r['thread']]+=1
        seen.update([r['ref'],key(re.sub(r'\s+',' ',excerpt(r).lower()))])
    log=[]
    if incremental:
        keep={r['ref'] for r in first}
        selected=first
        first=[]
        qty+=len(selected)
        log.append(dict(round=0,selected=len(selected),fromBase=len(selected),facts=sum(f['ref'] in keep for f in prev),rejects={},stop='父任务复用，不重复抽取'))
    pool={}
    follow=None
    steps=1 if req.strategy=='enrich' or req.provider=='local' else limits['rounds']
    if req.provider=='local' and req.strategy=='enrich':raise ValueError('多事实抽取需要 deepseek，本地复用请选择 reuse')
    for rnd in range(1,steps+1):
        t=time.time()
        query=spec(p,follow)
        anchors=limits.get('anchors',[])
        user_aliases=limits.get('aliases',[])
        if anchors and rnd==1:
            # Verify whether a specific model/SKU anchor actually exists in the archive,
            # while NEVER wiping out LLM-planned semantic/open-discovery terms once verified.
            anchor_terms=list(dict.fromkeys(anchors+user_aliases))
            if req.provider=='local':
                query['terms']=anchor_terms
            else:
                query['terms']=list(dict.fromkeys(anchor_terms+query['terms']))[:15]
        elif anchors and follow:
            # Keep follow-up challenge terms intact! Only append anchors if room allows.
            query['terms']=list(dict.fromkeys(query['terms']+anchors))[:15]
        if incremental:
            query['start']=(datetime.date.fromisoformat(old['plan']['end'])+datetime.timedelta(days=1)).isoformat()
        update(6+int(65*(rnd-1)/steps),f'第 {rnd} 轮 · 检索与去重')
        groups=[]
        fresh=first[:] if rnd==1 else []
        oldsize=len(pool)
        if req.strategy!='enrich' and len(fresh)+len(selected)<qty:
            groups=fetch([query])[0]
            new=candidates(groups,dict(p,start=query['start']),rnd)
            if anchors and rnd==1:
                def normalized(s):return re.sub('[^a-z0-9]','',s.lower())
                anchor_keys=[normalized(t) for t in (anchors+user_aliases) if normalized(t)]
                anchored={k:r for k,r in new.items() if any(x in normalized(r['title']+' '+r['context']+' '+r['body']) for x in anchor_keys)}
                if not anchored and not pool:
                    log.append(dict(round=rnd,terms=anchors+user_aliases,months=[{k:v for k,v in g.items() if k!='rows'} for g in groups],missingAnchor=True,stop='指定型号及别名在归档中未核实，未发送正文',facts=0,selected=0,rejects={}))
                    break
                # Keep all anchored matches plus broader open-context candidates (for comparative/long-tail context)
                new=anchored if req.provider=='local' else {**new,**anchored}
            pool.update({k:v for k,v in new.items() if k not in pool})
        mid=time.time()
        n=qty-len(selected)-len(fresh)
        if rnd<steps:n=int(n*(.62 if rnd==1 else .65))
        if n and pool:
            with gpu:extra=choose(pool,(follow or p)['queries'],n,seen,counts)
            for r in extra:r['round']=rnd
            fresh+=extra
        ranked=time.time()
        if req.provider=='deepseek':
            block,rejected=extract(req,p,fresh,lambda i,k:update(7+int(63*(rnd-1+i/k)/steps),f'第 {rnd} 轮 · 原文对齐 {i}/{k}'))
        else:
            block=local_leads(fresh,p)
            rejected={}
        inc=len(set(x['aspect'] for x in block)-set(x['aspect'] for x in facts))
        rec=dict(round=rnd,terms=query['terms'] if groups else [],months=[{k:v for k,v in g.items() if k!='rows'} for g in groups],candidateDelta=len(pool)-oldsize,selected=len(fresh),fromBase=sum(r['source'] in original_ids for r in fresh),revisited=sum(0<r['phase']<rnd for r in fresh),facts=len(block),rejects=rejected,newLabels=inc,readSec=round(mid-t,3),rankSec=round(ranked-mid,3),extractSec=round(time.time()-ranked,3))
        log.append(rec)
        selected+=fresh
        facts+=block
        if rnd==steps or len(selected)>=qty:rec['stop']='材料或计算上限';break
        if not block or inc<max(2,len(fresh)*.025):rec['stop']='可核查增量不足';break
        follow=followup(req,p,block if len(facts)<=160 else facts)
        rec['follow']=follow
        if not follow.get('continue') or not follow.get('queries') or not follow.get('terms'):rec['stop']='暂无可检验追问';break
    return dict(evidence=selected,facts=facts,coverage=log,baseCount=len(original),inherited=[x for x in prev if x['ref'] in keep and not x.get('exclude')] if incremental else [],elapsed=round(time.time()-start,2))
def acquire(req,p,update):
    from filelock import FileLock
    path=CACHE/(key([req.token(),revision,p,'facts21'])+'.study')
    with FileLock(str(path)+'.lock',timeout=req.seconds):
        if path.exists():return read(path),True
        data=learn(req,p,update)
        save(path,data)
        return data,False
