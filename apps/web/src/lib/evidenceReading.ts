export type Passage={number:number;source:string;text:string;href:string;day?:string;matches?:string[]}
export function highlightedWords(text:string,terms?:string[]){
  const words=terms?.filter(t=>/^[a-z0-9\u4e00-\u9fff-]{2,50}$/iu.test(t)).sort((a,b)=>b.length-a.length)
  if(!words?.length)return [text]
  return text.split(new RegExp('('+words.join('|')+')','giu'))
}
export type Catalog={samples:Passage[];more:Passage[];catalog:number;sampled:boolean}
export type Reading=Omit<Catalog,'more'>&{points:{text:string;sources:number[]}[];reviewed:number}
export type Progress={
  stage:'catalog'|'select'|'retrieve'|'write'|'verify'|'check'
  count?:number
  purpose?:'relevant'|'alternative'|'broaden'
  round?:number
}
export function describeStep(event:Progress){
  const {stage,round,count,purpose}=event
  if(stage==='catalog')return '已读取 '+count+' 段可见摘录'
  if(stage==='select')return '第 '+round+' 轮 · 选择检索方式'
  if(stage==='retrieve')return (purpose==='alternative'?'寻找不同观点':purpose==='broaden'?'扩展材料范围':'检索相关原文')+' · '+count+' 段'
  if(stage==='write')return '根据 '+count+' 段摘录整理结论'
  if(stage==='verify')return '逐条核对结论与引用'
  return '复核资料版本和访问权限'
}
type Event=Progress|{stage:'complete';result:Reading}|{stage:'error';message:string}
export async function readInvestigation(response:Response,display:(step:Progress)=>void):Promise<Reading>{
  if(!response.body||!response.headers.get('content-type')?.startsWith('application/x-ndjson'))
    throw new Error('未收到可读取的任务进度，请检查网络。')
  const stream=response.body.getReader()
  const decoder=new TextDecoder()
  let tail=''
  try{
    for(;;){
      const {value,done}=await stream.read()
      tail+=decoder.decode(value,{stream:!done})
      const lines=tail.split('\n')
      tail=done?'':lines.pop()!
      for(const line of lines){
        if(!line.trim())continue
        const step:Event=JSON.parse(line)
        if(step.stage==='error')throw new Error(step.message)
        if(step.stage==='complete')return step.result
        display(step)
      }
      if(done)throw new Error('连接中断，未收到完整解读。没有自动重试，请核对用量。')
    }
  }finally{
    await stream.cancel().catch(()=>{})
    stream.releaseLock()
  }
}
