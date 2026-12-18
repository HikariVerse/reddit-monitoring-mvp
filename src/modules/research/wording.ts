// The source span remains immutable. Do not promote intent to a completed event in a caption.
type Claim={mode?:string;argument?:string;relation?:{reason?:string}}
export function conflictingIntent(f:Claim){
 return !!f.relation&&f.mode==='意向'&&/已(?:经)?(?:完成|买|购|换|转|改用|退|取|停|续|支付|付费|订阅|卖|实施|使用)/.test(f.argument||'')
}
export function displayArgument(f:Claim){
 return conflictingIntent(f)?'仅陈述意向，完成状态待核':f.argument||''
}
