from pathlib import Path
import hashlib,json,os,time,sqlite3,re,sys,tempfile
def read(f):return json.loads(f.read_text('utf8'))
def dump(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def key(x):return hashlib.sha256(dump(x).encode()).hexdigest()
DATA=Path(os.environ['ATLAS_DATA']).resolve()
CACHE=Path(os.environ['ATLAS_STORE'])
import duckdb,random,datetime
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict
root=DATA
months=sorted(p.parent.name for p in root.glob('*/manifest.json'))
cache=CACHE
cache.mkdir(exist_ok=True)
def shard(arg):
    path,terms=arg
    db=sqlite3.connect(path.resolve().as_uri()+'?mode=ro&immutable=1',uri=True)
    return [[x[0] for x in db.execute('select rowid from docs where docs match ?',(' AND '.join('"'+w+'"' for w in t),))] for t in terms]
def search(m,terms):
    tokens=[re.findall(r'\w+',str(t))[:5] for t in terms[:15]]
    tokens=[t for t in tokens if t]
    with ThreadPoolExecutor(4) as ex:
        groups=list(zip(*ex.map(shard,[(p,tokens) for p in sorted((root/m/'index').glob('*.sqlite'))])))
    sets=[set().union(*g) for g in groups]
    return sets
def date(t): return datetime.datetime.fromtimestamp(t,datetime.timezone.utc).date().isoformat()
revision=key([read(root/m/'manifest.json')['files'] for m in months])
def sample(sets,n):
    ordered={}
    rng=random.Random(2026)
    pools=[rng.sample(sorted(s),min(n,len(s))) for s in sets]
    for i in range(n):
        for pool in pools:
            if i<len(pool):ordered[pool[i]]=1
            if len(ordered)==n:return list(ordered)
    return list(ordered)
def fetch(plans,n=550):
    files=[cache/(key([p,n,months,revision])+'.json') for p in plans]
    todo=[i for i,f in enumerate(files) if not f.exists()]
    if not todo: return [json.loads(f.read_text('utf8')) for f in files]
    c=duckdb.connect(config={'threads':4,'memory_limit':'8GB'})
    output=defaultdict(list)
    for m in months:
        start=time.time()
        mapping=defaultdict(list)
        for i in todo:
            p=plans[i]
            if not p['start'][:7]<=m<=p['end'][:7]: continue
            sets=search(m,p['terms'])
            allids=set().union(*sets)
            if p.get('exclude_terms'):
                allids.difference_update(*search(m,p['exclude_terms']))
            ids=sample([s & allids for s in sets],p.get('n',n))
            for k in ids: mapping[k].append(i)
            output[i].append(dict(month=m,counts=list(map(len,sets)),hits=len(allids),sample=len(ids),rows=[]))
        print('FTS',m,len(mapping),round(time.time()-start,2),file=sys.stderr,flush=True)
        if not mapping: continue
        d=(root/m/'corpus').as_posix()
        c.execute('create or replace temp table ids as select unnest(?::uinteger[]) as k',[sorted(mapping)])
        posts={}
        for k,id,t,sub,score,title,body in c.execute(f"select doc_id,content_key,created_utc,community,score,title,body from '{d}/posts.parquet' join ids on doc_id=k").fetchall():
            post=dict(id=id,date=date(t),sub=sub,score=score,title=title,text=body,comments=[])
            posts[k]=post
            for i in mapping[k]:
                if plans[i]['start']<=post['date']<=plans[i]['end']: output[i][-1]['rows'].append(post)
        assert len(posts)==len(mapping)
        for k,id,parent,t,score,op,body in c.execute(f"select post_doc_id,comment_id,parent_key,created_utc,score,is_op,body from '{d}/comments.parquet' join ids on post_doc_id=k order by 1,4,2").fetchall():
            posts[k]['comments'].append(dict(id=id,parent=parent,date=date(t),score=score,op=op,text=body))
        print('read',m,round(time.time()-start,2),file=sys.stderr,flush=True)
    for i in todo:
        for group in output[i]: group['rows'].sort(key=lambda x:x['id'])
        files[i].write_text(dump(output[i]),'utf8')
    return [json.loads(f.read_text('utf8')) for f in files]

if __name__=='__main__':
    plans=json.load(sys.stdin)
    assert len(plans)==1 and 1<=plans[0]['n']<=1400
    print(dump(fetch(plans)))
