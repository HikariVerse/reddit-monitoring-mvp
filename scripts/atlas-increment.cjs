const fs=require('node:fs'),assert=require('node:assert/strict')
module.exports=async ({call,base,sleep})=>{
 const records=[]
 for(const month of ['09','10']){
  const parent=records[0]?.study
  const intent={question:'Shokz 在跑步时有哪些佩戴和环境音反馈？',topic:'Shokz',depth:'quick',strategy:parent?'extend':'fresh',baseStudyId:parent,objective:'analysis',modelPolicy:'off',scope:{sourceMode:'archive',includeComments:true,fromUtc:'2026-08-01T00:00:00Z',toExclusiveUtc:'2026-'+month+'-01T00:00:00Z'}}
  const plan=await call('/research/plans',intent)
  const submit={intent,planToken:plan.planToken}
  await assert.rejects(call('/research/runs',{...submit,planToken:submit.planToken+'x'},'bad-plan-token'),/409/)
  const x=await call('/research/runs',submit,'no-model-increment2-'+month)
  for(let i=0;i<180;i++){
   const {run:r}=await call('/reports/runs/'+x.runId)
   if(['ready','failed','needs_action','pure_data_ready','canceled'].includes(r.state)){
    console.log(month,r.state,r.stageLabel,r.errorMessage)
    assert(r.stepProgress.studyId)
    const d=await call('/research/studies/'+r.stepProgress.studyId)
    assert.equal(+d.usage.calls,0)
    if(parent)assert(d.parent===parent && d.quality.delta)
    records.push({run:r.id,state:r.state,study:d.id,parent:d.parent,windows:d.quality.evidence,delta:d.quality.delta,calls:d.usage.calls,invalidPlanRejected:true})
    fs.writeFileSync(base+'increment.json',JSON.stringify(records,null,2))
    break
   }
   await sleep(3200)
  }
  assert.equal(records.length,parent?2:1)
 }
}
