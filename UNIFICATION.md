# SIFTLINE 统一工作台

1. 主工程迁回完成。原工程 38 份变更的备份 7661f6b 与集成前 0f3b176 的 Git 文件树相同。基线 73e94aa。output/unified/backup.bundle 以 44a421a 为起点。design-lab.zip 原样保留。
2. 在工程根目录运行 ./Start-Siftline.ps1，重载时加 -Restart。新实例仅本机开放，工作台端口 16001、API 32001、PostgreSQL 55532、R4 19792。独立 Docker 卷，归档只读。迁入验收环境 13 份研究和 24 份报告，排除会话，表内容校验见 output/unified/db-check.json。数据库迁移必须遵守 .gitattributes 的 LF 行尾。切换前后服务互不写入对方数据库。
   
   runtime 下的本地密钥、模型、数据库备份及 Python 环境不入库。默认禁用模型与邮件，-Mode readonly 关闭 Atlas 写入。-Mode model 需要显式配置服务端 DEEPSEEK_API_KEY、累计 ATLAS_BUDGET_MICRO_CNY 和用户权益。不要将口令放入 Git、网页或命令参数。

## 入口与使用

3. 浏览器进入 http://127.0.0.1:16001/explore 。Free、Pro、成员权限和个人例外分别控制实际能力。当前销售方案的默认值见 093 迁移和研究权益定义。dailySmart 约束付费智能抽取，dailyDeep 约束深度研究，studyWindows 限制精读数。parallelStudies 控制并发，multiSource 控制已入库材料。studyCents 与 monthCents 的单位是分。个人例外可以置零，生效时段、UTC 当日及月内的用量均由服务端核对。
4. /explore 使用 ExplorePage 处理导航、ResearchSession 管理精读状态、ExploreInsightsWorkspace 展示原探索输入与工作台。旧 view=atlas 和 view=basic 只作兼容，已有的项目、查询、收藏和归档范围按原授权读取。统计任务可转入同主题精读，变更范围后须重新确认计划。选中固定文档时，修改条件后请核对是否需要重新选材。
5. 研究结果沿用固定工具栏与可搜索的左侧分组树。14 类数据面板和 7 个精读视角共 21 个菜单项。图表视角共 10 种算子，可用性与样本和核验状态有关。首次点击统计项会在本地用同一批精读片段计算，缓存于独立快照。历史独立统计样本单独标记。复算按版本化原文、来源授权与快照摘要校验，旧档只有日期时不补造小时。
6. 证据对照按发言求交集。一个讨论串可能同时包含多组发言。快照复用不增加样本，追加仅用于同版本归档。研究初稿的本地匹配只用于发现待核线索。套餐、预算均不能代替实际外发授权。
7. runtime/models/e5 用于 Atlas 本地检索，potion-int8、consumer-e5、v2-onnx 供原统计容器只读加载。该本机部署依赖现成镜像、本地 Python 环境、模型文件与配置，Git 不含这些资源。原始归档留在 D:/reddit-data/open-packages。已入库的 Reddit、Web 与 X 支持项目和手选资料。线上来源不与归档混算。移机应先重建依赖，核对模型校验值，再导入目标数据库。不要复制本机密钥。
8. 复验可运行 npm run typecheck、npm run lint、npm run build、npm run test:unit。数据库测试必须使用独立的 source_validation_ 测试库。Python 测试用 runtime/python/Scripts/python.exe -B -m unittest discover -s plugins/atlas-research。交付报告位于 output/SIFTLINE融合验收.html。回退可切换至旧实例，保留独立新卷。新卷产生的成果不会自动写回旧数据库。
