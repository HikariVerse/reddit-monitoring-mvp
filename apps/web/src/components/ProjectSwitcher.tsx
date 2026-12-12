import { useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { formatProjectStudySamples } from '../../../../packages/contracts/src/projects';
import type { Project } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './ui/dialog';

export function ProjectSwitcher({ projects, selected, onSelect }: {
  projects: Project[];
  selected: Project;
  onSelect: (project: Project) => void;
}) {
  const { t, lang } = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'mine' | 'shared'>('all');
  const [open, setOpen] = useState(false);
  const text = query.trim().toLocaleLowerCase();
  const matches = projects.filter(p => !text || [
    p.name, p.description, p.research_goal,
    ...(p.data_summary?.source_labels ?? []), ...(p.data_summary?.platforms ?? []),
  ].join(' ').toLocaleLowerCase().includes(text));
  const groups = [
    { key: 'mine', label: t('My research', '我的研究'), items: matches.filter(p => !p.is_shared) },
    { key: 'shared', label: t('System shared', '系统共享'), items: matches.filter(p => p.is_shared) },
  ].filter(g => g.items.length && (filter === 'all' || filter === g.key));

  function summary(project: Project) {
    if (project.study_snapshot) return formatProjectStudySamples(project.study_snapshot, lang === 'zh' ? 'zh' : 'en');
    if (project.dataset_mode === 'source_filter') return t(`${project.source_ids.length} sources`, `${project.source_ids.length} 个绑定来源`);
    const count = project.data_summary?.item_count;
    return count == null ? t('No count yet', '暂无样本统计') : t(`${count.toLocaleString()} items`, `${count.toLocaleString()} 条样本`);
  }

  return <Dialog open={open} onOpenChange={next => {
    if (next) { setQuery(''); setFilter('all'); }
    setOpen(next);
  }}>
    <DialogTrigger ref={trigger} type="button" className="project-switcher-trigger"
      aria-label={t(`Switch project · ${selected.name}`, `切换项目 · ${selected.name}`)}>
      <span>{selected.name}</span><ChevronDown size={15} aria-hidden="true" />
    </DialogTrigger>
    <DialogContent className="project-switcher" initialFocus={search} finalFocus={trigger}>
      <DialogTitle>{t('Switch research project', '切换研究项目')}</DialogTitle>
      <input type="search" role="searchbox" className="wb-input" ref={search} value={query}
        onChange={event => setQuery(event.target.value)} aria-label={t('Search projects', '搜索项目')}
        placeholder={t('Name, description, platform or source', '搜索项目名称、说明、平台或来源')} />
      <div className="project-switcher-filters" role="group" aria-label={t('Filter projects', '筛选项目')}>
        {(['all', 'mine', 'shared'] as const).map(key =>
          <button type="button" key={key} className="ds-btn ds-btn--ghost" aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {key === 'all' ? t('All', '全部') : key === 'mine' ? t('My research', '我的研究') : t('System shared', '系统共享')}
          </button>)}
      </div>
      <div className="project-switcher-results">
        {!groups.length && <p role="status">{t('No studies match. Change keywords or category.', '没有匹配的项目，请更换关键词或分类。')}</p>}
        {groups.map(group => <section key={group.key} aria-label={group.label}>
          <h3>{group.label} · {group.items.length}</h3>
          <div className="project-switcher-cards">
            {group.items.map(p => <button type="button" key={p.id} className="project-switcher-card"
              aria-current={selected.id === p.id ? 'true' : undefined}
              onClick={() => { setOpen(false); if (p.id !== selected.id) onSelect(p); }}>
              <span className="project-switcher-copy">
                <span className="project-switcher-card-top">
                  <strong>{p.name}</strong>
                  {!p.can_edit && <small>{t('Read only', '只读')}</small>}
                </span>
                {(p.description || p.research_goal) && <span className="project-switcher-desc">{p.description || p.research_goal}</span>}
                <small>{summary(p)}</small>
              </span>
              {p.id === selected.id && <Check size={16} aria-hidden="true" />}
            </button>)}
          </div>
        </section>)}
      </div>
    </DialogContent>
  </Dialog>;
}
