type Link = Record<string, unknown>;
const relations:Record<string, [string,string]> = {
  compare:['同句对照','Comparison'], switch:['换用','Switch'], choice:['备选','Alternatives'], co_mention:['仅共提','Co-mention'],
};
const states:Record<string, [string,string]> = {
  reported:['陈述','Statement'], question:['提问','Question'], considered:['考虑中','Considered'],
  planned:['计划中','Planned'], negated:['否定','Negated'], unconfirmed:['待核验','Unconfirmed'],
};

export function modelLink(row:Link,lang:'zh'|'en'='zh') {
  const i=lang==='zh'?0:1;
  const switching=row.relation_type==='switch';
  const separator=switching?'→':row.relation_type==='compare'?'vs':'·';
  const pair=[row.brand_a,row.model_a,separator,row.brand_b,row.model_b].filter(Boolean).join(' ');
  const intent=relations[String(row.relation_type)]?.[i];
  const state=switching && row.state==='reported' ? ['本人自述','Self-reported'][i] : states[String(row.state)]?.[i];
  const context=[intent,state].filter(Boolean).join(' · ') || '—';
  return {pair,context,label:pair+' · '+context};
}
