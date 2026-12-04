import { useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  LayoutDashboard,
  LayoutTemplate,
  Monitor,
  Smartphone,
  Tablet,
} from 'lucide-react';
import ProductionApp from '@/App';
import { LangContext, type Lang } from '@/i18n/translations';
import { PRESET_THEMES, computeThemeVariables } from '@/styles/themes';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { LAB_DATASETS } from './data/datasets';
import { LAB_CONTENT_SETS, getLabContentSet } from './data/labContent';
import {
  setActiveLabSnapshot,
  setLabRole,
  setLabContentSet,
  getLabUnimplemented,
  type LabRole,
} from './adapters/mockFetch';
import { WorkbenchPreview } from './views/WorkbenchPreview';
import { ChartLabView } from './views/ChartLabView';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
  },
});

const VIEWPORT_OPTIONS = [
  { id: 'full', label: '自适应', width: '100%', icon: Monitor },
  { id: '1920', label: '1920', width: '1920px', icon: Monitor },
  { id: '1440', label: '1440', width: '1440px', icon: Monitor },
  { id: '1280', label: '1280', width: '1280px', icon: Monitor },
  { id: '1024', label: '1024', width: '1024px', icon: Tablet },
  { id: '768', label: '768', width: '768px', icon: Tablet },
  { id: '390', label: '390', width: '390px', icon: Smartphone },
] as const;

const QUICK_ROUTES = [
  { path: '/explore', label: '智能探索' },
  { path: '/app/feed', label: '资讯' },
  { path: '/projects', label: '研究项目' },
  { path: '/content', label: '原文检索' },
  { path: '/workspace', label: '收藏查询' },
  { path: '/sources', label: '来源运维' },
  { path: '/admin/queue', label: '审核队列' },
  { path: '/settings', label: '系统设置' },
  { path: '/assistant', label: 'AI 助手' },
  { path: '/reports', label: '报告(占位)' },
] as const;

function LabShell() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'full' | 'workbench' | 'charts'>('full');
  const [barOpen, setBarOpen] = useState(false);
  const [role, setRole] = useState<LabRole>('owner');
  const [datasetId, setDatasetId] = useState<string>(LAB_DATASETS[0].id);
  const [themeId, setThemeId] = useState<string>(PRESET_THEMES[0].id);
  const [viewportId, setViewportId] = useState<string>('full');
  const [lang, setLang] = useState<Lang>('zh');
  const [appMountKey, setAppMountKey] = useState(0);
  const [contentSetId, setContentSetId] = useState<string>('real');
  const [unimplemented, setUnimplemented] = useState<Array<{ path: string; count: number }>>([]);

  const activeContentSet = useMemo(() => getLabContentSet(contentSetId), [contentSetId]);

  const activeDataset = useMemo(
    () => LAB_DATASETS.find((d) => d.id === datasetId) ?? LAB_DATASETS[0],
    [datasetId],
  );

  setActiveLabSnapshot(activeDataset);

  // 未实现的模拟 API 必须明确暴露，避免页面「看起来正常」但实际未被验证
  useEffect(() => {
    const sync = () => setUnimplemented(getLabUnimplemented());
    sync();
    const timer = window.setInterval(sync, 2000);
    return () => window.clearInterval(timer);
  }, [tab, role, datasetId]);

  useEffect(() => {
    // Default full-workbench entry to /explore if currently at root /
    if (tab === 'full' && window.location.pathname === '/') {
      window.history.replaceState(null, '', '/explore');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [tab]);

  useEffect(() => {
    const palette = PRESET_THEMES.find((p) => p.id === themeId) ?? PRESET_THEMES[0];
    if (tab === 'full') {
      // 完整工作台模式：正式 ThemeProvider 从 localStorage 读取主题，
      // 因此写入后通过 remount 让 17 套主题真实生效（含 syncWorkbench 两条分支）。
      try {
        localStorage.setItem('siftline.themeId', palette.id);
        localStorage.setItem('siftline.syncWorkbenchTheme', 'true');
      } catch {
        /* ignore storage errors */
      }
      setAppMountKey((k) => k + 1);
      return;
    }
    const vars = computeThemeVariables(palette, true);
    const root = document.documentElement;
    for (const [key, val] of Object.entries(vars)) {
      root.style.setProperty(key, val);
    }
  }, [themeId, tab]);

  const handleRoleChange = (nextRole: LabRole) => {
    setRole(nextRole);
    setLabRole(nextRole);
    void qc.invalidateQueries();
  };

  const handleContentSetChange = (nextId: string) => {
    setContentSetId(nextId);
    setLabContentSet(nextId);
    void qc.invalidateQueries();
  };

  const navigateFullRoute = (path: string) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const langCtx = useMemo(
    () => ({
      lang,
      setLang,
      t: (en: string, zh: string) => (lang === 'en' ? en : zh),
    }),
    [lang],
  );

  const viewportWidth = VIEWPORT_OPTIONS.find((v) => v.id === viewportId)?.width ?? '100%';

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--wb-canvas,#f4f6f4)] text-foreground">
      {/* 实验室横幅：明确标识当前内容样本是否为合成，避免把模拟数据误认为真实研究结果 */}
      {activeContentSet.synthetic && (
        <div
          role="status"
          className="sticky top-0 z-[95] flex flex-wrap items-center gap-2 border-b border-warning/30 bg-warning-surface px-4 py-1.5 text-[12px] text-warning"
        >
          <strong className="font-semibold">Design Lab 合成数据</strong>
          <span>当前内容样本为实验室模拟，非真实研究数据。</span>
          <span className="text-warning/80">{activeContentSet.description}</span>
        </div>
      )}

      {/* Main Content — 底部留白避免被浮动工具栏遮挡 */}
      <div className="mx-auto" style={{ width: viewportWidth, maxWidth: '100%', paddingBottom: barOpen ? 220 : 64 }}>
        {tab === 'full' ? (
          <ProductionApp key={appMountKey} />
        ) : (
          <LangContext.Provider value={langCtx}>
            <main className="p-4">
              {tab === 'workbench' ? (
                <WorkbenchPreview dataset={activeDataset} />
              ) : (
                <ChartLabView dataset={activeDataset} />
              )}
            </main>
          </LangContext.Provider>
        )}
      </div>

      {/* Collapsible Floating Design Lab Bar */}
      <aside
        aria-label="Design Lab Controls"
        className="fixed right-3 bottom-3 z-[90] max-w-[calc(100vw-24px)] rounded-xl border border-border bg-card/95 shadow-lg backdrop-blur-sm"
      >
        <div className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="flex items-center gap-2">
            <FlaskConical size={15} className="text-primary" />
            <span className="text-xs font-bold tracking-tight">SIFTLINE Design Lab</span>
            <Badge variant="outline" className="text-[11px]">离线沙盒</Badge>
          </div>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setBarOpen((v) => !v)}
            title={barOpen ? '收起实验工具栏' : '展开实验工具栏'}
          >
            {barOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            <span>{barOpen ? '收起' : '工具栏'}</span>
          </Button>
        </div>

        {barOpen && (
          <div className="grid gap-2 border-t border-border px-3 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant={tab === 'full' ? 'default' : 'outline'}
                onClick={() => setTab('full')}
              >
                <LayoutDashboard size={12} />
                <span>完整工作台</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant={tab === 'workbench' ? 'default' : 'outline'}
                onClick={() => setTab('workbench')}
              >
                <LayoutTemplate size={12} />
                <span>探索对比</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant={tab === 'charts' ? 'default' : 'outline'}
                onClick={() => setTab('charts')}
              >
                <BarChart3 size={12} />
                <span>Chart Lab</span>
              </Button>

              {tab === 'full' && (
                <label className="ml-1 flex items-center gap-1">
                  <span className="text-muted-foreground">角色:</span>
                  <Select
                    controlSize="sm"
                    value={role}
                    onChange={(e) => handleRoleChange(e.target.value as LabRole)}
                  >
                    <option value="owner">所有者 (owner)</option>
                    <option value="admin">管理员 (admin)</option>
                    <option value="viewer">访客 (viewer)</option>
                    <option value="guest">未登录 (guest)</option>
                  </Select>
                </label>
              )}

              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">样本:</span>
                <Select
                  controlSize="sm"
                  value={datasetId}
                  onChange={(e) => {
                    setDatasetId(e.target.value);
                    void qc.invalidateQueries({ queryKey: ['explore'] });
                  }}
                  className="max-w-[180px]"
                >
                  {LAB_DATASETS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              </label>

              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">内容样本:</span>
                <Select
                  controlSize="sm"
                  value={contentSetId}
                  onChange={(e) => handleContentSetChange(e.target.value)}
                  className="max-w-[210px]"
                >
                  {LAB_CONTENT_SETS.map((set) => (
                    <option key={set.id} value={set.id}>
                      {set.label}
                    </option>
                  ))}
                </Select>
              </label>

              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">主题:</span>
                <Select
                  controlSize="sm"
                  value={themeId}
                  onChange={(e) => setThemeId(e.target.value)}
                  className="max-w-[140px]"
                >
                  {PRESET_THEMES.map((th) => (
                    <option key={th.id} value={th.id}>
                      {th.nameZh}
                    </option>
                  ))}
                </Select>
              </label>

              <div className="flex items-center gap-1">
                {VIEWPORT_OPTIONS.map((v) => {
                  const Icon = v.icon;
                  return (
                    <Button
                      key={v.id}
                      type="button"
                      size="xs"
                      variant={viewportId === v.id ? 'default' : 'outline'}
                      onClick={() => setViewportId(v.id)}
                      title={v.label}
                    >
                      <Icon size={12} />
                      <span>{v.label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>

            {tab === 'full' && (
              <div className="flex flex-wrap items-center gap-1 border-t border-border/60 pt-2">
                <span className="mr-1 text-muted-foreground">快捷页面:</span>
                {QUICK_ROUTES.map((r) => (
                  <Button
                    key={r.path}
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => navigateFullRoute(r.path)}
                  >
                    {r.label}
                  </Button>
                ))}
              </div>
            )}

            {unimplemented.length > 0 && (
              <div
                role="status"
                className="border-t border-border/60 pt-2 text-[11px] text-danger"
              >
                <div className="font-semibold">
                  未实现的模拟 API（{unimplemented.length}）— 相关区域无法在此验证
                </div>
                <ul className="mt-1 max-h-24 space-y-0.5 overflow-auto pl-3">
                  {unimplemented.map((u) => (
                    <li key={u.path} className="list-disc">
                      {u.path} ×{u.count}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LabShell />
    </QueryClientProvider>
  );
}
