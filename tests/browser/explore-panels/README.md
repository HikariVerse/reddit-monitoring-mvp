# 探索分析面板浏览器回归

从仓库根目录运行。默认使用匿名合成数据，不依赖数据库、付费模型或网络请求。Windows 默认使用 Edge，其他系统默认使用已安装的 Playwright Chromium。可通过 PANEL_BROWSER 指定已安装的浏览器通道。

```powershell
node tests/browser/explore-panels/verify.mjs
node --import tsx --test tests/unit/explore-panel-visuals.test.ts tests/unit/explore-panel-report.test.ts
```

脚本在内存里用 Vite 构建实际 ExplorePanelCard。为核对内部映射，仅在测试构建中记录卡片入参、次证据数组及 PNG 源图。遍历可见子视图及每个选择项，对照图点、实际表格 DOM、浏览器导出内容、原文按钮及双侧引用。ECharts 使用实例事件逐点检查，PNG 使用画布逐像素检查图体。数据为空时检查导出禁用。

## 使用实际研究快照

在本地目录提供 Python 适配器，接受参数 `研究名 --pipe`，仅向标准输出写单个 JSON 对象。对象包含 `query`、`sourceProfile`、`panels` 和 `verified`。前三项来自研究结果。最后一项为证据编号到已核验成员篇数的映射，适配器应事先逐页核对每组文档与原始研究索引，禁止仅复制声明数量。仅在受授权本机运行并避免将原文写入日志。

```powershell
$env:PANEL_FIXTURE='output/Explore_phase3_1214/charts/corpus.py'
$env:PANEL_RESULTS='output/Explore_phase3_1214/charts'
node tests/browser/explore-panels/verify.mjs audio shoes synthetic
```

PANEL_RESULTS 仅保存聚合计数和检查状态。可用 PANEL 指定要检查的面板编号，逗号分隔。局部运行应写到单独目录，防止覆盖完整验证结果。
