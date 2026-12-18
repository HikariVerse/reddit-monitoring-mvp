# Local-only regression against the locked V2.1 suite.
from pathlib import Path
import os,sys,json
A=Path(os.getenv('ATLAS_MODEL','D:/reddit-data/AtlasLab/v2.1'))
ROOT=Path(os.getenv('ATLAS_AUDIT','D:/reddit-data/SiftAtlasAudit'))
os.environ['ATLAS_STORE']=str(Path('output/atlas/replay').resolve())
from copy import deepcopy
for name in ['operators.py','contract.py']:
    assert (A/name).read_bytes()==(ROOT/'proof'/name).read_bytes()
assert (A/'operators.py').read_text('utf8').strip()==Path('plugins/atlas-research/operators.py').read_text('utf8').strip()
sys.path.insert(0,str(Path.cwd()/'plugins/atlas-research'))
sys.path.append(str(ROOT/'proof'))
from operators import operate,Filter,OPS,charts
from contract import Analysis
out=[]
paths=[A/'workspace/jobs'/i/'result.json' for i in json.loads((A/'ids.json').read_text('utf8'))]
paths+=list((ROOT/'proof/workspace/jobs').glob('*/result.json'))
assert len(paths)==11 and len(OPS)==10
def keys(rows,k):return {f[k] for f in rows}
def validate(r,eligible):
    assert len(set(r['refs']))==len(r['refs'])
    rows=[eligible[x] for x in r['refs']]
    assert len(keys(rows,'thread'))==r['n']>0
    pos=keys([f for f in rows if f['stance']=='支持'],'thread')
    neg=keys([f for f in rows if f['stance']=='质疑'],'thread')
    assert (len(pos),len(neg),len(pos&neg))==(r['pro'],r['con'],r['both'])
    assert r['first']==len(keys([f for f in rows if f['mode'] in ('已行动','亲测')],'thread'))
    assert r['acted']==len(keys([f for f in rows if f['mode']=='已行动'],'thread'))
    assert r.get('base',r['n'])>=r['n']
    assert not set(r.get('counter',[]))-eligible.keys()
    for arg in r.get('positions',{}).values():
        assert set(arg['refs'])<=set(r['refs'])
for p in paths:
    d=json.loads(p.read_text('utf8'))
    fs=[f for f in d['facts'] if not f.get('exclude') and not f.get('duplicateOf')]
    direct=[f for f in fs if f['match']=='直接']
    personal=[f for f in fs if f['mode'] in ('亲测','已行动')]
    outrow={'id':d['id'],'retained':len(fs),'direct':len(direct),'experienced':len(personal),
            'directOnly':len(keys(direct,'id')-keys(personal,'id')),'experienceOnly':len(keys(personal,'id')-keys(direct,'id')),'checks':[]}
    for label,selection,filters in [('all',fs,{}),('direct',direct,{'direct':True}),('experienced',personal,{'modes':['亲测','已行动']})]:
        eligible={f['id']:f for f in selection}
        work={'plan':d['plan'],'facts':deepcopy(d['facts'])}
        for name in OPS:
            result=operate(work,name,Filter(**filters))
            Analysis.model_validate(result)
            assert result['unit']=='thread' and result['denominator']==len(keys(selection,'thread'))
            for r in result['rows']:validate(r,eligible)
            for pair in result['pairs']:
                for side in pair['sides']:validate(side,eligible)
                left,right=([eligible[k] for k in side['refs']] for side in pair['sides'])
                assert set(pair['refs'])==keys(left+right,'id')
                assert len(keys(left,'thread')&keys(right,'thread'))==pair['n']
                assert len(keys(left,'ref')&keys(right,'ref'))==pair['sameSource']
            outrow['checks'].append(dict(op=name,filter=label,den=result['denominator'],rows=len(result['rows']),pairs=len(result['pairs']),charts=len(charts({name:result}))))
    out.append(outrow)
totals={k:sum(d[k] for d in out) for k in ['retained','direct','experienced','directOnly','experienceOnly']}
seq=[c for d in out for c in d['checks']]
totals.update(calls=len(seq),empty=sum(not r['rows'] for r in seq),**{k:sum(c[k] for c in seq) for k in ['rows','pairs','charts']})
result=dict(totals=totals,runs=out)
assert result==json.loads((ROOT/'replay.json').read_text('utf8'))
Path('output/atlas/replay.json').write_text(json.dumps(result),'utf8')
print(totals)
