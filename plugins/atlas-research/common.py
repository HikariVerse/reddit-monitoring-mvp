"""2.1 settings, explicit contracts and a serialized spending ledger."""
from pathlib import Path
from typing import Literal,Any
from concurrent.futures import ThreadPoolExecutor
from collections import Counter,defaultdict
from pydantic import BaseModel,ConfigDict,Field,model_validator
import hashlib,json,os,re,threading,time,uuid,datetime
BASE=Path(__file__).resolve().parent
DATA=Path(os.getenv('ATLAS_DATA',BASE.parent.parent/'open-packages')).resolve()
STORE=Path(os.getenv('ATLAS_STORE',BASE/'workspace')).resolve()
BACKEND=os.getenv('ATLAS_EMBED','auto')
CACHE=STORE/'cache'
JOBS=STORE/'jobs'
SLOTS=int(os.getenv('ATLAS_PARALLEL','10'))
for d in [CACHE,JOBS]:d.mkdir(exist_ok=True,parents=True)
def dump(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def key(x):return hashlib.sha256(dump(x).encode()).hexdigest()
def read(f):return json.loads(f.read_text('utf8'))
def save(f,data):
    tmp=f.with_suffix('.'+uuid.uuid4().hex+'.tmp')
    tmp.write_text(dump(data),'utf8')
    for i in range(10):
        try:tmp.replace(f);return
        except PermissionError:time.sleep(.05)
    tmp.replace(f)
def clean(s,legacy=False):
    s=re.sub(r'(?im)^\s*>.*$',' ',s)
    pat=r'(?i)\b(?:user|reddit|snapchat|telegram|instagram|discord|whatsapp|ig|handle|username|email|contact)\s*[:=]\s*\S+|(?:\+?\d[\s().-]*){7,}|\b[\w.+-]+\s*(?:\[at\]|\(at\))\s*\S+|\b\w+#\d{4}\b'
    s=re.sub(pat.replace('|email|contact','') if legacy else pat,' […] ',s)
    s=re.sub(r'(?i)(?:https?://|www\.|(?:/?u/|@)[\w-]|discord\.gg/)\S*|\S+@\S+|\b[\w.-]+\.[a-z]{2,12}\b(?:/\S*)?|\b(?:my (?:username|handle|discord|name) is|dm me at)\s+\S+',' […] ',s)
    return ' '.join(s.split())
OPS={
 'compare':'同条件下各对象的支持与质疑，按讨论串去重',
 'paths':'同一发言内条件、已完成行为及明示结果',
 'needs':'使用条件与属性障碍的共现',
 'opportunities':'有亲历支撑的摩擦点、应对行动和负面案例',
 'stances':'按对象和主张连接立场与论据',
 'timeline':'按发言月归集事件、主张与当月样本覆盖',
 'network':'跨讨论串连接对象、属性和使用条件',
 'signals':'少见、低分或相反材料的复核队列',
 'segments':'各社区条件对照和去重覆盖',
 'audit':'原文对齐、排除、去重及证据质量分布'}
class Strict(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
class Request(Strict):
    question:str=Field(min_length=2,max_length=850)
    depth:Literal['quick','standard','deep']='standard'
    provider:Literal['local','deepseek']='local'
    start:datetime.date|None=None
    end:datetime.date|None=None
    seed:int|None=Field(None,ge=0,le=16)
    parent:str|None=Field(None,pattern=r'^[a-f0-9]{12}$')
    strategy:Literal['fresh','enrich','extend','reuse']='fresh'
    candidates:int|None=Field(None,ge=1,le=3500)
    excerpts:int|None=Field(None,ge=1,le=3000)
    rounds:int|None=Field(None,ge=1,le=4)
    seconds:int=Field(900,ge=1,le=5400)
    budget:float=Field(5.0,ge=0,le=40)
    capabilities:list[str]=[]
    outputs:list[str]=[]
    communities:list[str]=[]
    edit:dict={}
    @model_validator(mode='after')
    def check(self):
        if set(self.capabilities)-OPS.keys():raise ValueError('unknown capability')
        fields={'*','id','version','plan','request','report','analysis','charts','facts','evidence','metrics','quality','coverage','lexicon','aliases','crosslinks','duplicates','archive'}
        if set(self.outputs)-fields:raise ValueError('unknown output')
        if set(self.edit)-set(Plan.model_fields)-{'filter'}:raise ValueError('unknown plan edit')
        if 'filter' in self.edit and not isinstance(self.edit['filter'],str):raise ValueError('filter must be text')
        if self.start and self.end and self.start>self.end:raise ValueError('invalid dates')
        if self.strategy!='fresh' and self.seed is None and not self.parent:raise ValueError('seed or parent required')
        if self.parent and self.seed is not None:raise ValueError('choose one base')
        return self
    def payload(self):return self.model_dump(mode='json')
    def token(self):return key(self.payload())
class Plan(BaseModel):
    title:str
    decision:str
    subjects:list[str]=Field(min_length=1)
    aliases:dict[str,list[str]]={}
    terms:list[str]=Field(min_length=1,max_length=18)
    queries:list[str]=Field(min_length=1,max_length=8)
    conditions:list[str]
    aspects:list[str]
    actions:list[str]
    operators:list[str]
    required:str
    boundary:str=''
    must:list[str]=[]
    strict:bool=False
    start:datetime.date
    end:datetime.date
    limits:dict={}
    @model_validator(mode='after')
    def check(self):
        if set(self.operators)-OPS.keys() or not self.operators or self.start>self.end:raise ValueError('plan invalid')
        return self

def job_path(i):
    if not re.fullmatch('[a-f0-9]{12}',i):raise KeyError(i)
    return JOBS/i
def existing(req):
    if req.parent:return read(job_path(req.parent)/'result.json')
    if req.seed is not None:raise ValueError('local seeds disabled')
    return None
from concurrent.futures import Future
import sys
pending={}
serial=threading.Lock()
def emit(**obj):
    with serial:
        print(dump(obj),file=sys.__stdout__,flush=True)
def rpc(op,**body):
    ident=uuid.uuid4().hex
    pending[ident]=f=Future()
    emit(op=op,idx=ident,**body)
    try:return f.result(timeout=240)
    finally:pending.pop(ident,None)
def listen():
    for line in sys.stdin:
        obj=json.loads(line)
        f=pending.get(obj['idx'])
        if f is None:continue
        if 'error' in obj:f.set_exception(RuntimeError(obj['error']))
        else:f.set_result(obj['result'])
def usage(*_):return {}
def ask(req,stage,prompt,data,limit,refs=()):
    if req.provider!='deepseek':raise PermissionError('offline')
    if stage=='plan':
        prompt+=' 不要求用户去重、站外链接或不可观测的结果。只按发言和讨论串。不要把研究问题假设当作事实。计划限900个token。'
    if stage=='plan':
        if os.getenv('ATLAS_LIBRARY')=='1':
            prompt=prompt.replace('英文Reddit','获授权的已入库网页和社交内容，区分新闻报道与当事人原话')
        prompt=prompt.replace("2026年8到10月" ,str(req.start)+" 至 "+str(req.end)+" ").replace("2026-08-01",str(req.start)).replace("2026-10-31",str(req.end))
    return rpc('model',stage=stage,prompt=prompt,data=data,limit=limit,refs=[key(x) for x in refs])
SIZES={'quick':(180,80,1),'standard':(520,300,2),'deep':(1400,1350,3)}
def plan(req):
    if req.provider=='deepseek':
        p=ask(req,'plan','''规划一项高质量商业与市场研究，档案为2026年8到10月英文Reddit。按自然语言问题与决策目标生成 {"title":"中文短标题","decision":"真实业务决策","subjects":["规范对象，英文品牌、品类或简明中文事件"],"aliases":{"规范对象":["英文名、常用型号缩写及社区俗称"]},"terms":["纯英文检索短式"],"queries":["完整英文语义追问"],"conditions":["短中文适用场景/人群"],"aspects":["简短中文属性或争议维度"],"actions":["可能出现的实际动作动词短语"],"operators":["分析能力"],"must":["中文短语表示仅在严格限定题中必须由本人原话同时证明的事实条件，开放/探索/多类对比题为空数组"],"required":"证据准入、分歧与反例核查要求","strict":false,"start":"2026-08-01","end":"2026-10-31"}。
检索规划要求：给出8-12个纯英文检索短式（每式1-3个实词AND，跨式OR），必须同时包含：对象的广义品类/品牌词、常见型号/别名、具体场景痛点或行为词、以及用于开放发现的长尾或替代方案表达；双对象对比须给共现式与各自独立式。
语义问句要求：给出5-6个完整且角度互补的英文语义问句（禁止布尔语法），至少覆盖核心决策问题、真实使用摩擦/切换动因、意外场景或长尾替代、以及明确反例或满意案例。
概念起点：conditions/aspects/actions各给6至10个短词作为归纳起点，不限制后续开放新发现。竞品分析以比较对象为subjects，舆情分析以争议事件/措施为主体，开放发现以品类与核心需求为主体。strict仅在问题明确要求“只认亲自完成某特定动作”时为true。结合实际研究目标选3-7项最有价值的分析能力。'''+dump(OPS),clean(req.question),2100)
    else:
        old=existing(req)
        if old and 'subjects' in old['plan']:p=old['plan'].copy()
        else:
            orig=old['plan'] if old else {}
            terms=re.findall(r'[a-zA-Z0-9-]+',req.question)
            text=' '.join(terms[:3]) or req.question
            p=dict(title=req.question[:44],decision=req.question,subjects=orig.get('entities') or [text],terms=orig.get('terms') or [text],queries=orig.get('queries') or [req.question],conditions=[],aspects=[],actions=[],operators=['timeline','segments','signals','audit'],required='本地知识复用与原文筛选',start='2026-08-01',end='2026-10-31')
    if req.provider=='deepseek':
        intent=ask(req,'focus','根据自然语言研究问题与业务决策目标，挑选最有价值的3至7个业务算子并按决策优先级排列：竞品对比必含compare/stances/paths，选品决策必含opportunities/needs/paths，舆情分析必含stances/timeline/segments，开放发现必含needs/opportunities/network/signals，严格限定核查必含paths/audit/signals。同时输出5个角度互补的完整英文语义问句（禁止布尔语法，至少1个反例问句和1个长尾/意外使用场景问句）。只将所有有效答案都必须满足的对象范围写入scope。只有“必须亲自完成特定行为或唯一限定人群”才列入allOf；若问题涉及开放发现、多类对比、区分不同态度或市场调研，allOf必须为空数组。仅输出 {"queries":["..."],"operators":["能力英文id"],"scope":"直接研究对象与边界，区分易混淆邻近对象","allOf":["最多三个中文短词"]}。能力'+dump(OPS),clean(req.question),750)
        p['boundary']=str(intent.get('scope') or p['decision'])[:240]
        grouped=bool(re.search(r'区分|分开|分别|分歧|分组|不同类型|开放|发现|长尾|探索|比较|对比|选品|舆情|distinguish|separate|compare|explore',req.question,re.I))
        p['must']=[] if (grouped and not p['strict']) else [x for x in (intent.get('allOf') or []) if isinstance(x,str)][:3]
        if intent.get('queries'):
            p['queries']=list(dict.fromkeys([*intent['queries'],*p.get('queries',[])]))[:6]
        picked_ops=[x for x in dict.fromkeys(intent.get('operators') or []) if x in OPS][:7]
        if picked_ops:
            p['operators']=picked_ops
        elif not p.get('operators'):
            p['operators']=['needs','opportunities','stances','signals']
        p['terms']=list(dict.fromkeys(p.get('terms',[])))[:15]
    span=re.search(r'(20\d\d)年(\d{1,2})月\s*(?:至|到|—|~|-)\s*(?:(20\d\d)年)?(\d{1,2})月',req.question)
    if span:
        import calendar
        y,m,y2,m2=span.groups()
        y2,m2=int(y2 or y),int(m2)
        p.update(start=datetime.date(int(y),int(m),1),end=datetime.date(y2,m2,calendar.monthrange(y2,m2)[1]))
    p.update(req.edit)
    if req.start:p['start']=req.start
    if req.end:p['end']=req.end
    if req.capabilities:p['operators']=req.capabilities
    p['limits']={k:getattr(req,k) or v for k,v in zip(['candidates','excerpts','rounds'],SIZES[req.depth])}
    constraints=req.edit.get('limits',{})
    aliases=constraints.get('aliases',[])
    anchors=constraints.get('anchors',[])
    if aliases or anchors:
        p['terms']=list(dict.fromkeys(anchors+aliases+p['terms']))[:15]
    p['limits'].update(anchors=anchors,aliases=aliases,seconds=req.seconds,communities=req.communities,budget=req.budget)
    return Plan(**p).model_dump(mode='json')
