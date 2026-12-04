import { useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BarChart3, FlaskConical, LayoutTemplate, Monitor, Smartphone, Tablet } from 'lucide-react';
import { LangContext, type Lang } from '@/i18n/translations';
import { PRESET_THEMES, computeThemeVariables } from '@/styles/themes';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { LAB_DATASETS } from './data/datasets';
import { setActiveLabSnapshot } from './adapters/mockFetch';
import { WorkbenchPreview } from './views/WorkbenchPreview';
import { ChartLabView } from './views/ChartLabView';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
  },
});

const VIEWPORT_OPTIONS = [
  { id: 'full', label: '自适应全宽', width: '100%', icon: Monitor },
  { id: '1440', label: '1440px 桌面', width: '1440px', icon: Monitor },
  { id: '1024', label: '1024px 平板', width: '1024px', icon: Tablet },
  { id: '390', label: '390px 移动', width: '390px', icon: Smartphone },
] as const;

export function App() {
  const [tab, setTab] = useState<'workbench' | 'charts'>('workbench');
  const [datasetId, setDatasetId] = useState<string>(LAB_DATASETS[0].id);
  const [themeId, setThemeId] = useState<string>(PRESET_THEMES[0].id);
  const [viewportId, setViewportId] = useState<string>('full');
  const [lang, setLang] = useState<Lang>('zh');

  const activeDataset = useMemo(
    () => LAB_DATASETS.find((d) => d.id === datasetId) ?? LAB_DATASETS[0],
    [datasetId],
  );

  // Sync active snapshot for mock fetch immediately on render
  setActiveLabSnapshot(activeDataset);

  useEffect(() => {
    const palette = PRESET_THEMES.find((p) => p.id === themeId) ?? PRESET_THEMES[0];
    const vars = computeThemeVariables(palette, true);
    const root = document.documentElement;
    for (const [key, val] of Object.entries(vars)) {
      root.style.setProperty(key, val);
    }
  }, [themeId]);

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
    <QueryClientProvider client={queryClient}>
      <LangContext.Provider value={langCtx}>
        <div className="min-h-screen overflow-x-hidden bg-[var(--wb-canvas,#f4f6f4)] text-foreground">
          {/* Design Lab Control Bar */}
          <header className="sticky top-0 z-40 border-b border-border bg-card/95 px-4 py-2.5 backdrop-blur-xs">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2 pr-2">
                  <FlaskConical size={17} className="text-primary" />
                  <span className="text-sm font-bold tracking-tight">SIFTLINE Design Lab</span>
                  <Badge variant="outline" className="text-xs">纯前端离线环境</Badge>
                </div>

                <div className="flex items-center gap-1 rounded-md border border-border bg-muted/40 p-0.5">
                  <Button
                    type="button"
                    size="xs"
                    variant={tab === 'workbench' ? 'default' : 'ghost'}
                    onClick={() => setTab('workbench')}
                  >
                    <LayoutTemplate size={13} />
                    <span>工作台预览</span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={tab === 'charts' ? 'default' : 'ghost'}
                    onClick={() => setTab('charts')}
                  >
                    <BarChart3 size={13} />
                    <span>Chart Lab (P01–P14)</span>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">数据样本：</span>
                  <Select
                    controlSize="sm"
                    value={datasetId}
                    onChange={(e) => setDatasetId(e.target.value)}
                    className="max-w-[230px]"
                  >
                    {LAB_DATASETS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </Select>
                </label>

                <label className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">主题：</span>
                  <Select
                    controlSize="sm"
                    value={themeId}
                    onChange={(e) => setThemeId(e.target.value)}
                    className="max-w-[180px]"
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
                        <span className="hidden sm:inline">{v.id === 'full' ? '全宽' : v.id}</span>
                      </Button>
                    );
                  })}
                </div>

                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setLang((l) => (l === 'zh' ? 'en' : 'zh'))}
                >
                  {lang === 'zh' ? 'EN' : '中文'}
                </Button>
              </div>
            </div>

            <div className="mx-auto mt-1.5 flex max-w-[1440px] flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                当前样本：<strong className="text-foreground">{activeDataset.label}</strong> — {activeDataset.description}
              </span>
              <Badge variant={activeDataset.kind === 'real' ? 'secondary' : 'outline'}>
                {activeDataset.kind === 'real' ? '真实脱敏快照' : '边界模拟数据'}
              </Badge>
            </div>
          </header>

          {/* Preview Canvas */}
          <main className="mx-auto p-4" style={{ width: viewportWidth, maxWidth: '100%' }}>
            {tab === 'workbench' ? (
              <WorkbenchPreview dataset={activeDataset} />
            ) : (
              <ChartLabView dataset={activeDataset} />
            )}
          </main>
        </div>
      </LangContext.Provider>
    </QueryClientProvider>
  );
}
