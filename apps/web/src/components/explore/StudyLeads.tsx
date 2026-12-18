import {useState} from 'react';
import {CalendarDays,ChevronDown} from 'lucide-react';
import {useI18n} from '@/i18n/translations';
import {Button} from '../ui/button';
import {Popover,PopoverContent,PopoverTrigger} from '../ui/popover';

export function StudyDates({from,to,onApply}:{from:string;to:string;onApply:(from:string,to:string)=>void}) {
  const {t}=useI18n();
  const [open,setOpen]=useState(false);
  const [start,setStart]=useState(from);
  const [end,setEnd]=useState(to);
  const invalid=!!(start && end && start>end);
  const identical=start===from && end===to;
  const current=from||to?(from||'…')+' – '+(to||'…'):t('All dates','全部日期');
  return <Popover open={open} onOpenChange={next=>{setOpen(next);if(next){setStart(from);setEnd(to);}}}>
    <PopoverTrigger render={<Button type="button" size="xs" variant="outline" className="study-date-trigger"
      aria-label={t('Change result dates','更改结果日期')+' · '+current}/>}>
      <CalendarDays size={14}/>{current}<ChevronDown size={13}/>
    </PopoverTrigger>
    <PopoverContent align="end" className="study-date-popover w-80 max-w-[92vw] p-4">
      <form onSubmit={e=>{e.preventDefault();if(!invalid&&!identical){setOpen(false);onApply(start,end);}}}>
        <strong>{t('Research window · UTC','研究日期 · UTC')}</strong>
        <p>{t('Rerun the same query and sources with these dates.','保留关键词和来源，用新日期重新检索原文和分析结果。')}</p>
        <label>{t('From','开始日期')}<input type="date" value={start} max="9999-12-31" min="0001-01-01"
          onChange={e=>setStart(e.target.value)}/></label>
        <label>{t('Through','结束日期')}<input type="date" value={end} max="9999-12-31" min="0001-01-01"
          onChange={e=>setEnd(e.target.value)}/></label>
        {invalid && <span role="alert" className="text-danger">{t('End date must follow the start date.','结束日期不能早于开始日期。')}</span>}
        <div className="flex justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={()=>{setStart('');setEnd('');}}>{t('Clear dates','清除日期')}</Button>
          <Button type="submit" size="sm" disabled={invalid||identical}>{t('Update results','更新结果')}</Button>
        </div>
      </form>
    </PopoverContent>
  </Popover>;
}
