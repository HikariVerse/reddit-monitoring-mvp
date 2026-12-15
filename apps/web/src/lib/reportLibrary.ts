import type {ReportFilters} from '../api/reports';
export type LibraryState = Omit<ReportFilters,'limit'> & {compare?:string};
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export function parseLibrary(search:string, projectId?:string):LibraryState {
  const p = new URLSearchParams(search);
  const select = <T extends string>(param:string, values:readonly T[]) => values.find(x=>x===p.get(param));
  const id = (key:string)=>uuid.test(p.get(key)??'') ? p.get(key)! : undefined;
  const before=id('before');
  const pair=p.get('compare')?.split(',')??[];
  return {
    template:select('template',['commerce','industry','custom','social']),
    origin:select('origin',['manual','scheduled']),
    mode:select('mode',['pure_data','partial_llm','llm_verified']),
    projectId, before, after:before ? undefined : id('after'),
    search:p.get('q')?.trim().slice(0,120)||undefined,
    compare:pair.length===2 && pair.every(x=>uuid.test(x)) && pair[0]!==pair[1] ? pair.join(',') : undefined,
  };
}

export function libraryPath(s:LibraryState) {
  const qp=new URLSearchParams({view:s.projectId?'reports':'list'});
  for(const [key,value] of Object.entries(s)) if(value) qp.set(key==='search'?'q':key,value);
  return (s.projectId?'/projects':'/reports')+'?'+qp;
}

export function openFromLibrary(id:string,s:LibraryState,hash='') {
  const query=libraryPath(s).split('?')[1];
  return '/reports/'+encodeURIComponent(id)+'?'+query+hash;
}

// Rebuild from a closed set of filters. Never navigate to a caller-supplied return URL.
export function reportReturnPath(search:string){
  const p=new URLSearchParams(search);
  const project=p.get('projectId');
  const view=p.get('view');
  if(view==='reports' && project && uuid.test(project)) return libraryPath(parseLibrary(search,project));
  return view==='list' ? libraryPath(parseLibrary(search)) : '/reports?view=list';
}
