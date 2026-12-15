export async function checkPicture(){
 const image=new Image()
 image.src=window.file
 await image.decode()
 const c=window.ec.getInstanceByDom(document.querySelector('[_echarts_instance_]'))
 const opts=c.getOption()
 const canvas=document.createElement('canvas')
 canvas.width=image.width
 canvas.height=image.height
 const ctx=canvas.getContext('2d')
 ctx.drawImage(image,0,0)
 const header=image.height-Math.round(c.getHeight()*2)
 if(header<=0 || image.width!==Math.round(c.getWidth()*2) || !ctx.getImageData(0,header,image.width,image.height-header).data.some((v,i)=>i%4===0&&v<160))throw Error('empty or cropped PNG')
 const original=new Image()
 original.src=window.sourceImage
 await original.decode()
 const actual=ctx.getImageData(0,header,image.width,image.height-header).data
 ctx.drawImage(original,0,0)
 if(original.width!==image.width || original.height!==image.height-header || !ctx.getImageData(0,0,original.width,original.height).data.every((v,i)=>v===actual[i]))throw Error('PNG body differs from chart')
 const {rows,rowEvidenceIds}=window.bound
 let points=0,anchored=0
 const id=window.bound.block.analysisId
 const series=opts.series
 for(const [k,s] of series.entries()){
  const graph=s.type==='graph'
  const data=graph?s.links:s.data
  for(const [i,v] of data.entries()){
   const y=typeof v==='number'?v:v?.value
   const expected=v?.evidenceId
   const row=rows[i]
   const value=()=>{
    if(id==='P01')return Number(row.documents??row.perMillion)
    if(id==='P03')return Number(row.documents??row[['median','p75','p90'][k]])
    if(id==='P04')return Number(row.score??row.documents??row.docs)
    if(id==='P06')return Number(row.delta??row.documents)
    if(id==='P07')return Number(k?row.baseline:row.documents)
    if(id==='P12')return Number(row.mentions??row.documents)
    if(id==='P13')return Number(row.co_documents??row.documents)
    if(id==='P14' && k===1)return parseFloat(row.demand)
    return Number(row.documents)
   }
   if(y!=null){
    if(s.type==='heatmap'){
     if(id==='P06' && !rows.some(r=>r.hour===y[0]+':00' && r.weekday===opts.yAxis[0].data[y[1]] && r.documents===y[2]))throw Error('heat mismatch')
     if(id==='P14' && !rows.some(r=>r.brand===opts.yAxis[0].data[y[1]] && r.attribute.startsWith(opts.xAxis[0].data[y[0]]) && Number(r.nsi)===Number(y[2].toFixed(2))))throw Error('nsi mismatch')
    }else if(s.type==='scatter'){
     if(!rows.some(r=>r.attribute.startsWith(v.name) && r.documents===y[0] && parseFloat(r.negRate)===y[1] && r.denominator===y[2]))throw Error('scatter mismatch')
    }else if(y!==value())throw Error('point value mismatch '+k+' '+i)
    points++
   }
   let index=i
   if(id==='P14' && s.type==='heatmap')index=rows.findIndex(r=>r.brand===opts.yAxis[0].data[y[1]] && r.attribute.replace(' (低样本)','')===opts.xAxis[0].data[y[0]])
   if(id==='P14' && s.type==='scatter')index=rows.findIndex(r=>r.attribute.replace(' (低样本)','')===v.name)
   if(index<0)throw Error('point missing table counterpart')
   const useSecond=(k===1 && (id==='P07'||id==='P14')) || (id==='P06' && row?.delta<0)
   const matching=useSecond?window.built.secondaryRefs?.[index]:rowEvidenceIds[index]
   if(y!=null && matching!==expected)throw Error('row binding mismatch '+k+' '+i)
   if(expected){
    if(!window.study.verified[expected])throw Error('unresolvable chart evidence '+k+' '+i)
    anchored++
   }
   window.opened=[]
   c.trigger('click',{componentType:'series',seriesType:s.type,seriesIndex:k,dataIndex:i,data:v,name:v?.name})
   if((window.opened[0]||undefined)!==expected||window.opened.length>1)throw Error('point click mismatch '+k+' '+i)
  }
 }
 return {series:series.map(s=>s.type),points,anchored,png:true}
}

export async function checkRows(format){
 const file=await window.file
 const {rows,columns,rowEvidenceIds}=window.bound
 const dom=[...document.querySelectorAll('tbody tr')]
 if(dom.length!==rows.length)throw Error('row count mismatch')
 const csv=v=>{
  const text=String(v??'').replace(/[\r\n]+/g,' ')
  return '"'+(/^[ \t]*[=+\-@]/.test(text)?"'":'')+text.replaceAll('"','""')+'"'
 }
 const lines=file.split(/\r?\n/).slice(-rows.length)
 let primary=0,secondary=0,values=0
 for(const [i,row] of rows.entries()){
   const actual=dom[i]
   const expected=columns.map(col=>format==='csv'?csv(row[col.key]):String(row[col.key]??'').replace(/[\t\r\n]+/g,' ')).join(format==='csv'?',':'\t')
   if(lines[i]!==expected)throw Error('export mismatch '+i)
   for(const col of columns){
    const cell=actual.querySelector('td[data-field="'+col.key+'"]')
    if(!cell || cell.textContent.replace(/^([\s\S]{90})…/,'$1')!==String(row[col.key]??'—'))throw Error('display mismatch '+i+' '+col.key)
    values++
   }
   const buttons=[...actual.querySelectorAll('td[data-field=actions] button:not([data-open-distribution])')]
   if(format==='csv'){
    window.opened=[]
    buttons.forEach(b=>b.click())
    const id=rowEvidenceIds?.[i]
    if(JSON.stringify(window.opened)!==JSON.stringify([id,window.built.secondaryRefs?.[i]].filter(Boolean)))throw Error('row binding mismatch '+i)
    if(id)primary++
    for(const ref of window.opened) if(!window.study.verified[ref])throw Error('reference unavailable '+i)
    secondary+=window.opened.length-(id?1:0)
   }
 }
 return {rows:rows.length,values,[format]:true,...(format==='csv'?{primary,secondary}:{})}
}
