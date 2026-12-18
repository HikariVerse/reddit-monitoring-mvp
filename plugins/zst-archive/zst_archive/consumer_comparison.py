"""Discover distinguishing phrases, then challenge them on disjoint conversations.

Counts are binary at discussion level. This is exploratory robustness testing,
not a significance test. A comparison group is never described as 'satisfied'.
"""
from collections import defaultdict
from hashlib import sha256
import re
import numpy as np
from sklearn.feature_extraction.text import CountVectorizer,ENGLISH_STOP_WORDS

TARGET={
 'returns':{'returned','exchange'}, 'switch':{'switch'},'price':{'paid'},'buy':{'bought','paid'},
 'listing':{'intent','returned','problem'},'opportunity':{'workaround','switch','need'},
 'repair':{'failed','relapse'},'risk':{'problem','failed'},'issues':{'failed','problem','relapse'},
 'pulse':{'failed','relapse','problem','returned'},'market':{'bought','paid','switch'}}
NOISE=set('actually just really quite think feel make like got good great perfect best thing lot people years year day months bought buy new want need looking wish needed purchase got went getting going sure know use using used tried trying problem problems issue issues experience work works working didn doesn failed doesn don returned refund returning return sent bought paid spent finally switched switched went bought original went looking brand model want money time possible thought better worse best worst different having used going maybe instead recommend purchased ordered thanks pretty recently help find product price happy getting little said know say wanted tell things bit way purchased right com www http https reddit edit probably pretty having similar months week ago came item anyone know does need want wish willing great old think finally home days know advice weeks trying thanks recommend got love really year getting still new'.split())

def discover(study,events,task):
    if task not in TARGET:return None
    ids=defaultdict(list)
    for i in sorted(study.core):
        row=study.rows[i]
        if row.get('thread_id') and row['kind']=='comment':ids[row['thread_id']].append(i)
    outcome={study.rows[e['ids'][0]]['thread_id'] for e in events
        if e['kind'] in TARGET[task] and e.get('check')!='conflict' and study.rows[e['ids'][0]]['kind']=='comment'}
    first=sorted(ids,key=lambda k:sha256(str(k).encode()).digest())
    if len(first)<16:return None
    # Keep contributing authors out of the opposite split, including cross-posts.
    authors={k:{study.rows[i].get('author_key') for i in ids[k]}-{None,''} for k in first}
    train=first[::2]
    seen=set().union(*(authors[k] for k in train))
    test=[k for k in first[1::2] if not authors[k]&seen]
    keys=train+test
    pos=np.array([k in outcome for k in keys])
    discovery=np.arange(len(keys))<len(train)
    masks=[pos&discovery,~pos&discovery,pos&~discovery,~pos&~discovery]
    totals=[int(m.sum()) for m in masks]
    result=dict(totals=totals,removed=len(first)-len(keys),factors=[])
    if min(totals)<3:return result
    # Fit the vocabulary strictly on discovery documents; no test-set ranking.
    docs=[' '.join(study.rows[i]['text'][:2000] for i in ids[k]) for k in keys]
    vectorizer=CountVectorizer(binary=True,lowercase=True,token_pattern=r'(?u)\b[a-z][a-z0-9-]{2,25}\b|[\u4e00-\u9fff]{2,6}',
       min_df=2,ngram_range=(1,2),max_features=18000)
    try:vectorizer.fit(docs[:len(train)])
    except ValueError:return result
    matrix=vectorizer.transform(docs).tocsc()
    features=vectorizer.get_feature_names_out()
    counts=np.stack([np.asarray(matrix[m].sum(0)).ravel() for m in masks])
    a,b,c,d=totals
    delta=(counts[0]+1)/(a+2)-(counts[1]+1)/(b+2)
    ranking=delta*np.log1p(counts[0])
    hypotheses=[]
    used=set()
    for j in np.argsort(-ranking,kind='stable'):
        term=features[j]
        words=set(term.split())
        if len(hypotheses)>=12 or delta[j]<=0:break
        if counts[0,j]<2 or words&(NOISE|ENGLISH_STOP_WORDS|used):continue
        used.update(words)
        hypotheses.append(j)
    result['tested']=len(hypotheses)
    for j in hypotheses:
        x,y,u,v=map(int,counts[:,j])
        if u<2 or u/c<=v/d or x/a<=y/b:continue
        term=str(features[j])
        rx=re.compile(r'(?<![\w-])'+r'\s+'.join(map(re.escape,term.split()))+r'(?![\w-])',re.I)
        hits=[i for r in matrix[:,j].nonzero()[0] if pos[r] and not discovery[r] for i in ids[keys[r]] if rx.search(study.rows[i]['text'][:2000])]
        if len({study.rows[i]['thread_id'] for i in hits})<2:continue
        example=next((i for i in hits if any(i in e['ids'] and e['kind'] in TARGET[task] for e in events)),hits[0])
        text=study.rows[example]['text']
        offset=max(0,rx.search(text).start()-110)
        result['factors'].append(dict(term=term,counts=[x,y,u,v],quote=text[offset:offset+290],
          ref=study.evidence(hits,consumer_comparison=term),example=study.evidence([example],consumer_comparison_example=term)))
        if len(result['factors'])>=4:break
    return result
