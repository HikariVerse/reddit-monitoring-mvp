# 集成验收记录

> 本文保留原集成版本的运行结论。历史证据保存在原验收工作树的 `output/atlas/`，由本地生成，不随 Git 分发。当前版本见 [产品化执行记录](IMPLEMENTATION_STATUS.md)。

代码基线 0f3b176，主实现 3d66252。当前仅在本机测试租户开放。实测记录位于 `output/atlas/`。全量归档和原开发库均未写入。原双工程索引复核返回 Changed files []。

## 放行决定

|通道|结论|依据|
|---|---|---|
|读|本机开放|来源、主体、版本、过期、非法交集、删除、分页和原文偏移均有断言。|
|写|本机开放|签名计划、十次同键并发、改输入冲突、取消、快照复用、章节子版本、MCP 确认后写入与重放成功。|
|模型|关闭|两组共 18 次授权已全部使用。首轮有失败，未经独立双评。|
|周期|仅固定快照测试|暂停周计划手动触发，原有调度套件覆盖自然时槽、重复、修订、夏令时与权限。未实跑跨自然周的 Atlas 增量任务。|
|投递|关闭|本机模拟预览，真实邮件接口拒绝，运输层关闭。未对外发信。|

## R01–R14 核对

|编号|落地与结果|证据或边界|
|---|---|---|
|R01|从 44a421a 复制开发中的有效差异，建立独立分支。|原目录保持原分支。归档只读。|
|R02|新增 090、091 及严格请求合约。真实 Fastify 和迁移器覆盖空库、重复启动、并发和已有合成数据。|契约 `output/atlas/gate.json`。未取生产库副本。|
|R03|11 份历史资产、3 组筛选、10 个算子，330 次重算。11,009 行和 143 组共同串通过。|回放 `output/atlas/replay.json`|
|R04|真实主体缓存命中仍核权，伪造点、撤权、跨主体、过期与级联删除通过。|PG16 `output/atlas/pg-final.log`|
|R05|4 项研究共 24 个分析视图下钻，原生报告往返和 390px 页面无 JS 异常。|浏览器 `output/atlas/browser.json` · 原声 `output/atlas/evidence.png`|
|R06|8 月索引 80 条，9 月新增 80 条，增量最早 9 月 1 日、最晚 9 月 30 日。无外发。|增量 `output/atlas/increment.json`。只追加同版日期，未证明编辑删除与跨版本全量重算等价。|
|R07|既有 report_run、共享 token 额度、金额预留和逐步账本，实际触发过额度与频率限制。故障替身覆盖截断、超时、超支和禁止未知重发。|单测 `output/atlas/unit-final.log` · 故障演练 `output/atlas/pg-final.log`。支持取消与中断恢复，未增加手动暂停新状态。|
|R08|多事实、别名、语义去重、动作和证据核验，呈现可用的 Consumer 冲突信号。失败批隔离。|恢复 `output/atlas/recovery-14.json`。无双评精度证明，未覆盖全部跨行业错配。|
|R09|18 份原生 HTML 逐份校验标题。章节基于同一快照形成新报告，原件不变。|导出 `output/atlas/exports.json` · 原生报告 `output/atlas/native-report.png`|
|R10|三档、预览、任务深链与本地部署。只读禁网计算镜像成功推理 384 维。|容器 `output/atlas/container.log`。整题使用本机 Python，容器只测依赖及推理。|
|R11|助手摘要与引用、MCP 读取、拒写、撤销后 401、未确认拒绝、确认写入与幂等重放。|多入口 `output/atlas/channels.json` · 写入 `output/atlas/gate.json`|
|R12|原生定时器固定快照复用，禁寄送，披露覆盖范围。|计划 `output/atlas/schedule.json` · 模拟预览 `output/atlas/gate.json`|
|R13|矩阵、关系网络、桑基路径及表格。研究页显示完整分组，原生导出取前十组与代表引文。|矩阵 `output/atlas/条件对比.png` · 网络 `output/atlas/属性网络.png` · 路径 `output/atlas/实际行为.png`|
|R14|实切只读并恢复写入。模型与邮件继续关闭。296 项单测和 25 项 PG16 测试通过，类型和生产构建通过。|回滚 `output/atlas/rollback.json` · 前端构建 `output/atlas/web-delivery.log`。图表包有体积警告。|

## 研究原稿与成本

16/18 首次生成原生报告，其中两份仅说明证据不足。14/18 首次有实质发现。第 04 题从已留存的研究重建原生报告。第 15 题隔离 1 批 16 条后从原 run 继续，最终为部分稿。上述两题均不计首轮成功。第二组 8 题首次完成 7 题。滚刷、Oura 主题见过，本次问句虽新，仅作回归。问题由开发方拟定，无法当作独立出题的正式盲测。

账本与输入输出哈希 `output/atlas/results.json` 覆盖 5,254 个发言窗口、1,975 条保留事实、78 项发现、62 个图表配置。逐字核对事实引文，验证 441 次引用与 1,604 组统计的串数及发言数。727 次调用，1,649,422 tokens，已知无效返回 1 次，未知 0 次。单题最高 1.591412 元，单条最多发送 2 次。按验收费率估算本轮 4.984772 元，含前期合计 17.004692 元，以供应商账单为准。

|题号与问题|首轮|事实|图表|费用估算（元）|原生报告|
|---|---|---:|---:|---:|---|
|[01 户外跑步用 Shokz 骨传导耳机时，眼镜佩戴者反馈哪些夹压或稳固问题？给出可验证的试戴改动。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_dbdd293c-dc87-4a49-9e67-d762544c7db0)|证据不足 `output/atlas/frozen-v1-0.json`|0|0|0.027022|[打开](http://127.0.0.1:15989/reports/31d9aeda-8142-4c07-a337-a565025ad2ba)|
|[02 猫主人使用 Litter Robot 自动猫砂盆时，哪些传感器或清洁问题让他们实际改回普通猫砂盆？区分已做和打算。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_557a50db-389f-4192-b87c-3494d0ea08e6)|完成 `output/atlas/frozen-v1-1.json`|77|4|0.240112|[打开](http://127.0.0.1:15989/reports/d7b59095-1456-4663-bda7-e1082e432106)|
|[03 在地铁通勤中，Sony WH-1000XM5 与 Bose QuietComfort 耳机的舒适度和降噪取舍有什么直接对比和反例？](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_8a239b53-06a6-4b32-9f16-4689c4fcb5ac)|完成 `output/atlas/frozen-v1-2.json`|47|3|0.190326|[打开](http://127.0.0.1:15989/reports/b30d6fbc-8c33-4d08-9120-f48127269f0a)|
|[04 对常在夜间拍照的人，Pixel 和 iPhone 在肤色与运动模糊上有哪些相反评价？](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_d49d3b47-58c4-4354-93a5-61bf3ff948f5)|需操作 `output/atlas/frozen-v1-3.json`|15|2|0.067754|[打开](http://127.0.0.1:15989/reports/cdbb5578-88e0-4b40-8b7c-66a1242ad813)|
|[05 初次购买 espresso 意式咖啡机的家庭用户，哪些清洁和学习成本影响了选择？归纳验证机会及反例。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_c8976c3f-1d5b-4955-adff-e30013a5a756)|证据不足 `output/atlas/frozen-v1-4.json`|0|0|0.250512|[打开](http://127.0.0.1:15989/reports/8a8d9fc7-ba1e-4048-ac32-6d834015cd89)|
|[06 租房人购买 portable dishwasher 台式洗碗机时，水龙头适配障碍和不用改管的应对有哪些？](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_8dd49971-9e06-4f1c-b2b2-69e07c36b82c)|完成 `output/atlas/frozen-v1-5.json`|25|2|0.080562|[打开](http://127.0.0.1:15989/reports/0b9621db-beb2-414b-984f-755f883739dd)|
|[07 围绕 YouTube 广告拦截限制的讨论中，付费与放弃观看双方提出什么理由？按发言月份区分事件与推测。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_a5300b93-4a95-490c-939f-79c7e0fadba6)|完成 `output/atlas/frozen-v1-6.json`|18|3|0.117732|[打开](http://127.0.0.1:15989/reports/0ff6d5b5-e24c-4eca-a5d6-203d3d823d56)|
|[08 关于 Discord 年龄验证，能否证明大家都已经迁移到 Matrix？区分亲历迁移、反对意见和担忧。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_e35f77a6-18bf-4b29-bcdd-aae3c5efd22e)|完成 `output/atlas/frozen-v1-7.json`|49|4|0.116726|[打开](http://127.0.0.1:15989/reports/2aa85dd9-7ece-414f-9daa-83118a1129f6)|
|[09 长期使用 Kindle 阅读时，读者为什么在 Paperwhite 和基础款之间犹豫？关注重量、夜读和防水取舍，保留相反例子。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_8479369d-f134-4147-a471-ca0a3cea462e)|完成 `output/atlas/frozen-v1-8.json`|234|5|0.455086|[打开](http://127.0.0.1:15989/reports/c594624d-721c-4c68-8af6-cf19d7523c8d)|
|[10 对于白天在家远程办公的人，standing desk 升降桌的摇晃、线缆和习惯如何影响实际站立使用？找出能验证的产品改进。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_d9aca4d6-a327-4d5f-9fb7-fae73ec664ab)|完成 `output/atlas/frozen-v1-9.json`|136|5|0.312388|[打开](http://127.0.0.1:15989/reports/bd4ceaea-ef93-44aa-a4e8-dadc6e632cf7)|
|[11 宠物家庭选 robot vacuum 时，毛发缠绕和清理滚刷有哪些亲身经历？给出值得实测的改进。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_732c8523-ca4f-4d13-91fd-37dc772195a5)|完成 `output/atlas/frozen-v1-10.json`|23|2|0.108018|[打开](http://127.0.0.1:15989/reports/27347863-33c0-41fa-a4d7-6d0de44d4e42)|
|[12 通勤和出差有人同时考虑 Steam Deck 和 ROG Ally，他们对续航、重量和游戏兼容性的判断有哪些分歧？](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_ffa2738f-bf84-40bc-8f60-defb84b48c16)|完成 `output/atlas/frozen-v1-11.json`|185|5|0.366240|[打开](http://127.0.0.1:15989/reports/5d8130a7-0745-499a-9a62-8d9da2543761)|
|[13 消费者如何评价 Oura Ring 的订阅费用和睡眠反馈？哪些人已经取消或转用别的设备，哪些只是抱怨？](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_036fad16-341a-400e-851f-94a7744cd773)|完成 `output/atlas/frozen-v1-12.json`|261|6|0.458374|[打开](http://127.0.0.1:15989/reports/6c2f6f47-faee-4336-b2bd-863f4663023a)|
|[14 在用 air fryer 准备晚饭的人中，篮筐清洁和容量有什么使用门槛？给出能复现的测试。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_f470249d-317a-4c7c-a1c7-d05e4d5c19d8)|完成 `output/atlas/frozen-v1-13.json`|31|4|0.111290|[打开](http://127.0.0.1:15989/reports/c001b106-eebb-48c3-9b72-126b4b6cfdfc)|
|[15 为经常背电脑通勤的人设计 backpack，肩带、背部透气和电脑隔层有哪些冲突需求？对照正反例给出打样优先级。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_33233d84-1446-49df-89ee-841788b3152c)|失败 `output/atlas/frozen-v1-14.json`|685|5|1.591412|[打开](http://127.0.0.1:15989/reports/79030ee3-1358-4788-87a8-890e57be36e5)|
|[16 从有线转向无线鼠标时，Logitech 用户谈到了哪些电池和连接方面的实际取舍？](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_31354050-1b89-4ea7-95b8-de9f88143c6a)|完成 `output/atlas/frozen-v1-15.json`|23|3|0.089484|[打开](http://127.0.0.1:15989/reports/979baf58-a630-4394-8f34-f720a3a507bd)|
|[17 围绕 Netflix 广告套餐的讨论里，用户是否真的取消了订阅？按发言月份区分经历、推测和续订理由。](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_250be7c3-3f83-4f04-98ad-bcc63b0a0dbd)|完成 `output/atlas/frozen-v1-16.json`|99|5|0.253078|[打开](http://127.0.0.1:15989/reports/3935777e-6193-47bf-b07c-f5e5c90fc8c5)|
|[18 对 Duolingo 使用 AI 的争议，反对者和支持者各有什么具体论据？这些发言能证明用户大量流失吗？](http://127.0.0.1:15989/explore?view=atlas&studyId=atlas_cfce6b2d-5bbf-4df6-bc87-be0ba9dbaad4)|完成 `output/atlas/frozen-v1-17.json`|67|4|0.148656|[打开](http://127.0.0.1:15989/reports/b7c1606a-0329-4091-adcd-00902643094b)|

## 质量边界与待办

- 抽样材料 `output/atlas/review-samples.json` 含分层抽样 313 条，加入全部 71 条已行动记录去重后共 356 条。抽查发现 699c543fb7480c 描述外出备盆，不能计为已改回普通盆。699eac10a4decd 的充电建议需读后句，短引本身仅说明续航，品牌归属也需复核。逐字命中不等于语义准确。报告中的因果、总体判断和实际行为仍须人工复核。
- 顺序打乱的对照 `output/atlas/review-pairs.json` 源自关联 R4 基础面板和新快照。两者检索与抽样口径不同，部分基础面板分析量为零。未做同量同窗的独立旧版报告双评，不报告准确率、胜率或无人值守合格。下一轮需独立出题、冻结两个版本、两人评分并仲裁分歧。
- 本机延迟 `output/atlas/bench.json` 每类 30 次，摘要、回查、冷进程筛选 P95 分别 38、317、307 毫秒。未验证持续高负载、冷启动整题分位数、生产库迁移、跨租户放量或旧读链路相对回退幅度。
- 深度研究还需等 R4 基础分析运行。背包题含故障恢复约 807 秒。测试账号因触发日额度，仅在独立库临时提高报告额度至 60 次一天。该例外到期后恢复原配额，历史阅读不消耗报告额度。
- 复现入口见 [运行说明](ATLAS-INTEGRATION.md)。原始自动稿、测试账号和授权资产只保存在本机，Git 不含 output。不要用生产凭据运行测试脚本。
