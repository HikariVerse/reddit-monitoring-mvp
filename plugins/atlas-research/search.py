from archive import *
def normalize(terms):
    out=[]
    for t in terms:
        for x in re.split(r'\s+OR\s+',t):
            tokens=[s for s in re.findall(r'\w+',x.lower()) if s not in {'and','for','to','or','the','a','on','in','with','from','of','vs'}]
            if not tokens:continue
            out.append(' '.join(tokens[:5]))
            large=[s for s in tokens if len(s)>=3]
            if len(large)>=2 and len(large)!=len(tokens):out.append(' '.join(large[:5]))
    return list(dict.fromkeys(out))[:15]
def spec(p,follow=None):
    terms=follow['terms'] if follow else p['terms']
    return dict(start=p['start'],end=p['end'],terms=normalize(terms),n=max(1,p['limits']['candidates']//(2 if follow else 1)))
