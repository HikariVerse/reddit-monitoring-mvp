"""Pure, composable business operators. Unit: distinct archived threads, never people."""
from common import *
from itertools import combinations
class Filter(Strict):
    text:str=''
    objects:list[str]=[]
    themes:list[str]=[]
    scenes:list[str]=[]
    modes:list[str]=[]
    stances:list[str]=[]
    communities:list[str]=[]
    start:datetime.date|None=None
    end:datetime.date|None=None
    direct:bool=False
    niche:bool=False
    min_threads:int=Field(1,ge=1)
    @model_validator(mode='after')
    def dates(self):
        if self.start and self.end and self.start>self.end:raise ValueError('invalid dates')
        return self
def filtered(doc,scope=None,include_secondary=False):
    s=scope or Filter()
    result=[]
    for f in doc['facts']:
        if f.get('duplicateOf'):continue
        if f.get('exclude'):
            if not (include_secondary and f.get('admission') in ('counter','contextual')):continue
        if s.direct and f.get('match')!='直接' or s.niche and not f.get('niche'):continue
        if s.start and f['date']<s.start.isoformat() or s.end and f['date']>s.end.isoformat():continue
        if any(vals and f[k] not in vals for vals,k in [(s.objects,'object'),(s.themes,'theme'),(s.scenes,'scene'),(s.modes,'mode'),(s.stances,'stance'),(s.communities,'sub')]):continue
        if s.text and s.text.casefold() not in dump(f).casefold():continue
        result.append(f)
    return result
def group(items,*keys):
    g=defaultdict(list)
    for f in items:
        values=tuple(f[k] for k in keys)
        if all(values):g[values].append(f)
    return g
def ids(block):return list(dict.fromkeys(f['id'] for f in block))
def threads(block):return len({f['thread'] for f in block})
def frequency(block,key):
    return {k:threads(items) for (k,),items in group(block,key).items()}
def direct(f):return f['mode'] in ('亲测','已行动')
def cell(items,**props):
    plus={f['thread'] for f in items if f['stance']=='支持'}
    minus={f['thread'] for f in items if f['stance']=='质疑'}
    return dict(**props,n=threads(items),pro=len(plus),con=len(minus),both=len(plus&minus),first=threads(x for x in items if direct(x)),acted=threads(x for x in items if x['mode']=='已行动'),refs=ids(items))
def operate(doc,name,scope=None):
    if name not in OPS:raise KeyError(name)
    s=scope or Filter()
    fs=filtered(doc,s)
    for x in fs:x.setdefault('month',x['date'][:7])
    base=threads(fs)
    notes=['单位为筛选后不同讨论串。同一串在同一格只计一次，可跨格出现。支持与质疑可同时出现。']
    rows=[]
    pairs=[]
    if name=='compare':
        notes.append('条件分母为该对象在该场景下有记录的串数，整体行分母为该对象全部串数。无提及不能解读为零体验。')
        for (obj,),block in group(fs,'object').items():
            for k,part in group(block,'theme').items():
                rows.append(cell(part,object=obj,theme=k[0],scene='全部条件',base=threads(block)))
            for (scene,),seg in group(block,'scene').items():
                for (theme,),part in group(seg,'theme').items():
                    rows.append(cell(part,object=obj,theme=theme,scene=scene,base=threads(seg)))
        # Matched set: only threads explicitly discussing both alternatives on the same dimension.
        targets=set(doc.get('plan',{}).get('subjects',[]))
        by_id={f['id']:f for f in fs}
        for (scene,theme),bucket in group([r for r in rows if r['object'] in targets],'scene','theme').items():
            for a,b in combinations(bucket,2):
                left,right=([by_id[i] for i in r['refs']] for r in (a,b))
                shared={x['thread'] for x in left}&{x['thread'] for x in right}
                if len(shared)<s.min_threads:continue
                part=[f for f in left+right if f['thread'] in shared]
                linked={x['ref'] for x in left}&{x['ref'] for x in right}
                pairs.append(dict(scene=scene,theme=theme,n=len(shared),sameSource=len(linked),refs=ids(part),sides=[cell([x for x in part if x['object']==name_],object=name_) for name_ in (a['object'],b['object'])]))
        pairs.sort(key=lambda x:-x['n'])
        notes.append('同串对照要求同一讨论串对两个目标对象提到同一属性。发言人可能不同。')
    elif name=='paths':
        notes.append('仅使用同一原子事实里的已执行动作。空结果单列，不能把两人的动作拼成路径。每条发言对相同路径只贡献一次。')
        for f in fs:
            if f['mode']=='已行动' and f['step']:
                f['trigger']=f['scene'] or f['theme']
                f['endState']=f['effect'] or '未交代结果'
        for (a,b,c),part in group([f for f in fs if f['mode']=='已行动' and f['step']],'trigger','step','endState').items():
            rows.append(cell(part,trigger=a,action=b,outcome=c,sources=len(set(x['ref'] for x in part))))
    elif name=='needs':
        notes.append('仅计明确提及场景的属性，不将缺失场景强行分类。')
        for (scene,theme),part in group(fs,'scene','theme').items():
            rows.append(cell(part,scene=scene,theme=theme,objects=frequency(part,'object')))
    elif name=='opportunities':
        notes.append('按出现亲历摩擦的串数、已行动串数、社区数依次排序。正向材料作为边界线索，优先级用于确定验证顺序。')
        for (theme,),block in group(fs,'theme').items():
            pain=[x for x in block if x['stance'] in ('质疑','权衡') and direct(x)]
            if not pain:continue
            opposed=[x for x in block if x['stance']=='支持' and direct(x)]
            rows.append(cell(pain,theme=theme,base=threads(block),communities=len(set(x['sub'] for x in pain)),actions=frequency(pain,'step'),contexts=frequency(pain,'scene'),counter=ids(opposed),counterN=threads(opposed)))
    elif name=='stances':
        notes.append('取向针对该对象下的具体命题。支持某个执行细节不等同于支持整项政策。')
        for (theme,obj),block in group(fs,'theme','object').items():
            args={}
            for (stance,),part in group(block,'stance').items():
                ordered=sorted(part,key=lambda x:(not direct(x),-len(x['argument'])))
                picked={}
                for x in ordered:picked.setdefault(x['thread'],x)
                args[stance]=dict(n=len(picked),examples=[dict(id=x['id'],argument=x['argument']) for x in list(picked.values())[:3]],refs=ids(part))
            rows.append(cell(block,theme=theme,object=obj,positions=args))
    elif name in ('timeline','segments'):
        col='month' if name=='timeline' else 'sub'
        notes.append('分母是本组有有效事实的讨论串数。日期为发言日，不能等同于事件发生日或总体热度。')
        for (segment,),block in group(fs,col).items():
            den=threads(block)
            for (theme,),part in group(block,'theme').items():
                rows.append(cell(part,bucket=segment,theme=theme,base=den,share=round(threads(part)/den,4),dates=sorted(set(x['date'] for x in part)),firstMention=min(part,key=lambda x:x['date'])['id']))
    elif name=='network':
        notes.append('边仅表示同条记录明确连接两端，未对分离发言推断因果。')
        for a,b in [('object','theme'),('theme','scene'),('theme','step')]:
            for (x,y),part in group(fs,a,b).items():rows.append(cell(part,left=x,right=y,sourceType=a,targetType=b))
    elif name=='signals':
        notes.append('单串、低分、明确反例及旁证线索均已单列，可作反证复核与长尾发现种子，不计入主分母。')
        for (theme,),part in group(fs,'theme').items():
            a=[x for x in part if x['score']<5 and direct(x)]
            low=cell(part)
            if low['pro'] and low['con']:rows.append(cell(part,theme=theme,kind='相反取向'))
            if threads(part)==1:rows.append(cell(part,theme=theme,kind='单串线索'))
            if a:rows.append(cell(a,theme=theme,kind='低分亲历'))
        secondary=filtered(doc,s,include_secondary=True)
        counters=[x for x in secondary if x.get('admission')=='counter']
        contextual=[x for x in secondary if x.get('admission')=='contextual']
        for (theme,),part in group(counters,'theme').items():
            rows.append(cell(part,theme=theme,kind='明确反例'))
        for (theme,),part in group(contextual,'theme').items():
            if threads(part)>=1:rows.append(cell(part,theme=theme,kind='旁证与长尾'))
    else:
        notes.append('排除量与重复量位于全任务的 quality 字段，当前筛选仅统计保留材料。')
        for (k,),part in group(fs,'mode').items():
            rows.append(cell(part,mode=k,sources=len(set(x['ref'] for x in part)),claims=len(part)))
    rows=sorted([r for r in rows if r['n']>=s.min_threads],key=lambda r:(-r['n'],-r['acted'],-r.get('communities',0)))
    return dict(version='2.1',operator=name,unit='thread',denominator=base,filters=s.model_dump(mode='json'),notes=notes,rows=rows,pairs=pairs)
def charts(parts):
    result=[]
    names={'compare':('同一属性，不同对象','matrix'),'paths':('行动之前与之后','flow'),'needs':('场景与属性如何相连','matrix'),'opportunities':('哪些摩擦值得先验证','priority'),'stances':('争议双方给出了哪些理由','debate'),'timeline':('发言月份与议题分布','time'),'network':('跨讨论串的属性关系','graph'),'signals':('少数与相反材料','signals'),'segments':('不同社区各自在谈什么','matrix'),'audit':('证据由哪些表达构成','quality')}
    for name,body in parts.items():
        rows=body['rows']
        if not rows:continue
        label,kind=names[name]
        if name=='compare':
            totals=[x for x in rows if x['scene']=='全部条件']
            if len({x['object'] for x in totals})<2:continue
        if name=='timeline' and len({x['bucket'] for x in rows})<2:continue
        if name=='network' and len(rows)<3:continue
        result.append(dict(key=name,title=label,type=kind,data=body))
    return result
