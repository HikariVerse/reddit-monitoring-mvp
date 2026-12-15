import {Value} from '@sinclair/typebox/value'
import {SelectedReportScope} from '../../../../packages/contracts/src/report-selection'

// Do not put document identifiers, terms or raw text into browser history.
// The API verifies current membership again before using any of these ids.
const selections=new Map<string,SelectedReportScope>()
export function openSelectedReport(input:SelectedReportScope,onNavigate:(url:string)=>void){
  const key=crypto.randomUUID()
  const value=structuredClone(input)
  if(!value.term)delete value.term
  if(selections.size>=12)selections.delete(selections.keys().next().value!)
  selections.set(key,value)
  onNavigate('/reports/new?selection='+key)
}
export function selectedScope(key:string|null){
  const value=key&&selections.get(key)
  return Value.Check(SelectedReportScope,value)?value:undefined
}
export function clearSelectedReports(){
  selections.clear()
}
