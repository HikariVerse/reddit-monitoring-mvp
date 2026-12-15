# 如何判断当前进展

[产品说明](README.md)介绍研究流程。[系统结构](architecture.md)和[业务契约](contracts.md)指向实现。当前任务决定优先级。

判断源码状态可用 `git status --short --branch`、`git log -1` 及相关路径的提交记录。判断运行状态看目标实例的镜像、配置、数据库迁移台账及实际请求结果。工作区、已提交代码与部署可能不同。

本机交付可从 `output/README.md` 按日期和版本查找，索引可能滞后。2026-12-02 的 [V3 交付记录](plans/v3-takeover.md)和[算法取舍](research/v3-algorithm-decisions.md)保留当时的验证范围与已知限制。
