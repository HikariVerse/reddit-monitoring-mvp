import type {DecisionGroup,ReportCase} from '../../../packages/contracts/src/report-purpose';
import type {Material} from './decision-material';
import type {DecisionReview} from './decision-review';

const labels={
  toe:'脚趾受挤或摩擦',width:'宽度偏窄',short:'鞋长偏短',long:'鞋长偏长',
  heel:'后跟不适或滑动',stability:'稳定性不足',defect:'破损或故障',fit:'其他合脚问题',
  discomfort:'使用不适',other:'其他具体原因',
};
type Issue=keyof typeof labels;
interface Finding {
  id:string; thread:string; issue:Issue; detail:string; item:ReportCase;
}

const toe=/\b(?:toes?|toe[ -]?box|forefoot)\b|脚趾|大脚指|小脚指|脚拇指|脚小指|鞋头|前掌/iu;
const big=/\b(?:big|great) toes?\b|大脚趾|脚拇指|大脚指/iu;
const little=/\b(?:pinky|little|small) toes?\b|小脚趾|脚小指|小脚指/iu;
const tight=/\b(?:rubb(?:ing|ed)|rub[s]?|cramp(?:ed|ing)?|squeez\w*|squish\w*|hurt\w*|pain\w*|blisters?|snug|tight|narrow|pinch\w*|crowded|not enough (?:room|space)|didn['’]t have enough (?:place|room|space))\b|顶脚|磨|挤|夹|太窄|偏窄|太紧|压脚|疼|痛|空间(?:太小|不够|不足)/iu;
const longer=/\b(?:half (?:a )?size (?:bigger|larger|up)|siz(?:e|ing) up|larger size|bigger size)\b|(?:大|加|换大)(?:了)?(?:半|一|1)码/iu;
const tooLong=/\b(?:too|very|way too) long\b|太长|过长|偏长/iu;
const tooShort=/\b(?:too|very|way too) short\b|(?<!续航)(?:太短|过短|偏短)/iu;
const narrow=/\b(?:too narrow|too slim|not wide enough)\b|太窄|偏窄|宽度不够/iu;
const actual=/(?:\b(?:returned|ended up returning|led me to return(?:ing)?|sent|shipped)\s+(?:it|them|those|these|a while ago|my\s+[\w'-]+|the\s+(?!money\b|favor\b|call\b)[\w'-]+|both\s+pairs?)\b(?:\s+back\b)?|退(?:掉了|回了|了货|货了|了鞋|掉|了|回去(?:了)?|货成功)|已(?:经)?退货)/giu;
const possible=/\b(?:return(?:ing|s)?|refund(?:ed)?|sent (?:them|it) back)\b|退(?:货|鞋|掉|回|款)/iu;
const excluded=/\b(?:if|unless|would have|could have|should have|might have|wish|thinking of|considering|hadn['’]t|haven['’]t|didn['’]t|did not|never|not yet|almost|nearly|have not|had not|(?:could|would|might|should)['’]ve|(?:would|could|should)n['’]t have)\s+(?:(?:i|we|have|already|actually|really|just|ended up)\s+){0,3}$|(?:没有|没|并未|还未|差点|打算|考虑|纠结|要是|如果|想|准备|应该|别|不要|不想|不打算|本来想|疼痛消|症状消).{0,8}$/iu;
const follow=/^(?:[^.?!,;。！？；]{0,54}?)\s*(?:\b(?:because(?: of)?|due to|owing to|on account of|as (?:it|they|the|my|i)|for being)\b|[，,：:\s]*(?:原因是|因为|由于|主要是|是因为))/iu;
const before=/\b(?:so|therefore|hence|that['’]s why|which is why|as a result)\s*,?\s*(?:(?:i|we|just|rather|had|to|actually|eventually|finally|already|have|decided to)\s+){0,5}$|(?:因此|所以|导致我|于是|只好|最终|最后|便|就|只能|没办法)[，,\s]*(?:我|还是|直接|已经){0,3}(?:把.{1,12})?$/iu;
const counter=/\b(?:but|however|although|instead|whereas)\b|但(?:是)?|不过|然而|而是|[；;]/iu;

function classify(reason:string,prior:string) {
  // Preserve the size trade-off only if the immediately preceding sentence
  // identifies a toe constraint. A hypothetical longer shoe is not a tried size.
  if(/\b(?:not|never|wasn['’]t|weren['’]t)\s+(?:too|very|that)\s+(?:short|long|tight|narrow|small|loose|big)\b|并不(?:短|长|紧|窄)|不是太(?:短|长|紧|窄)/iu.test(reason))return;
  const trade=longer.test(reason)&&tooLong.test(reason);
  const hypothetical=trade && /\b(?:would|might|could)\b|担心|可能|恐怕|会太长/iu.test(reason);
  const bridge=hypothetical && !toe.test(reason) && toe.test(prior)&&tight.test(prior);
  const text=bridge?prior+' '+reason:reason;
  const cues:string[]=[];
  const hit=(re:RegExp)=>{
    const word=re.exec(text)?.[0];
    if(word)cues.push(word);
    return !!word;
  };
  let issue:Issue;
  let detail='';
  if(toe.test(text) && tight.test(text) && !/\b(?:no|without|never)\s+(?:toe |rubbing |any )?(?:issues?|pain|rubbing|discomfort)\b|不磨|没(?:有)?挤/iu.test(text)){
    issue='toe';
    detail=hit(big)?'大脚趾':hit(little)?'小脚趾':hit(/toe[ -]?box|鞋头/iu)?'鞋头':'脚趾或前掌';
    hit(tight);
    if(trade){
      hit(longer);hit(tooLong);
      detail+=hypothetical?' · 担心加码后过长':' · 加码与鞋长';
    }
  }else if(hypothetical)return;
  else if(hit(narrow))issue='width';
  else if(hit(/(?:battery life|cable|cord|strap).{0,14}too (?:short|long)|(?:续航|线缆|线长|肩带).{0,5}(?:太长|太短)/iu))issue='other';
  else if(hit(tooLong))issue='long';
  else if(hit(tooShort))issue='short';
  else if(hit(/\b(?:broke|broken|fell apart|defect(?:ive)?|peel(?:ed|ing)|failed|stopped working|faulty|damaged)\b|断裂|开胶|破损|坏了|故障|无法开机|充不进电/iu))issue='defect';
  else if(hit(/\b(?:unstable|instability|unstable ride)\b|不稳|稳定性差/iu))issue='stability';
  else if(hit(/\bheel (?:irritation|pain|slip\w*|rub\w*|blister\w*)\b|磨后跟|后跟(?:磨|疼|滑)|掉跟/iu))issue='heel';
  else if(hit(/\b(?:too tight|too loose|didn['’]t fit|poor fit|wrong size|too small|too big)\b|太松|太紧|太大|太小|尺码不合|不合脚/iu))issue='fit';
  else if(hit(/\b(?:irritation|painful|hurt|pain|blisters?|uncomfortable|ankles? (?:was|were) shot)\b|磨脚|疼痛|不舒服|起泡/iu))issue='discomfort';
  else if(hit(/\b(?:too expensive|too loud|too heavy|incompatible|poor quality|wrong (?:item|color)|battery drain)\b|价格太高|太贵|不兼容|噪音太大|太重|发错货|续航太短/iu))issue='other';
  else return;
  return {issue,detail:detail||labels[issue],cues,bridge};
}

function direct(row:Material){
  let hint=false;
  let prior='',last=0;
  const body=row.body;
  const matches:Finding[]=[];
  for(const stop of body.matchAll(/[。！？!?\n]|\.(?=\s|$)|$/gu)){
    const end=stop.index!+stop[0].length;
    const raw=body.slice(last,end);
    last=end;
    const sentence=raw.trim().replace(/[,，]\s*(?:any advice|any suggestions|有什么建议)[?？]$/iu,'');
    if(!sentence)continue;
    if(sentence.length<850 && !/[?？]$/.test(sentence) && !/\b(?:if|unless)\s+(?:i|we|you|they)\b|假如|如果|要是/iu.test(sentence)){
      for(const m of sentence.matchAll(actual)){
        const left=sentence.slice(0,m.index);
        const right=sentence.slice(m.index!+m[0].length);
        if(excluded.test(left) || /^(?:sent|shipped)/i.test(m[0])&&!/back$/i.test(m[0]) ||
            /\b(?:not|never|didn['’]t|hadn['’]t)\s*$/iu.test(left) ||
            /(?:疼痛|症状|颜色|烧|潮水|消|褪)$/.test(left))continue;
        hint=true;
        const after=follow.exec(right);
        const directLink=before.exec(left);
        const consequence=/^(?:ended up returning|led me to returning)/iu.test(m[0]) && /(?:\b(?:and|which|so)(?: i| we)?\s+)$/iu.test(left);
        const because=/^(?:我|买家)?(?:因为|由于|因)/u.test(left) && !/所以.{2,18}(?:但是|却|不过)/u.test(left);
        const linked=after||directLink||consequence||because;
        if(/\b(?:would|could|might|should|will)\s+(?:have |be )?$|(?:准备|打算|可能|是否|想要|想|差点|还没|本想|考虑)\s*$/iu.test(left))continue;
        if(!linked || (after && /\b(?:but|and|however|not|instead|unrelated)\b|但是|不过|并非|不是/iu.test(after[0])))continue;
        const reason=after?right.slice(after[0].length).split(counter)[0]:
          left.slice(0,directLink?.index??left.length).split(counter).at(-1)!;
        if(/\b(?:not because|unrelated|different pair|another pair|my other shoes)\b|不是因为|另(?:一|外)双/iu.test(reason+left.slice(-15)))continue;
        const found=classify(reason,prior);
        if(!found)continue;
        const {issue,detail,cues,bridge}=found;
        const quote=bridge?body.slice(0,end).slice(body.slice(0,end-raw.length).lastIndexOf(prior)).trim():sentence;
        if(!quote || quote.length>550)continue;
        const highlights=[...new Set([...cues,m[0]])].filter(h=>quote.includes(h));
        const item:ReportCase={
          evidenceId:row.entry.id,title:row.entry.title||row.entry.sourceLabel,
          quote,highlights,label:detail,tone:'observed',
          reason:bridge?'买家担心加码影响鞋长，原文没有提供加码后的实穿结果。':
            issue==='toe'?'买家把脚趾处的不适列为退货原因，具体尺寸仍需另查。':
            issue==='long'||issue==='short'?'这条记录明确提到长度问题，可与脚趾侧面受挤分开核对。':
            issue==='width'?'买家明确说宽度不够，未必需要增加鞋长。':'这条原文明确交代了退货与问题的联系。',
        };
        matches.push({id:row.entry.id,thread:row.entry.threadId||row.entry.documentId,issue,detail,item});
      }
    }
    prior=sentence;
  }
  return {finding:matches.find(f=>f.issue==='toe')??matches[0],hint:hint||possible.test(body)};
}

const check:Record<Issue,string>={
  toe:'让客服逐条标出受挤或摩擦的位置，区分大脚趾、小脚趾和鞋头前端。同步记录实穿尺码与前端余量。',
  width:'把退回的尺码与对应楦宽配对，先核实前掌、中足哪个位置过窄。',
  short:'按同款尺码核对鞋内长、脚长和鞋头余量，检查尺码表是否准确。',
  long:'核对退回鞋款的鞋内长、脚长、实穿尺码和前端余量。',
  heel:'先核对鞋跟滑动、局部摩擦与尺码，再按鞋款查后跟结构。',
  stability:'找回对应鞋款、实穿尺码与使用场景，复核买家描述的不稳发生在哪个环节。',
  defect:'向售后调取同批次退件照片，按损坏部位、使用时间与批次对照。',
  fit:'核对买家实穿尺码、商品尺寸和不合适的位置，区分偏松与偏紧。',
  discomfort:'核对不适发生的部位、使用时长和退货说明，保留买家的原始表述。',
  other:'对照退单备注与买家原话，按商品和退货原因分别核实。',
};

export function reviewReturns(rows:Material[]):DecisionReview{
  const records=new Map<string,Finding>();
  let hints=0;
  for(const row of rows){
    const {finding,hint}=direct(row);
    if(finding)records.set(finding.id,finding);
    else if(hint)hints++;
  }
  const directCases=[...records.values()];
  const matchedIds=[...records.keys()];
  const method=[
    '只计已叙述退回商品、且以因果词或明确结果连接问题的原文。仅咨询、考虑退货、疼痛复发和同篇无关描述不计。',
    '每条原文只归一类。按涉及的讨论串数和可核查的细节安排顺序，不据此估计订单退货率。',
  ];
  if(!directCases.length)return {
    matchedIds,method,groups:[],nextSteps:[],
    status:hints||!rows.length?'insufficient':'not_detected',
    headline:hints?'出现退货相关描述，还不能确认具体退因':'这批材料未识别到有明确原因的已退货记录',
    basis:hints?hints+' 条提到了退货或相关经历，但没有足够直接的文字把问题与实际退货连起来。':
      '本批没有同时满足退货已发生、退因明确两项条件的原文。无法据此判断实际是否发生过退货。',
    action:'请售后补充实际退单的买家原话，对照退件状态和退货原因后再确定核查顺序。',
    missing:'还需可对应到同一商品的退货结果和直接原因。',
  };
  const buckets=new Map<Issue,Finding[]>();
  for(const item of directCases)buckets.set(item.issue,[...(buckets.get(item.issue)??[]),item]);
  const breadth=(list:Finding[])=>new Set(list.map(f=>f.thread)).size;
  const ranked=[...buckets].sort(([a,l],[b,r])=>breadth(r)-breadth(l) ||
    Number(b==='toe')-Number(a==='toe') || r.length-l.length);
  const [focus,primary]=ranked[0];
  const toeFocus=focus==='toe';
  const recurring=breadth(primary)>1 && !['discomfort','other','fit'].includes(focus);
  const details=[...new Set(primary.map(f=>f.detail.split(' · ')[0]))].join('、');
  const trade=toeFocus && primary.some(item=>item.detail.includes('担心加码'));
  const cases=(kind:Issue)=>buckets.get(kind)??[];
  const contrast=toeFocus||focus==='width'?[...cases('short'),...cases('long'),...(toeFocus?cases('width'):[])]:[];
  const other=ranked.slice(1).flatMap(([,items])=>items).filter(f=>!contrast.includes(f));
  const groups:DecisionGroup[]=[];
  function add(title:string,description:string,rows:Finding[],max:number,comparison=false){
    if(!rows.length || max<1)return;
    const unique=new Set<string>();
    const first:Finding[]=[],later:Finding[]=[];
    for(const item of rows){
      (unique.has(item.detail)?later:first).push(item);
      unique.add(item.detail);
    }
    const items=[...first,...later].slice(0,max).map(f=>comparison?{...f.item,tone:'counter' as const}:f.item);
    groups.push({title,description,items});
  }
  add(toeFocus?'脚趾在哪里受挤或摩擦？':labels[focus]+'与退货',
    toeFocus?'按原文保留具体位置，未写明的位置不作推断。':'同一原文中的退货结果与理由。',
    primary,Math.max(4,8-Math.min(contrast.length,3)-Math.min(other.length,2)));
  const remaining=()=>8-groups.reduce((count,g)=>count+g.items.length,0);
  add('对照鞋长与宽度','这些记录分别说明具体的尺码或宽度问题，不能一概建议加码。',contrast,Math.min(3,remaining()),true);
  add('其他已说明的退货原因','保留不同情形供核对，不合并为同一问题。',other,remaining());
  const shown=8-remaining();
  if(shown<directCases.length)method.push('共识别 '+directCases.length+' 条有明确退因的原文，正文选录 '+shown+' 条，优先保留不同问题和对照。');
  return {
    status:recurring?'supported':'partial',matchedIds,groups,method,
    headline:toeFocus&&recurring?'先核对脚趾受挤或摩擦的位置，区分鞋头空间与鞋长':
      recurring?'优先核查'+labels[focus]:'先复核个案中的'+labels[focus]+'，暂不足以判断是否反复发生',
    basis:'共 '+directCases.length+' 条原文明确说明退货原因。其中 '+primary.length+' 条涉及'+labels[focus]+'，来自 '+breadth(primary)+' 个讨论串。'+
      (toeFocus?'具体位置包括'+details+'。':'')+
      (trade?'有买家担心加大尺码会让鞋过长，不能把这种顾虑当成加码后的实测结果。':''),
    action:check[focus],
    missing:toeFocus?'还缺同款同尺码的脚宽、鞋头内宽和鞋长余量，无法判断改楦宽或加长哪种更合适。':
      '还缺同款商品的退件记录和未退货对照，无法判断该问题在全部订单中是否常见。',
    nextSteps:toeFocus?[
      '把脚趾侧面摩擦与前端顶脚分开记录。先在同一鞋长下比较鞋头形状和宽度，再单独比较相邻尺码。',
      '复核换码后是否仍磨脚或出现后跟滑动，把保留、换货和再次退回的结果分开。',
    ]:[],
  };
}
