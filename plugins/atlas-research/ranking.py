from archive import *
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.cluster import KMeans
from collections import Counter
from functools import lru_cache
try:
    if BACKEND!='auto':raise ImportError
    from semantic import embed,torch,device
except ImportError:
    from ort_backend import embed as ort
    torch=None
    device=BACKEND if BACKEND!='auto' else 'DmlExecutionProvider'
    def embed(texts):return ort(texts,provider=device)
def vectors(texts):
    path=CACHE/(key([texts,'v2',device])+'.npy')
    if not path.exists():np.save(path,embed(texts))
    return np.load(path)
def candidates(groups,p,phase):
    wanted={s.lower().removeprefix('r/') for s in p['limits']['communities']}
    rows={}
    anchors=set(re.findall(r'\w{3,}',' '.join(p['terms']+p['queries']).lower()))-set('and what are that users when why their the from have for how does with'.split())
    regex=re.compile(r'\b(?:'+'|'.join(map(re.escape,sorted(anchors)))+r')\b',re.I)
    for g in groups:
        for post in g['rows']:
            if wanted and post['sub'].lower() not in wanted:continue
            items=[post]+post['comments']
            by={x['id']:x for x in items}
            for x in items:
                if x!=post and os.getenv('ATLAS_COMMENTS')=='0':continue
                if not p['start']<=x['date']<=p['end']:continue
                title=clean(post['title'])[:130]
                txt=clean(x['text'])
                if x!=post and len(txt)<22:continue
                pos=[m.start() for m in regex.finditer(txt)][:60] if len(txt)>450 else []
                best=max(pos or [0],key=lambda h:sum(h-85<=k<h+365 for k in pos))
                start=max(0,min(len(txt)-450,best-85))
                parent=by.get(x.get('parent'))
                ctx=clean(parent['text'])[:125] if parent and parent!=post else ''
                ref=key(x['id'])[:10]
                if not title and not txt:continue
                rows[ref]=dict(ref=ref,timestamp=x.get('timestamp'),source=x['id'],thread=post.get('thread') or post['id'],parent=x.get('parent'),date=x['date'],sub=post['sub'],role=x.get('role') or ('主帖' if x==post else '楼主回复' if x['op'] else '评论'),score=x['score'],title=title,context=ctx,body=txt[start:start+450],offset=start,phase=phase)
    return rows
def choose(rows,qs,n,seen,counts):
    vals=[r for r in rows.values() if r['ref'] not in seen and counts[r['thread']]<3]
    if not vals:return []
    texts=[r['title']+' '+r['body'] for r in vals]
    m=TfidfVectorizer(sublinear_tf=True,ngram_range=(1,2),max_features=60000).fit_transform(texts+qs)
    lex=(m[:-len(qs)]@m[-len(qs):].T).toarray()
    # Keep an independent coverage stratum when the discussion has very long threads.
    cap=max(240,min(2400,n*3))
    if len(vals)>cap:
        top=(-lex.max(1)).argsort(kind='stable')
        rng=np.random.default_rng(71)
        k=cap*4//5
        idx=np.r_[top[:k],rng.choice(top[k:],cap-k,replace=False)]
        vals=[vals[i] for i in idx]
        texts=[texts[i] for i in idx]
        lex=lex[idx]
    emb=vectors(['passage: '+x for x in texts])
    sim=emb@vectors(['query: '+q for q in qs]).T
    def rr(x):return 1/(35+(-x).argsort(axis=0).argsort(axis=0))
    scores=rr(lex)+1.6*rr(sim)
    order=(-scores.max(1)).argsort()
    pool=order[:max(n*3,60)]
    clusters=KMeans(n_clusters=min(18,max(1,len(pool)//15)),n_init=2,random_state=12).fit_predict(emb[pool])
    selected=[]
    def pick(indices,k,via,limit):
        if k<=0:return
        for i in indices:
            r=vals[i]
            if len(selected)>=n:return
            h=key(re.sub(r'\s+',' ',(r['body'] or r['title']).lower()))
            if h in seen or counts[r['thread']]>=limit:continue
            seen.update([r['ref'],h])
            counts[r['thread']]+=1
            selected.append(dict(r,via=via,similarity=round(float(sim[i].max()),4)))
            k-=1
            if not k:break
    pick(order,int(.4*n),'混合',1)
    for col in scores.T:pick((-col).argsort(),max(1,int(.24*n/len(qs))),'追问' if len(selected) and selected[0]['phase']>1 else '分问题',2)
    pick([i for i in pool if vals[i]['score']<5],n//10,'低分',2)
    for k in sorted(set(clusters),key=lambda k:int(sum(clusters==k))):
        pick(pool[clusters==k],max(1,n//75),'语义簇',2)
    pick(order,n,'补充上下文',3)
    return selected
def packet(r):
    fields=[r['title'],r['context'],r['body']]
    if sum(map(len,fields))>710:raise ValueError('片段过长')
    return [r['date'],r['role'],*fields]
def excerpt(r):return r['body'] or r['title']
