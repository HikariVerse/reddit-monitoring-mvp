"""Link and audit the grounded knowledge. Aggregation uses representative sources."""
import unicodedata
from ontology import *
def norm(s):
    return re.sub(r'[\W_]+','',unicodedata.normalize('NFKC',s).casefold())
def signatures(t):
    return (set(re.findall(r'\d+(?:\.\d+)?',t)),bool(re.search(r"\b(no|never|not|can't|won't|didn't|cannot|don't)\b",t)))
def duplicates(ev):
    groups={}
    canon={}
    first=[]
    for r,x in ev.items():
        s=' '.join(excerpt(x).casefold().split())
        if s in canon:
            groups[r]=dict(of=canon[s],type='exact',similarity=1.0)
        else:
            canon[s]=r
            if len(s)>=65:first.append(r)
    if len(first)>1:
        texts=[excerpt(ev[i]).casefold() for i in first]
        tf=TfidfVectorizer(analyzer='char',ngram_range=(3,4),max_features=32000).fit_transform(texts)
        with gpu:v=vectors(['passage: '+s for s in texts])
        for start in range(0,len(first),256):
            sim=v[start:start+256]@v.T
            for local,j in zip(*np.where(sim>.963)):
                i=start+local
                if j>=i or first[j] in groups or first[i] in groups:continue
                cosine=float(tf[i].multiply(tf[j]).sum())
                if cosine<.78 or signatures(texts[i])!=signatures(texts[j]):continue
                groups[first[i]]=dict(of=first[j],type='near',similarity=round(float(sim[local,j]),4),lexical=round(cosine,4))
    return groups
def link(p,raw,kg):
    start=time.time()
    ev={r['ref']:r for r in raw['evidence']}
    vocab=kg['lexicon']
    alias=defaultdict(set)
    for source in [p.get('aliases',{}),vocab.get('aliases',{})]:
        for family,items in source.items():
            for name in [family,*items]:alias[norm(name)].add(family)
    subjects=p.get('subjects',[])
    canonical={}
    for a,opts in alias.items():
        hits=opts.intersection(subjects)
        if len(hits)==1:canonical[a]=next(iter(hits))
        elif len(opts)==1:canonical[a]=next(iter(opts))
    for name in subjects:canonical[norm(name)]=name
    def match(name):
        n=norm(name)
        if n in canonical:return canonical[n]
        hits={t for k,t in canonical.items() if len(k)>=4 and n.startswith(k)}
        return next(iter(hits)) if len(hits)==1 else name
    facts=[]
    known=defaultdict(set)
    for f in kg['facts']:
        row=ev[f['ref']]
        text=excerpt(row)
        if text[f['at']:f['at']+len(f['quote'])]!=f['quote']:raise ValueError('span mismatch')
        if f.get('proof') and f['proof'] not in f['quote']:
            if ' '.join(f['proof'].lower().split()) not in ' '.join(f['quote'].lower().split()):
                raise ValueError('key mismatch')
        family=match(f['family'])
        ent=match(f['entity'])
        if ent in subjects and family not in subjects:family=ent
        elif ent in subjects and family in subjects and family!=ent:
            family=ent
        known[family].add(f['entity'])
        def cat(t):return re.sub(r'[\s·]+','',t) if re.search('[一-龥]',t) else ' '.join(t.split())
        facts.append(dict(f,object=family,theme=cat(f['theme']),scene=cat(f['scene']),thread=row['thread'],source=row['source'],date=row['date'],sub=row['sub'],score=row['score'],round=row.get('round',0)))
    # Deduplicate AFTER span alignment so an ungrounded text cannot suppress a grounded record.
    refs={f['ref'] for f in facts}
    dup=duplicates({k:v for k,v in ev.items() if k in refs})
    links=defaultdict(list)
    for f in facts:
        if f['ref'] in dup:f['duplicateOf']=dup[f['ref']]['of']
        else:links[f['object'],f['theme']].append(f)
    cross=[dict(object=a,theme=b,threads=len(set(x['thread'] for x in block)),ids=[x['id'] for x in block]) for (a,b),block in links.items() if len(set(x['thread'] for x in block))>=2]
    valid=[f for f in facts if 'duplicateOf' not in f]
    stats=dict(evidence=len(ev),candidates=kg['generated'],excluded=len(kg['rejected']),verified=len(facts),duplicateSources=len(dup),retained=len(valid),sources=len(set(x['ref'] for x in valid)),threads=len(set(x['thread'] for x in valid)),multiSource=sum(n>1 for n in Counter(x['ref'] for x in valid).values()),lowScoreThreads=len(set(x['thread'] for x in valid if x['score']<5)),intentReclassified=sum(x['originalMode']=='已行动' and x['mode']!='已行动' for x in facts),crossLinks=len(cross))
    return dict(facts=facts,evidence=list(ev.values()),coverage=raw['coverage'],lexicon=vocab,aliases={a:sorted(b) for a,b in known.items()},duplicates=dup,crosslinks=cross,quality=stats,excluded=kg['rejected'],linkSec=round(time.time()-start,3))
