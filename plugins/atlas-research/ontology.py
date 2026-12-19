"""Task-specific dictionary induction and independent grounding of each relation."""
from extract import *


def repair(req, p, data):
    # Recover dropped facts from batches that had schema/field/quarantined drops using smaller sub-batches.
    if req.provider != 'deepseek' or req.strategy == 'reuse':
        return
    pos = 0
    known = {x['id'] for x in data['facts']}
    for log in data['coverage']:
        part = data['evidence'][pos:pos + log['selected']]
        pos += log['selected']
        rej = log.get('rejects') or {}
        if not (rej.get('fields') or rej.get('quarantined') or rej.get('schema')):
            continue
        extra = 0
        # Use smaller 8-item sub-batches for recovery so previously malformed/truncated batches succeed cleanly.
        step = 8 if rej.get('quarantined') else 16
        for j in range(0, len(part), step):
            chunk = part[j:j + step]
            # Only retry chunks that yielded very few facts (< 1 per 4 excerpts) or had field rejections.
            existing_refs = {x['ref'] for x in data['facts']}
            if rej.get('quarantined') and sum(1 for r in chunk if r['ref'] in existing_refs) >= len(chunk) // 2:
                continue
            try:
                fs, _ = batch(req, p, chunk)
            except Exception:
                continue
            for f in fs:
                if f['id'] not in known:
                    known.add(f['id'])
                    data['facts'].append(f)
                    extra += 1
        if extra:
            log['recovered'] = extra


def lexicon(req, p, fs):
    cols = ['subjects', 'aspects', 'conditions', 'actions']
    vocab = {k: p.get(k, []) for k in cols}
    freq = Counter(x['aspect'] for x in fs)
    unique = {}
    for x in fs:
        unique.setdefault(x['aspect'], [x[k] for k in ['entity', 'aspect', 'condition', 'action']])
    # Stratified sampling up to 260 unique aspects: top frequent + random long-tail minority aspects.
    ranked = sorted(unique.keys(), key=lambda a: -freq[a])
    if len(ranked) <= 260:
        picked_keys = ranked
    else:
        head = ranked[:150]
        tail = ranked[150:]
        picked_keys = head + random.Random(71).sample(tail, 110)
    sample = [unique[k] for k in picked_keys]
    obj = ask(
        req,
        'concepts',
        '''你做开放概念归纳。根据问题、初始维度、真实抽取中的[对象、属性主张、场景、动作]，生成本题精简且覆盖充分的归并词汇表，必须兼顾高频核心维度及意外少数/长尾发现。返回JSON {"subjects":["规范对象族或品牌"],"aspects":["中性属性或争议论题"],"conditions":["外部条件或人群场景"],"actions":["当事人已做动作"],"outcomes":["已报告的后果类别"],"aliases":{"对象族":["同一对象英文别名/下属型号"]}}。每个列表6-14项（subjects 1至10项），每个标签2-9字；禁止编号、斜杠、句子、其他、未说明。竞品分析首选独立品牌为对象族，型号保留为子实体，不要混合竞品，主体不含用户群。舆情任务用具体措施/组织/主张作为对象。条件不得混同观点，属性命题须能容纳相反立场。动作和后果分开。''',
        [clean(req.question), vocab, sample],
        2100,
    )
    for k in cols + ['outcomes']:
        obj[k] = list(dict.fromkeys(str(x).strip() for x in obj.get(k, []) if str(x).strip()))[:18] or vocab.get(k, [])
    obj['aliases'] = {**p['aliases'], **obj.get('aliases', {})}
    return obj


from grounding import ground


def plain(x):
    if 'family' in x:
        return x
    return dict(
        x,
        family=x['entity'],
        theme=x['aspect'],
        scene=x['condition'],
        step=x['action'],
        effect='',
        argument=x['reason'] or x['claim'],
    )


def canonicalize(req, p, data, update):
    before = time.time()
    file = CACHE / (key(['ground-v3', req.token(), p, revision, key(data['facts'])]) + '.kg')
    if file.exists():
        return read(file)
    repair(req, p, data)
    fs = data['facts']
    ev = {x['ref']: x for x in data['evidence']}
    if not fs or req.provider == 'local' or req.strategy == 'reuse':
        return dict(
            facts=[plain(x) for x in fs],
            lexicon={'aliases': p.get('aliases', {})},
            generated=len(fs),
            rejected=[],
            groundSec=0,
        )
    lex = lexicon(req, p, fs)
    groups = defaultdict(list)
    for f in fs:
        groups[f['ref']].append(f)
    chunks = []
    rows = []
    for group in groups.values():
        if rows and sum(map(len, rows)) + len(group) > 20:
            chunks.append(rows)
            rows = []
        rows.append(group)
    if rows:
        chunks.append(rows)
    articles = []
    with ThreadPoolExecutor(SLOTS) as ex:
        for j, block in enumerate(ex.map(lambda part: ground(req, p, lex, ev, part), chunks)):
            articles += block
            update(72 + int(10 * (j + 1) / max(1, len(chunks))), f'核验与语义归并 {j + 1}/{len(chunks)}')
    valid = {x['id'] for x in articles}
    obj = dict(
        facts=articles,
        lexicon=lex,
        generated=len(fs),
        rejected=[x['id'] for x in fs if x['id'] not in valid],
        groundSec=round(time.time() - before, 2),
    )
    save(file, obj)
    return obj
