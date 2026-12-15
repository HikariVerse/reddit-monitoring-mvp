import { explorePanels, type ExploreFocus } from '../../../../../packages/contracts/src/explore';
import { useI18n } from '@/i18n/translations';
import { Select } from '../ui/select';

const choices = ['price','feedback','events'] as const;
const names = {
  price:['Price & purchase','价格与购买'],
  feedback:['Product feedback','商品评价'],
  events:['Spikes & events','异常与事件'],
} as const;

export function FocusName({value}:{value:ExploreFocus}) {
  const {t}=useI18n();
  return <>{t(names[value][0],names[value][1])}</>;
}

export function ExploreFocusPicker({value,change}:{value?:ExploreFocus;change:(value?:ExploreFocus)=>void}){
  const {t}=useI18n();
  return <label className="explore-depth">
    <span>{t('Analysis scope','计算范围')}</span>
    <Select controlSize="sm" value={value??''}
      onChange={e=>change(choices.find(v=>v===e.target.value))}>
      <option value="">{t('All topics','全部专题')}</option>
      {choices.map(v=><option key={v} value={v}><FocusName value={v}/></option>)}
    </Select>
  </label>;
}

export function FocusNote({value,eventsOnly}:{value:ExploreFocus;eventsOnly:boolean}){
  const {t}=useI18n();
  const note = value==='price' ? t('Uses purchase intent, amount roles and currency. Skips topic clustering.',
    '读取购买意向、金额用途和币种，跳过主题聚类。归一化价格需要完整分析服务。') :
    value==='feedback' ? t('Uses brand, model and sentence attribution. Detailed feedback requires the full analysis service.',
      '核对品牌、型号与同句评价。品牌和属性归属需要完整分析服务。') :
      t('Compares daily counts and event windows. Requires dated items and enough history.',
        '比较逐日讨论量与异常窗口。需要带日期的原文及足够的历史记录。');
  const count=explorePanels(value)!.length;
  return <p role="status" className="m-0 text-xs text-text-secondary">
    {eventsOnly && value!=='events' ? t('News only supports volume and quality checks for this topic.',
      '当前资讯来源仅计算讨论规模和去重质量。如需价格或评价，请添加社交来源。') :
      t('Up to '+count+' panels per source, including volume and quality. ','每个来源最多计算 '+count+' 项，包含规模与去重质量。')+note}
    {' '}{t('Only computed results are available to reports.','报告沿用已计算的内容。')}
  </p>;
}
