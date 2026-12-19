"""Private stdio protocol. Raw corpus and supplier access stay outside the worker."""
from common import *

def compute(data):
    from operators import operate,Filter,charts
    arg=data["intent"]
    base=data.get("base")
    if data.get("operation"):
        op=data["operation"]
        result=operate(base,op,Filter.model_validate(data.get("filters") or {}))
        return dict(analysis={op:result},charts=charts({op:result}))
    from analysis21 import study,filtered,seal
    if base:
        parent='000000000001'
        job_path(parent).mkdir(exist_ok=True)
        save(job_path(parent)/'result.json',base)
    else:parent=None
    profile=arg['depth']
    local=arg.get('terms') or [arg['topic']]
    edit={'limits':{'anchors':arg.get('anchors',[]),'aliases':arg.get('aliases',[])}}
    if arg['modelPolicy']=='off' and not base:
        from local_focus import relevant
        cues = relevant(arg['question'])
        queries = [arg['question']] + [' '.join(local[:2]) + ' ' + cue[1] for cue in cues]
        edit.update(terms=local,subjects=local,queries=queries)
    req=Request(question=arg['question'],provider='deepseek' if arg['modelPolicy']=='approved' else 'local',
        depth=profile,strategy=arg['strategy'],parent=parent,capabilities=arg.get('operators',[]),
        start=arg['start'],end=arg['end'],communities=arg.get('communities',[]),budget=3,
        excerpts=arg['limit'],edit=edit)
    doc=study(req,lambda pct,msg:emit(op='progress',progress=pct,message=msg))
    valid=filtered(doc)
    admitted=filtered(doc,include_secondary=True)
    ev={r['ref']:r for r in doc['evidence']}
    by={x['id']:x for x in admitted}
    assert len(by)==len(admitted) and len(ev)==len(doc['evidence'])
    for x in admitted:
        r=ev[x['ref']]
        assert (r['body'] or r['title'])[x['at']:x['at']+len(x['quote'])]==x['quote']
    report=doc['report']
    for f in report['findings']:
        assert f['support'] and all(i in by for i in f['support']+f['against'])
    # The report may only make bounded claims. Keep failed checks visible.
    reasons=[]
    if any(x.get('missingAnchor') for x in doc['coverage']):reasons.append('指定型号及已确认别名未命中，事件和后续行为均未核实。请核对拼写和日期。')
    if not admitted or not report['findings']: reasons.append('当前样本只支持材料核查，未形成可引用结论')
    if any(x.get('origin')=='local' for x in valid):reasons.append('本地线索未经多事实核验')
    for body in [report['headline'],report['summary']]+[f['title']+' '+f['why'] for f in report['findings']]:
        if re.search('市占率|市场份额|绝大多数用户|必然导致|总体占比',body):
            reasons.append('存在需要进一步复核的总体外推或强因果判断')
            break
    if req.strategy=='extend' and base:
        prev={x['source'] for x in base['evidence']}
        now={x['source'] for x in doc['evidence']}
        doc['quality']['delta']=dict(added=len(now-prev),removed=len(prev-now),same=len(now&prev))
        reasons.append('增量候选尚未完成独立核验，不外推趋势')
    doc['quality']['warnings']=reasons
    doc['disposition']='partial' if reasons else 'approved'
    return doc

if __name__=='__main__':
    import faulthandler
    faulthandler.dump_traceback_later(45)
    sys.stdout=sys.stderr
    data=json.loads(sys.stdin.readline())
    import operators
    if not data.get('operation'):
        import analysis21
    faulthandler.cancel_dump_traceback_later()
    threading.Thread(target=listen,daemon=True).start()
    try:
        result=compute(data)
        emit(op='done',result=result)
    except Exception as e:
        import traceback
        traceback.print_exc()
        emit(op='failed',error=type(e).__name__)
    # Reader may be blocked on stdin until the parent closes the pipe.
    os._exit(0)
