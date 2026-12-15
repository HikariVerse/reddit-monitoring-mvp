import type { ReportCase } from '../../../packages/contracts/src/report-purpose';
import type { Material } from './decision-material';
import type { DecisionReview } from './decision-review';

const actions=[
  ['宽楦',/\b(?:wide(?:r)?(?:[- ](?:fit|version|model|width|size|shoes?))?|[24]e)\b|宽楦|加宽版|宽版|宽鞋头/iu],
  ['厚袜',/\bthick(?:er)? socks?\b|加厚袜|厚(?:款|一点的)?袜/iu],
  ['薄袜',/\bthin(?:ner)? socks?\b|薄袜/iu],
  ['系带与锁跟',/\b(?:lac(?:ing|es?)|heel[- ]lock|runner[’']?s (?:loop|knot))\b|系带|鞋带|锁跟|跑者结/iu],
  ['调整鞋码',/\b(?:siz(?:ed|ing) (?:up|down)|(?:half|a|one) (?:a )?size (?:up|down|bigger|smaller)|smaller preferred size)\b|大半码|小半码|大一码|小一码|换码/iu],
  ['鞋垫与贴片',/\b(?:insoles?|heel (?:pads?|lift)|tongue ?pads?|shim|tape)\b|鞋垫|后跟贴|防磨贴/iu],
  ['其他调整',/\b(?:restart(?:ed|ing)|reset(?:ting)?|reinstall(?:ed|ing)|updat(?:ed|ing)|replac(?:ed|ing) the (?:battery|charger|cable))\b|重启|重装|重置|升级系统|换电池|更换充电器/u],
] as const;
type Action=typeof actions[number][0];
type Result='helped'|'combined'|'limited'|'mixed'|'unknown';
type Trial={action:Action;result:Result;entry:ReportCase;detail:string};
const labels:Record<Result,string>={
  helped:'自述有改善',combined:'多项一起调整后改善',limited:'未解决或仍有不适',mixed:'部分或短暂改善',unknown:'效果未说明',
};
const reasons:Record<Result,string>={
  helped:'原话描述了改善，仅适用于这次经历。',
  combined:'同一段经历包含多种调整，无法把改善归给其中一项。',
  limited:'调整后问题仍在、改善很小，或出现另一种不适。',
  mixed:'有改善，也提到了仍未解决的情况。',
  unknown:'原文交代了动作，没有明确交代这次调整的结果。',
};

const intention=/\b(?:will|would|should|could|might|planning|plan to|going to|want to|wish|suggest|recommend|considering|thinking (?:of|about)|you|you['’]ve|never|haven['’]t|hadn['’]t|didn['’]t|not yet|haven|hasn['’]t|have not|had not|did not|could not|couldn['’]t|wondering|intend to|to try|he|she|they tried|recommended|suggested|friend tried|heard|about to|hoping to|considered)\b|['’](?:ll|d)\b|别人|朋友|推荐|没打算|还没|要不要|考虑|没(?:有)?(?:试|换|穿|用过|买|做过)|未尝试|想(?:要)?试|想换|打算|计划|准备|下次|要是|如果|建议|可以试|应该|也许|听说|你(?:试|换)/iu;
const took=/\b(?:tried|switched|changed|used|went (?:with|up|down|half)|opted for|got|bought|sized|added|tested|undo|wore|fixed (?:it|this|that) with|tightened|loosened|started using|replaced|restarted|reset|reinstalled|updated)\b|换(?:了|过|成|上)|试(?:过|了|穿了)|穿(?:了|过|上)|改(?:成|用|了)|加(?:了|上)|用(?:了|过)|买(?:了|过)|系(?:了|上)|调(?:了|松|紧)|垫(?:上|了)|贴(?:了|上)|重启了|重装了|重置了/iu;
const outcomeUnknown=/\b(?:too early|too soon|no idea|not enough time|cannot tell|can[’']t tell|not (?:yet )?sure (?:whether|if)|don['’]t know (?:whether|if)|yet to (?:test|try)|waiting for|on the way)\b|(?:效果|结果)?(?:还|暂)?(?:未知|不清楚|不知道|不确定)|还没(?:跑|穿|测试)/iu;
const bad=/\b(?:did(?:n['’]t| not) (?:really )?(?:help|work|fix|solve|improve)|hasn['’]t helped|not helpful|made no difference|no (?:real )?(?:change|improvement|difference|luck|relief|help)|minimal change|little (?:change|difference)|still (?:need|have) to|hard to put on|difficult to put on|need to cinch|just something that happens|not (?:any )?better|still (?:too |a bit )?(?:slip\w*|hurt\w*|pain\w*|tight|narrow|loose|rub\w*)|nothing (?:has )?(?:really )?(?:helped|solved|worked)|too (?:tight|short|loose|big|wide|narrow|small|long)|ridiculously narrow|hurts?|painful|pressure on|slippage|gave me blisters?|swimming in|toes touched|caus(?:ed|ing) (?:pain|blisters?)|not effective|not working|has not helped|worse|failed|uncomfortable|pain returned)\b|不管用|不奏效|效果有限|没(?:啥|什么|有)?(?:用|效果|变化|改善|帮助|好转|解决)|无效|不起作用|仍(?:旧|然)?(?:未|然没|很|不|会|有|太|疼|挤|痛|磨|紧|窄|卡|松|掉)|还是(?:会|很|有点)?(?:痛|疼|磨|挤|滑|掉跟|松|紧|卡|慢|闪退|报错|发热|失败)|太(?:松|紧|窄|大|小)|更(?:痛|疼|差)|又(?:痛|疼|磨)|依然/iu;
const good=/\b(?:(?<!to )fits? (?:great|well|perfectly|better)|felt better|fixed (?:it|this|that|my|the)|(?:it |they )?helped|do help|(?:it |that |this )worked|solved (?:my|the)|(?:feel|feels|felt) (?:great|better)|much (?:better|more comfortable)|problem solved|no (?:more |longer )?(?:pain|slipping|blisters?)|stopped (?:slipping|rubbing|hurting)|nothing slipped|more stability|glad I did|resolved (?:the|my)|relieved the pain)\b|(?<![没不])有效|管用|有帮助|解决了|更稳了|改善了|明显改善|缓解了|恢复正常|不再卡顿|解决问题了|不磨脚了|不再打滑|好多了|好转了|舒服多了|合脚了|不再(?:挤|痛|疼|磨|滑|掉跟)|(?:不|没)(?:怎么)?(?:磨脚|痛|疼|挤脚|掉跟)了/iu;
const together=/\b(?:shoe rotation|rotating|alternating|paired with|along with|in combination|at the same time)\b|轮换|同时|配合|一起(?:用|换|穿)/iu;

// Preserve the excerpt by slicing the original body, never concatenating
// separate sentences or attributing a parent thread's title to a commenter.
function trial({entry,body}:Material):Trial|undefined{
  for(const [action,pattern] of actions){
    for(const found of body.matchAll(new RegExp(pattern,'giu'))){
      const pos=found.index;
      const before=body.slice(Math.max(0,pos-320),pos).split(/[.!?。！？;\n；]/).at(-1)!;
      const tail=body.slice(pos+found[0].length,pos+found[0].length+245);
      const after=tail.split(/[.!?。！？;\n；]/)[0]!;
      const phrase=before+found[0]+after;
      const actionWindow=before.slice(-90)+found[0]+after.slice(0,2);
      if(intention.test(before.slice(-90)) || /^(?:\s+)?(?:would|might|should)\b/i.test(after) ||
        /\bif I\b/i.test(before) && !/found that if I/i.test(before))continue;
      if(!took.test(actionWindow) && !/\b(?:I['’]ve found that if I wear|tried|even with|had to|I use|I wear|I['’]m now wearing)\b/i.test(before)
        && !/^(?:重启|重装|重置|换电池|升级系统)了/.test(found[0]+after))continue;
      if(!/(?:\b(?:I|my|me|we)\b|(?:^|\s)tried\b|我|换了|试过|试了|穿了|用过|用了|重启了|重装了|重置了)/iu.test(phrase))continue;
      if(action==='宽楦' && /^wide(?:r)? (?:feet|foot|forefoot|midfoot|enough|toe ?box)\b/i.test(found[0]+after))continue;
      if(action==='宽楦' && /\b(?:tried|got|bought)\b[^.!?]{0,60}\b(?:too|quite|a bit)\s*$/i.test(before))continue;
      if(action==='调整鞋码' && !/\b(?:sized (?:up|down)|went|tried|switched|bought|got)\b|换|穿|试/i.test(phrase))continue;
      if(action==='其他调整' && !/\b(?:I|we)\b|我|重启了|重装了|重置了/.test(phrase))continue;
      const next=tail.slice(after.length).match(/^[.!?。！？;\n；]+\s*[^.!?。！？;\n；]{0,175}[.!?。！？]?/)?.[0]??'';
      const nextSentence=next.replace(/^[.!?。！？;\n；]+\s*/u,'');
      const continuation=/^(?:then I|I (?:also |now )?(?:bought|got|tried|ordered)|ended up ordering|another|my other|I wish|furthermore)\b/i.test(nextSentence)
        || (!outcomeUnknown.test(nextSentence) && !bad.test(nextSentence) && !good.test(nextSentence))
        ? next.slice(0,1) : next;
      const start=pos-before.length;
      const quote=body.slice(start,start+phrase.length+continuation.length).trim();
      // A symptom used to explain why an action was tried is not an outcome.
      // Read the following clause unless the author says “fixed it with…” or “even with…”.
      const prior=/even with (?:a |an |the )?\s*$/i.test(before) ? before.slice(-110).split(/[,，]/u).at(-1)! : before.match(/fixed (?:it|this|that) with .{0,22}$/i)?.[0] ?? '';
      const effectClause=after.split(/\b(?:because (?:my|the old)|to see (?:whether|if)|in hopes? of|hoping (?:it|that))\b|希望|为了|看看能否/iu)[0];
      const resultWindow=prior+found[0]+effectClause+continuation;
      const neg=bad.exec(resultWindow);
      const posResult=good.exec(resultWindow);
      const combined=together.test(phrase) || actions.some(([other,re])=>other!==action&&re.test(phrase));
      let result:Result='unknown';
      if(neg && (!posResult || posResult.index>=neg.index && posResult.index<neg.index+neg[0].length))result='limited';
      else if(posResult && !outcomeUnknown.test(resultWindow)){
        result=neg || /but (?:I guess|only|still)|一开始|后来又|暂时|部分改善/i.test(resultWindow)?'mixed':combined?'combined':'helped';
      }
      const detail=result==='unknown'?'':neg?.[0] ?? posResult?.[0] ?? '';
      let reason=reasons[result];
      if(result==='combined' && /shoe rotation|rotating|轮换/iu.test(quote))reason='同时轮换了鞋款，无法单独判断袜厚的作用。';
      if(result==='limited' && /minimal change|little (?:change|difference)|变化很小/iu.test(detail))reason='调整后变化很小，不能当作问题已经解决。';
      if(result==='limited' && /too (?:tight|narrow)|ridiculously narrow|太紧|太窄/iu.test(detail))reason='实际试过后仍觉得挤。';
      if(result==='limited' && /too loose|swimming in|太松/iu.test(detail))reason='调整后反而有松动感。';
      if(result==='helped' && /more stability|更稳/iu.test(detail))reason='当事人感到更稳，未说明是否还有其他问题。';
      const note:ReportCase={evidenceId:entry.id,title:action,quote,tone:result==='combined'?'mixed':result,
        label:labels[result],reason,highlights:[found[0],...(detail && quote.includes(detail)?[detail]:[])]};
      return {action,result,entry:note,detail};
    }
  }
  return undefined;
}

export function reviewRemedies(rows:Material[]):DecisionReview {
  const seen=new Set<string>();
  const reviews:Trial[]=[];
  for(const row of rows){
    if(seen.has(row.entry.id))continue;
    seen.add(row.entry.id);
    const candidate=trial(row);
    if(candidate)reviews.push(candidate);
  }
  const byAction=actions.map(([name])=>({name,items:reviews.filter(row=>row.action===name)}))
    .filter(group=>group.items.length).sort((a,b)=>b.items.length-a.items.length);
  const shown:DecisionReview['groups']=[];
  let left=8;
  for(const {name,items} of byAction){
    if(!left)break;
    const outcomes=(['helped','combined','limited','unknown','mixed'] as const).flatMap(k=>{
      const matches=items.filter(x=>x.result===k);
      return matches.length?[{k,matches}]:[];
    });
    const priority:Result[]=outcomes.some(o=>o.k==='helped') ?
      ['helped','limited','unknown','combined','mixed'] : ['combined','limited','unknown','mixed','helped'];

    const display=[...outcomes].sort((a,b)=>priority.indexOf(a.k)-priority.indexOf(b.k));
    const examples=display.map(({matches})=>{
      // Prefer the passage that gives the clearest outcome with less unrelated context.
      return [...matches].sort((a,b)=>a.entry.quote.length-b.entry.quote.length)[0].entry;
    }).slice(0,Math.min(left,3));
    left-=examples.length;
    shown.push({title:name,description:outcomes.map(({k,matches})=>labels[k]+' '+matches.length+' 条').join(' · '),items:examples});
  }
  const matchedIds=reviews.map(x=>x.entry.evidenceId);
  const count=reviews.length;
  const uncertain=reviews.filter(r=>r.result==='unknown').length;
  const context=byAction.map(g=>g.name+' '+g.items.length+' 条').join('、');
  const wide=reviews.filter(r=>r.action==='宽楦'),socks=reviews.filter(r=>r.action==='厚袜');
  const contrast=(items:Trial[])=>items.some(x=>x.result==='limited')&&items.some(x=>x.result==='helped'||x.result==='combined');
  const both=contrast(wide)&&contrast(socks);
  const onlyCombined=socks.some(s=>s.result==='combined') && !socks.some(s=>s.result==='helped');
  const stability=wide.some(r=>r.result==='helped' && /more stability|更稳/iu.test(r.detail));
  const stillNarrow=wide.some(r=>r.result==='limited' && /narrow|tight|太窄|太紧/iu.test(r.detail));
  const headline=stability && stillNarrow && onlyCombined ?
    '换宽楦后，有人觉得更稳，也有人仍嫌窄。厚袜的改善反馈伴随其他调整。' :
    '先分清是挤脚还是松动。换宽楦和穿厚袜都有人报告改善，也有人仍然不适。';
  return {
    status:!count?'not_detected':count===uncertain?'insufficient':'partial',
    headline:!count?'本批原文中未找到能确认已经做过的调整。':both?
      headline:
      count===uncertain?'能确认尝试过'+byAction[0].name+'，还不能判断效果。':
      '先核对'+byAction[0].name+'后的实际体验，再决定是否推荐同样的调整。',
    basis:count?'找到 '+count+' 条实际尝试记录，涉及'+context+'。'+(uncertain?uncertain+' 条未说明效果。':''):'',
    missing:count?'这些经历没有统一的对照条件，不能据此估计成功率。':'还需要本人已经做过的调整和调整后的反馈。',
    action:!count?'补充使用者描述实际尝试的原话。':wide.length?'把鞋头宽度、前后长度和后跟锁定分开追问，记录同款、同码下的变化。':
      '按同一问题追问调整前后的区别，并记录是否同时换过其他条件。',
    groups:shown,matchedIds,
    method:['按中英文动作词和相邻原话核对。包括实际选购和试穿，缺少结果时单列。排除意向、建议和未执行的计划，隐含表达可能漏判。','每条原文按一种主要调整归组，同一条中的多项调整不能拆成多次成功。各组数量涵盖所有匹配原文，每类效果只列一例，合计最多八条。'],
    nextSteps:socks.some(s=>s.result==='combined')?['让试穿者保持同一双鞋和系带方式，再比较袜厚，避免把轮换鞋款等改变算作厚袜的单独效果。']:[],
  };
}
