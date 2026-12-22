# SIFTLINE

**面向跨境电商的消费者洞察、智能报告与经营模拟实践平台。** 从海外买家社区（Reddit 归档、X）、行业资讯和研究项目中发现选品与退货线索，提炼 Listing 卖点与避坑红线，并在单品利润沙盘与 SaaS 商业化模拟中完成决策闭环。

- **跨境选品与报告工作台**内置 4 类电商实战任务包及电商市场研究、社媒舆情、行业简报与自定义报告模板，结果附带「Listing 卖点与退货红线决策卡」，支持导出离线交互 HTML。
- **单品利润与降退货模拟沙盘（`/simulator`）**支持 Amazon FBA / TikTok Shop / DTC 独立站单位经济核算、盈亏平衡 ACOS 红线、VOC 痛点改善增益模拟及本地两期 SKU 退货 CSV 复盘，并可从探索与报告一键带入价格与痛点参数。
- **SaaS 商业化模拟闭环（`/pricing`）**提供 Free / Pro / Team 透明订阅、跨境调研 ROI 测算器、模拟支付下单与真实 PostgreSQL 审批/配额策略联动。
- **多源数据与分析引擎**使用 PostgreSQL 管理在线数据与权限，经独立 R4 服务查询 Parquet 与 DuckDB，结合 AtlasLab 精读与 14 维统计面板提供可追溯原声证据。[核对源码与运行状态](docs/status.md)。

## 开始使用

本机选用完整 Compose 配置，按本机条件启用 GPU。轻量配置适用于资源受限的在线部署。启动、环境变量、测试和发布见[开发手册](docs/development.md#本机完整开发与验收)，归档入口见 [R4 使用说明](docs/r4-archive.md)。

开发从 [AGENTS.md](AGENTS.md) 开始。产品流程见[产品说明](docs/README.md)，用户入口见[导航与交互](docs/design.md)。本地交付和原始证据可从 `output/README.md` 查找。
