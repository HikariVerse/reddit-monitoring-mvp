// Public event links open the drawer without loading WorkbenchShell.
import '../../styles/workbench-ui.css';
import { Drawer, DrawerContent, DrawerTitle } from '../ui/drawer';
import { aiLabel, displayEventDate, eventStatuses, eventTypes, sourceTiers } from './aiReading';
import { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Compass, Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import { useAiEventDetailQuery } from '../../api/ai-client';
import { useI18n } from '../../i18n/translations';
import { safeHttpUrl } from '../../lib/sourceLabels';
import { BriefExport } from '../BriefExport';

interface AiEventDrawerProps {
  eventId: string | null;
  onClose: () => void;
  onSelectEvent: (eventId: string) => void;
  onFollow?:(vendor:string)=>void;
  onOpenContent?: (contentId: string) => void;
}

export function AiEventDrawer({ eventId, onClose, onSelectEvent, onOpenContent,onFollow }: AiEventDrawerProps) {
  const { t, lang } = useI18n();
  const [renderNow] = useState(() => Date.now());
  const detailQ = useAiEventDetailQuery(eventId);
  const lastEventRef = useRef(detailQ.data);
  if (detailQ.data) lastEventRef.current = detailQ.data;
  const [share, setShare] = useState<'copied' | 'failed'>();
  useEffect(() => {
    if (!share) return;
    const timer = window.setTimeout(() => setShare(undefined), 2400);
    return () => window.clearTimeout(timer);
  }, [share]);
  const ev = eventId ? detailQ.data : lastEventRef.current;
  const copyShareUrl = async () => {
    if (!eventId) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/ai?event=${encodeURIComponent(eventId)}`);
      setShare('copied');
    } catch {
      setShare('failed');
    }
  };

  return (
    <Drawer open={!!eventId} onOpenChange={open => { if (!open) onClose(); }}>
      <DrawerContent className="ai-drawer" closeLabel={t('Close drawer', '关闭详情抽屉')} aria-describedby={undefined}>
        <header className="ai-drawer__head">
          <DrawerTitle className="ai-drawer__title"><ShieldCheck size={16} />
            {t('Release details', '发布详情')}
          </DrawerTitle>
          <button type="button" className="ai-pill-btn" onClick={copyShareUrl} aria-live="polite">
            {share === 'copied' ? <Check size={13} /> : <Copy size={13} />}
            {share === 'copied' ? t('Copied', '已复制链接') : share === 'failed' ? t('Retry copy', '复制失败，重试') : t('Copy link', '复制链接')}
          </button>
        </header>

        <div key={eventId} className="ai-drawer__body">
        {detailQ.isLoading ? (
          <p style={{ color: 'var(--ds-text-secondary)', fontSize: 13.5 }}>{t('Loading event details...', '正在加载详情...')}</p>
        ) : detailQ.isError ? (
          <div role="alert">{t('Unable to load event. ', '未能加载事件。')}
            <button type="button" className="ai-pill-btn" onClick={() => void detailQ.refetch()}>{t('Retry', '重试')}</button>
          </div>
        ) : !ev ? (
          <p style={{ color: 'var(--ds-text-secondary)', fontSize: 13.5 }}>{t('Event not found or unpublished.', '事件不存在或已撤回。')}</p>
        ) : (
          <>
            <div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: 'var(--ds-selected)' }}>
                  {ev.vendorName}
                </span>
                <span style={{ fontSize: 12, padding: '3px 9px', borderRadius: 999, border: '1px solid var(--ds-border)' }}>
                  {aiLabel(eventTypes, ev.eventType, t)}
                </span>
                <span style={{ fontSize: 12, padding: '3px 9px', borderRadius: 999, border: '1px solid var(--ds-border)' }}>
                  {aiLabel(eventStatuses, ev.eventStatus, t)}
                </span>
              </div>
              <h2 style={{ margin: '0 0 8px', fontSize: 21, lineHeight: 1.3 }}>{ev.title}</h2>
              {(lang === 'zh' ? ev.summaryZh || ev.summaryEn : ev.summaryEn || ev.summaryZh) && (
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: 'var(--ds-text-secondary)' }}>
                  {lang === 'zh' ? ev.summaryZh || ev.summaryEn : ev.summaryEn || ev.summaryZh}
                </p>
              )}
            </div>

            <div className={'ai-follow state-'+ev.eventStatus}>
              <strong>{aiLabel(eventStatuses,ev.eventStatus,t)} · {displayEventDate(ev,t)}</strong>
              <p>{ev.eventStatus==='announced_future' ? t('Announced only. Confirm availability before relying on this date.','这是预告。实际开放情况需再核对官方公告。'):
                ev.eventStatus==='deprecated'?t('Deprecation may precede retirement. Check migration deadlines.','弃用后可能暂时可用，请核对迁移截止日。'):
                ev.eventStatus==='retired'?t('Retired. Check replacements before use.','已下线，请核对替代版本。'):
                  t('A release entry describes that date. Check later changes below.','发布记录对应当时状态，当前可用性需结合后续变更核对。')}</p>
              {ev.effectiveOn && <p>{t('Effective','生效日期')} · {ev.effectiveOn}</p>}
              {ev.publishedAt && <p>{t('Catalog checked','台账核验于')} · {ev.publishedAt.slice(0,10)}
                {renderNow-Date.parse(ev.publishedAt)>90*86400000 && t(' · over 90 days ago',' · 距今已超过 90 天')}</p>}
            </div>
            <div className="ai-inline-actions">
              <BriefExport kind="ai" id={ev.id}/>
              <button
                type="button"
                className="ai-pill-btn"
                onClick={() => {
                  const q = [ev.vendorName, ev.title.slice(0, 32)].filter(Boolean).join(' ');
                  onClose();
                  window.location.assign(`/explore?q=${encodeURIComponent(q)}`);
                }}
              >
                <Compass size={13} />
                <span>{t('Deep Explore', '深度探索此事件')}</span>
              </button>
              {onFollow && <button type="button" className="ai-pill-btn" onClick={()=>onFollow(ev.vendorSlug)}>
                {t('Filter calendar and updates','日历与公告只看')} {ev.vendorName}
              </button>}
            </div>
            <div className="ai-drawer__meta-grid">
              <div className="ai-drawer__meta-card">
                <div style={{ fontSize: 11, color: 'var(--ds-text-secondary)', marginBottom: 2 }}>{t('Event Date', '事件日期')}</div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>
                  {displayEventDate(ev, t)}
                </div>
              </div>
              <div className="ai-drawer__meta-card">
                <div style={{ fontSize: 11, color: 'var(--ds-text-secondary)', marginBottom: 2 }}>{t('Source Tier', '来源级别')}</div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{aiLabel(sourceTiers, ev.sourceTier, t)}</div>
              </div>
              {ev.officialAnnouncedOn && (
                <div className="ai-drawer__meta-card">
                  <div style={{ fontSize: 11, color: 'var(--ds-text-secondary)', marginBottom: 2 }}>{t('Announced On', '官宣日期')}</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>{ev.officialAnnouncedOn}</div>
                </div>
              )}
              {ev.availableFrom && (
                <div className="ai-drawer__meta-card">
                  <div style={{ fontSize: 11, color: 'var(--ds-text-secondary)', marginBottom: 2 }}>{t('Available From', '开放日期')}</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>{ev.availableFrom}</div>
                </div>
              )}
            </div>

            {Array.isArray(ev.keyChanges) && ev.keyChanges.length > 0 && (
              <div>
                <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700 }}>{t('Key Changes', '核心变更')}</h3>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.65 }}>
                  {ev.keyChanges.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}

            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700 }}>{t('Evidence', '原始证据')} · {ev.references.length}</h3>
              {ev.references.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--ds-text-secondary)', margin: 0 }}>{t('No source link. Confirm the announcement before relying on this entry.', '尚无可回查的来源链接，请先核实官方公告。')}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {ev.references.map((ref) => (
                    <div
                      key={ref.id}
                      className="ai-drawer__reference"
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: ref.role === 'primary' ? 'var(--ds-signal)' : 'var(--ds-text-secondary)' }}>
                          {ref.role === 'primary' ? t('Primary reference', '主要证据') : t('Supporting reference','补充证据')} · {ref.sourceTier}
                          {ref.verifiedAt && ' · '+t('Verified','核验于')+' '+ref.verifiedAt.slice(0,10)}
                        </div>
                        {safeHttpUrl(ref.url) && <div className="ai-ref-domain">{new URL(ref.url).hostname}
                          {ref.articlePublishedAt && ' · '+ref.articlePublishedAt.slice(0,10)}</div>}
                        <div className="ai-drawer__source">
                          {ref.title?.trim() && ref.title.trim() !== ref.url ? ref.title :
                            safeHttpUrl(ref.url) ? new URL(ref.url).hostname : t('Untitled reference', '未命名来源')}
                        </div>
                      </div>
                      <div className="ai-inline-actions">
                        {ref.contentId && onOpenContent && (
                          <button type="button" className="ai-pill-btn" onClick={() => onOpenContent(ref.contentId!)}>
                            <BookOpen size={13} /> {t('Read', '阅读正文')}
                          </button>
                        )}
                        {safeHttpUrl(ref.url) && (
                          <a
                            href={safeHttpUrl(ref.url)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ai-pill-btn"
                            style={{ textDecoration: 'none' }}
                          >
                            <ExternalLink size={13} /> {t('Source', '来源网站')}
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {ev.specs.length > 0 && (
              <div>
                <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700 }}>{t('Observed Specs & Pricing', '规格与价格观测（含来源与单位）')}</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {ev.specs.map((sp) => (
                    <div key={sp.id} className="ai-drawer__meta-card" style={{ fontSize: 12.5 }}>
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>
                        {sp.sourceNamespace} · {sp.observedAt.slice(0, 10)}
                      </div>
                      <dl className="ai-specs">
                        {sp.contextLength != null && <div><dt>{t('Context', '上下文')}</dt><dd>{sp.contextLength.toLocaleString()} tokens</dd></div>}
                        {sp.maxOutputTokens != null && <div><dt>{t('Max output', '最大输出')}</dt><dd>{sp.maxOutputTokens.toLocaleString()} tokens</dd></div>}
                        {[
                          [t('Input', '输入价格'), sp.inputPrice],
                          [t('Output', '输出价格'), sp.outputPrice],
                          [t('Cache read', '缓存读取'), sp.cacheReadPrice],
                        ].map(([label, price]) => price && <div key={label}>
                          <dt>{label}</dt><dd>{price} {sp.currency} / {sp.priceUnit}</dd>
                        </div>)}
                      </dl>
                      {sp.rawUnitNote && <div style={{ fontSize: 11.5, color: 'var(--ds-text-secondary)', marginTop: 2 }}>{sp.rawUnitNote}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {ev.versionChain.length > 1 && (
              <div>
                <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700 }}>{t('Model Version Lifecycle', '同模型版本演进链')}</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {ev.versionChain.map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      aria-current={node.id===ev.id?'step':undefined}
                      className={`ai-pill-btn ai-chain-link state-${node.eventStatus} ${node.id === ev.id ? 'is-active' : ''}`}
                      style={{ justifyContent: 'space-between', borderRadius: 10 }}
                      onClick={() => onSelectEvent(node.id)}
                    >
                      <span>{node.title} · {aiLabel(eventStatuses,node.eventStatus,t)}</span>
                      <span style={{ fontSize: 11.5, opacity: 0.8 }}>{displayEventDate(node, t)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
