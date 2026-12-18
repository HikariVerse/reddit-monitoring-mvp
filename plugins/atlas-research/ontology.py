"""Task-specific dictionary induction and independent grounding of each relation."""
from extract import *
from itertools import islice
def repair(req,p,data):
    # Replay exactly the former chunk boundaries from the ledger, only when a
    # compact label carried the entire proposition instead of a separate claim.
    if req.provider!='deepseek' or req.strategy=='reuse':return
    pos=0
    known={x['id'] for x in data['facts']}
    for log in data['coverage']:
        part=data['evidence'][pos:pos+log['selected']]
        pos+=log['selected']
        if not log['rejects'].get('fields'):continue
        extra=0
        for j in range(0,len(part),16):
            fs,_=batch(req,p,part[j:j+16])
            for f in fs:
                if f['id'] not in known:
                    known.add(f['id']);data['facts'].append(f);extra+=1
        log['recovered']=extra
def lexicon(req,p,fs):
    cols=['subjects','aspects','conditions','actions']
    vocab={k:p.get(k,[]) for k in cols}
    unique={}
    for x in fs:
        unique.setdefault(x['aspect'],[x[k] for k in ['entity','aspect','condition','action']])
    sample=random.Random(71).sample(list(unique.values()),min(140,len(unique)))
    obj=ask(req,'concepts','''你做开放概念归纳。根据问题、初始维度、真实抽取中的[对象、属性主张、场景、动作]，生成本题精简的归并词汇表，要兼顾高频及意外少数信息。返回JSON {"subjects":["规范对象族或品牌"],"aspects":["中性属性或争议论题"],"conditions":["外部条件或人群场景"],"actions":["当事人已做动作"],"outcomes":["已报告的后果类别"],"aliases":{"对象族":["同一对象英文别名/下属型号"]}}。每个列表5-12项（subjects 1至8项），每个标签2-9字；禁止编号、斜杠、句子、其他、未说明。竞品分析首选独立品牌为对象族，型号保留为子实体，不要混合竞品，主体不含用户群。舆情任务用具体措施/组织/主张作为对象。条件不得混同观点，属性命题须能容纳相反立场。动作和后果分开。''',[clean(req.question),vocab,sample],1800)
    for k in cols+['outcomes']:
        obj[k]=list(dict.fromkeys(str(x).strip() for x in obj.get(k,[]) if str(x).strip()))[:16] or vocab.get(k,[])
    obj['aliases']={**p['aliases'],**obj.get('aliases',{})}
    return obj
from grounding import ground
def plain(x):
    if 'family' in x:return x
    return dict(x,family=x['entity'],theme=x['aspect'],scene=x['condition'],step=x['action'],effect='',argument=x['reason'] or x['claim'])
def canonicalize(req,p,data,update):
    before=time.time()
    file=CACHE/(key(['ground-v2',req.token(),p,revision,key(data['facts'])])+'.kg')
    if file.exists():return read(file)
    # Unknown and malformed replies are never sent twice.
    fs=data['facts']
    ev={x['ref']:x for x in data['evidence']}
    if not fs or req.provider=='local' or req.strategy=='reuse':
        return dict(facts=[plain(x) for x in fs],lexicon={'aliases':p.get('aliases',{})},generated=len(fs),rejected=[],groundSec=0)
    lex=lexicon(req,p,fs)
    groups=defaultdict(list)
    for f in fs:groups[f['ref']].append(f)
    chunks=[]
    rows=[]
    for group in groups.values():
        if sum(map(len,rows))+len(group)>10:chunks.append(rows);rows=[]
        rows.append(group)
    if rows:chunks.append(rows)
    articles=[]
    with ThreadPoolExecutor(SLOTS) as ex:
        for j,block in enumerate(ex.map(lambda part:ground(req,p,lex,ev,part),chunks)):
            articles+=block
            update(72+int(10*(j+1)/len(chunks)),f'核验与语义归并 {j+1}/{len(chunks)}')
    valid={x['id'] for x in articles}
    obj=dict(facts=articles,lexicon=lex,generated=len(fs),rejected=[x['id'] for x in fs if x['id'] not in valid],groundSec=round(time.time()-before,2))
    save(file,obj)
    return obj
