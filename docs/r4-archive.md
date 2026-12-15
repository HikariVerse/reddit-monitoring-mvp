# R4 归档、分析与运行

R4 通过外置 DuckDB 只读访问分月 Parquet 与 SQLite FTS，并运行可选 Python 分析。PostgreSQL 保存业务、归档引用和研究快照。主线检查项目和来源权限后调用归档服务。

## 连接与研究

1. 运维使用已验证的 Reddit R4 推送来源，配置 `external_ingest` 和 `reddit-archive` 标签，关闭来源调度。用该活跃来源 UUID 配置 `ARCHIVE_ANALYSIS_SOURCE_ID`。普通用户需要显式来源授权，项目读取和编辑各自按服务端权限验证。
2. 在项目的「数据接入」检测归档连接，确认归档版本、可用月份、关键词或 Subreddit 与 UTC 时间窗。可用 AND/OR/NOT、引号短语和括号。预览后确认引用，同版本同范围可幂等复用。
3. 从项目或探索页进入过滤检索、样本分析和证据。原帖报告评论数与实际已归档数分别显示；已归档内容可能是精选或截断。撤销来源授权、暂停或变更版本后需要按实际状态重新验证，解除关联不改变归档。

归档根目录须为已准备好的分月包，每个包包含 `manifest.json`、`corpus/posts.parquet`、`corpus/comments.parquet` 与 `index/fts_*.sqlite`。保持同一版本文件静态。容器把目录只读挂载，独立凭证仅供主线与插件使用。跨节点使用私网、VPN 或 TLS。

## 检索、覆盖与正文读取

归档趋势按 UTC 汇总主检索在所选范围内的全部命中帖。二次召回、补充评论、站内合并、语义准入和样本上限只影响分析样本。每日原文回查只对应具备成员引用的集合。首尾不足整日的窗口、归档缺日和无法对账的序列不得当作连续完整观测。异常计算至少需要此前连续 7 个完整日，最多取 30 日，缺测或部分观测会重置历史。站内完整只指授权库内截至快照的检索范围，不能推断外部平台采全。

可在服务外运行 `python -m zst_archive.post_lookup <归档根目录> <独立索引目录> --with-comments` 生成主帖和评论的稀疏读取索引。不加末尾选项只构建主帖索引。索引含原文，使用与归档相同的访问限制，禁止提交、放入镜像或公开。构建器核对来源文件 SHA-256。主帖按从零连续的编号每 256 行一块，评论按主帖编号有序、每 512 行一块。每块记录首尾编号，回查跨块讨论时保留全串评论参与短语验证和排序，最后再截取展示条数。构建新月之前检查可用磁盘空间。

将 `ARCHIVE_POST_LOOKUP_HOST` 设为该目录，完整本机 Compose 只读挂载到 `/post-lookup`。独立进程通过 `ARCHIVE_POST_LOOKUP` 指向该目录。索引缺失、与清单不符或读取失败时回退 Parquet。短语等需要再验证的候选不超过 32,768 条时可以先读取对应块，较宽查询继续由 DuckDB 批量处理，最终使用同一范围和匹配条件。索引启用时，进程合并同一归档版本和筛选参数的并发读取，按最近使用时间保留至多 16 项、估算共 48 MiB 的归档选择结果，含评论的查询另核对评论文件状态。单项估算超过 24 MiB 时不缓存。结果不含用户站内资料、准入结果、研究标识或证据授权。更换包必须同时更新清单与版本。

## 运行与设备

优先用[本机完整 Compose](development.md#本机完整开发与验收)，它会把 API 指向 `http://archive:8765`。源代码运行时可在本机用 Python 3.11+ 安装插件 `python -m pip install "./plugins/zst-archive[analytics,balanced]"`，balanced 另需匹配的 spaCy 英文模型，镜像构建已提供该安装步骤。通过 `python -m zst_archive.cli inspect --archive-root <目录>` 检查归档。配置 `ARCHIVE_ROOT`、`ARCHIVE_SERVICE_TOKEN` 后在私有终端执行 `python -m zst_archive.service` 默认监听本机 `8765`。主线配置 `ARCHIVE_ANALYSIS_ENABLED=true`、`ARCHIVE_ANALYSIS_BASE_URL`、`ARCHIVE_ANALYSIS_SOURCE_ID`、`ARCHIVE_ANALYSIS_SERVICE_TOKEN`，最后一项与侧车 token 对应。

| 场景 | 设置与检查 |
|---|---|
| CPU | `ANALYTICS_ACCEL_MODE=off`。装分析依赖并提供 INT8 权重时走 CPU ONNX，基础统计可独立完成。资源不足或模型缺失时查看实际档位和降级状态。 |
| GPU | Compose GPU overlay 安装 GPU ONNX 和 CUDA 依赖，需要容器设备支持。 `auto` 或 `prefer_gpu` 探测 CUDA 和 FP16 权重。运行失败或显存不足时可回退 CPU，按实际元数据报告设备、权重和回退原因。 |
| 调优 | `BI_CPU_CORES=auto` 按有效逻辑线程减一。分析算子在任务边界重新分配预算，`BI_MAX_CONCURRENT_JOBS` 控制并发。`ARCHIVE_DUCKDB_THREADS=auto` 为其他查询槽保留基础额度，当前查询可借剩余额度，显式整数关闭借用。FTS 并行数受本次查询额度限制。BI 与检索分别调度，不能把预算等同于实际使用率。按内存和磁盘设置 `ARCHIVE_DUCKDB_MEMORY_LIMIT`、`ARCHIVE_DUCKDB_TEMP_LIMIT` 及并发。主线请求超时应覆盖归档超时。 |

对归档服务的已鉴权 `GET /health` 返回 `status` 和 `analytics`，含 `available`、`balancedReady`、面板与 `v2Runtime` 信息。探测结果、单次实际推理和历史样本性能分别记录。归档版本变化、来源无权限、召回超限或资源不足按返回状态处理，详情见[契约](contracts.md)。

旧推流使用独立授权。通过运维入口选择 `inspect`、`query`、`push`，先 dry-run，再使用限定该来源的 `ingest` Machine Key。推流批次和离线归档引用可依各自生命周期管理。


## 打包当前代码并复用已验证运行库

归档、模型、在线数据库与采集文件使用独立持久化挂载，随最新服务继续使用，不写入应用镜像。R4 镜像本身须包含当前 `analytics_core` / `zst_archive` 源码，避免镜像标签较旧但实际依赖宿主代码覆盖。

完整重建仍按原 Dockerfile 默认安装依赖。仅当本机已有已验证的分析/GPU运行镜像时，可显式复用其运行库，再复制当前源码；构建会校验 DuckDB/NumPy/ONNX、可选spaCy模型与CUDA执行器，不静默省略依赖：

```powershell
docker build -f plugins/zst-archive/Dockerfile --build-arg R4_RUNTIME_BASE=siftline-v3-archive:latest --build-arg REUSE_ANALYTICS_RUNTIME=true --build-arg INSTALL_ANALYTICS=true --build-arg INSTALL_BALANCED=true --build-arg INSTALL_GPU=true -t siftline-v3-archive:next plugins/zst-archive
```

首次复用的基础镜像按本机实际库存指定。切换前检查原环境、数据/模型挂载与空闲任务；切换后核对源码哈希、[新研究准入与旧快照回放协议](contracts.md#研究版本)、归档版本及实际GPU/CPU。清理历史镜像不清理资料目录；验证数据库先归档、逐表核对及恢复验证后再退役。
