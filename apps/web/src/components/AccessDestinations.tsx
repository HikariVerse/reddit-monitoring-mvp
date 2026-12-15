import {ArrowUpRight} from 'lucide-react';
import {useI18n} from '../i18n/translations';
import './access-settings.css';

const paths={
  keys:'/settings?tab=keys',mcp:'/settings?tab=mcp',quota:'/settings?tab=quota',
  providers:'/sources?tab=providers',models:'/sources?tab=models',budgets:'/sources?tab=budgets&section=channels',
};
type Destination=keyof typeof paths;
export function AccessDestinations({active,admin,onNavigate}:{
  active:Destination;admin:boolean;onNavigate?:(path:string)=>void;
}) {
  const {t}=useI18n();
  const labels={
    keys:t('Server integration','接入平台 API'),mcp:t('Connect a personal assistant','连接个人 MCP'),
    quota:t('My plan & usage','查看个人用量'),models:t('Model endpoints','配置模型服务'),
    providers:t('Upstream credentials','配置采集供应商'),budgets:t('Collection limits','核对渠道预算'),
  };
  return <nav className="access-shortcuts" aria-label={t('Related settings','相关设置')}>
    {(Object.keys(paths) as Destination[]).filter(k=>k!==active && (admin || k==='quota'||k==='mcp')).map(k=>
      <a key={k} href={paths[k]} onClick={e=>{
        if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button!==0) return;
        e.preventDefault(); onNavigate(paths[k]);
      }}>{labels[k]}<ArrowUpRight size={13}/></a>)}
  </nav>;
}
