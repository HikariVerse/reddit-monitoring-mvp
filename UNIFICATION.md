# SIFTLINE 统一工作台

1. 主工程迁回完成。原工程 38 份变更的备份 7661f6b 与集成前 0f3b176 的 Git 文件树相同。基线 73e94aa。output/unified/backup.bundle 以 44a421a 为起点。design-lab.zip 原样保留。
2. 在工程根目录运行 ./Start-Siftline.ps1，重载时加 -Restart。新实例仅本机开放，工作台端口 16001、API 32001、PostgreSQL 55532、R4 19792。独立 Docker 卷，归档只读。迁入验收环境 13 份研究和 24 份报告，排除会话，表内容校验见 output/unified/db-check.json。数据库迁移必须遵守 .gitattributes 的 LF 行尾。切换前后服务互不写入对方数据库。
   
   runtime 下的本地密钥、模型、数据库备份及 Python 环境不入库。默认禁用模型与邮件，-Mode readonly 关闭 Atlas 写入。-Mode model 需要显式配置服务端 DEEPSEEK_API_KEY、累计 ATLAS_BUDGET_MICRO_CNY 和用户权益。不要将口令放入 Git、网页或命令参数。
