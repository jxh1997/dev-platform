# DevPlatform 开发 TODO

状态：**DP-001、DP-002.1审计及DP-002.2-A—E已完成；DP-003已完成；DP-004已提交（d80ad4f）；DP-005主链路及迁移、编辑、列表确认补修已验证（未提交）；其余风险处置与任务逐项待审核**。计划版本：PLAN-20261111 v1.0；更新：2026-12-11；当前提交基线：`d80ad4f`。

[总开发计划](docs/plans/2026-11-11-master-development-plan.md) · [验证与AC矩阵](docs/verification/2026-11-11-master-validation.md) · [文档快照](docs/plans/2026-11-11-document-baseline.json)。

## 现有基线（历史证据，不计作新增任务完成）

- 已有工程／迁移／ALL与SELF台账、认证授权及会话；具体范围见总计划§1。
- 已有通用后台与登录滑块；历史最新报告为30组集成、7项E2E，不是本次重新验证。
- 部门范围、文件、导入导出、任务、第二实例／升级恢复／性能仍未完成正式验收。

## 待办

未勾选=尚未完成，不代表已批准。每项详情、依赖和验收见编号链接；本清单是任务状态唯一入口，执行时更新状态、批准范围与证据，避免再造一份独立进度表。

### 收口

- [x] [DP-001 冻结差异与执行边界](docs/plans/2026-11-11-master-development-plan.md#dp-001)（P0） · 前置：无 · 状态：已验证／已交付（文档） · 证据：[DP-001决策与检查](docs/plans/2026-11-11-master-development-plan.md#dp-001-决策记录)
- [ ] [DP-002 依赖安全与许可闭项](docs/plans/2026-11-11-master-development-plan.md#dp-002)（P0） · 前置：DP-001（已完成） · 状态：A—E及新镜像已验证／2条glibc unknown仍阻断 · 证据：[现状审查](docs/verification/2026-11-12-dependency-review.md)
  - [x] DP-002.1 现状审计 · A-002已批准／已完成 · 证据：[报告与结构化数据](docs/verification/2026-11-12-dependency-review.md)
  - [x] DP-002.2-A 路由依赖定向修复 · A-003已批准／已验证 · 证据：[修复与验证报告](docs/verification/2026-11-12-router-dependency-fix.md)
  - [x] DP-002.2-B Web请求链 · A-004已批准／已验证 · [修复与验证证据](docs/verification/2026-11-12-request-dependency-fix.md)
  - [x] DP-002.2-C 同主版本依赖与构建链 · A-005已批准／已验证 · [修复与验证证据](docs/verification/2026-11-12-buildchain-dependency-fix.md)
  - [x] DP-002.2-D 模式解析跨主版本 · A-006已批准／已验证 · [修复与验证证据](docs/verification/2026-11-12-pattern-dependency-fix.md)
  - [x] DP-002.2-E Zod兼容与无修复版本处置 · A-007已批准／补丁修复已验证 · [报告与证据](docs/verification/2026-11-12-schema-merge-fix.md)
  - [ ] DP-002.3 发行物与许可闭项 · A-008／A-009已批准；新镜像验证通过／glibc unknown阻断 · [报告](docs/verification/2026-11-12-release-artifact-review.md)
    - [x] DP-002.3-a 应用运行依赖、实际bundle许可、镜像与真实链路验证 · A-008
    - [ ] DP-002.3-b 基础系统差异处置 · A-009已批准／实施验证完成／2条unknown待处置 · [实际结果与证据](docs/verification/2026-11-12-runtime-base-fix.md)
- [x] [DP-003 建立按风险选择的验证入口](docs/plans/2026-11-11-master-development-plan.md#dp-003)（P0） · 前置：DP-001（已完成） · 状态：A-010已批准／已验证／已提交（85f0bc1） · [报告](docs/verification/2026-11-13-dp003-test-groups.md)
### M1

- [x] [DP-004 认证与会话验收补齐](docs/plans/2026-11-11-master-development-plan.md#dp-004)（P0） · 前置：DP-001、DP-003 · 状态：A-011已批准／已实现／本地验证完成／已提交（d80ad4f） · [报告](docs/verification/2026-11-13-dp004-auth-acceptance.md)
- [x] [DP-005 部门树最小闭环](docs/plans/2026-11-11-master-development-plan.md#dp-005)（P0） · 前置：DP-001、DP-004 · 状态：具体计划及补修已批准／已实现／D1、D2及相关回归已验证（未提交） · [编辑补修](docs/verification/2026-12-11-editor-lifecycle-fix.md) · [扩大复查](docs/verification/2026-12-11-list-confirmation-review.md) · [修复验证](docs/verification/2026-12-11-list-confirmation-fix.md)
- [ ] [DP-006 用户部门与指定部门授权迁移](docs/plans/2026-11-11-master-development-plan.md#dp-006)（P0） · 前置：DP-005 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-007 五种逐操作范围统一落库](docs/plans/2026-11-11-master-development-plan.md#dp-007)（P0） · 前置：DP-006 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-008 台账归属转移与批量原子操作](docs/plans/2026-11-11-master-development-plan.md#dp-008)（P0） · 前置：DP-007 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-009 M1 门槛与范围回归](docs/plans/2026-11-11-master-development-plan.md#dp-009)（P0） · 前置：DP-004、DP-008 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
### M2

- [ ] [DP-010 字典类型与条目](docs/plans/2026-11-11-master-development-plan.md#dp-010)（P0） · 前置：DP-009 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-011 白名单公开参数](docs/plans/2026-11-11-master-development-plan.md#dp-011)（P0） · 前置：DP-009 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-012 登录／操作审计查询与保留](docs/plans/2026-11-11-master-development-plan.md#dp-012)（P0） · 前置：DP-009 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-013 受保护文件 Provider 与上传下载](docs/plans/2026-11-11-master-development-plan.md#dp-013)（P0） · 前置：DP-009、DP-011 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-014 文件清理认领与对账](docs/plans/2026-11-11-master-development-plan.md#dp-014)（P0） · 前置：DP-013 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-015 完整手工设备台账样例](docs/plans/2026-11-11-master-development-plan.md#dp-015)（P0） · 前置：DP-008、DP-010、DP-013 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-016 M2 组合验收](docs/plans/2026-11-11-master-development-plan.md#dp-016)（P0） · 前置：DP-010、DP-011、DP-012、DP-014、DP-015 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
### M3

- [ ] [DP-017 队列、解析依赖及 Worker 基线](docs/plans/2026-11-11-master-development-plan.md#dp-017)（P0） · 前置：DP-016、DP-002 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-018 隔离解析与导入预检](docs/plans/2026-11-11-master-development-plan.md#dp-018)（P0） · 前置：DP-017、DP-013、DP-010、DP-007 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-019 导入确认与终态幂等](docs/plans/2026-11-11-master-development-plan.md#dp-019)（P0） · 前置：DP-018、DP-012 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-020 任务受理与可靠投递记录](docs/plans/2026-11-11-master-development-plan.md#dp-020)（P0） · 前置：DP-017、DP-007、DP-012 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-021 投递器、租约与重试权威](docs/plans/2026-11-11-master-development-plan.md#dp-021)（P0） · 前置：DP-020 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-022 按权限导出与原子发布下载](docs/plans/2026-11-11-master-development-plan.md#dp-022)（P0） · 前置：DP-021、DP-015、DP-014 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-023 任务中心、重试与配额体验](docs/plans/2026-11-11-master-development-plan.md#dp-023)（P0） · 前置：DP-020、DP-022、DP-011 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-024 故障恢复、过期与容量控制](docs/plans/2026-11-11-master-development-plan.md#dp-024)（P0） · 前置：DP-019、DP-021、DP-022、DP-023 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-025 M3 阶段可靠性门槛](docs/plans/2026-11-11-master-development-plan.md#dp-025)（P0） · 前置：DP-024 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
### M4

- [ ] [DP-026 初始化工具与第二隔离实例](docs/plans/2026-11-11-master-development-plan.md#dp-026)（P0） · 前置：DP-025 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-027 CI 与发布阻断完善](docs/plans/2026-11-11-master-development-plan.md#dp-027)（P0） · 前置：DP-003、DP-002、DP-025 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-028 生产形态、最小权限与健康降级](docs/plans/2026-11-11-master-development-plan.md#dp-028)（P0） · 前置：DP-025、DP-002 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-029 同组数据库与文件备份恢复](docs/plans/2026-11-11-master-development-plan.md#dp-029)（P0） · 前置：DP-028、DP-024 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-030 定制客户升级与部分失败恢复](docs/plans/2026-11-11-master-development-plan.md#dp-030)（P0） · 前置：DP-026、DP-029、DP-027 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-031 性能与容量画像验收](docs/plans/2026-11-11-master-development-plan.md#dp-031)（P0） · 前置：DP-025、DP-028 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-032 交付包、管理员手册与效率记录](docs/plans/2026-11-11-master-development-plan.md#dp-032)（P0） · 前置：DP-026、DP-029、DP-030、DP-031 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-033 正式版 46 项签署与发布](docs/plans/2026-11-11-master-development-plan.md#dp-033)（P0） · 前置：DP-027、DP-028、DP-029、DP-030、DP-031、DP-032 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
### M5

- [ ] [DP-034 生成器元数据与配置边界](docs/plans/2026-11-11-master-development-plan.md#dp-034)（P1） · 前置：DP-033 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-035 完整生成包、预览、下载与历史](docs/plans/2026-11-11-master-development-plan.md#dp-035)（P1） · 前置：DP-034 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-036 三方再生成与中断保护](docs/plans/2026-11-11-master-development-plan.md#dp-036)（P1） · 前置：DP-035 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
### P1待议

- [ ] [DP-037 站内通知后端](docs/plans/2026-11-11-master-development-plan.md#dp-037)（P1） · 前置：DP-016 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
- [ ] [DP-038 重复统计展示公共组件](docs/plans/2026-11-11-master-development-plan.md#dp-038)（P1） · 前置：DP-016 · 状态：待审核／待前置 · 证据：尚无本任务实施证据
### P2排除

- [ ] [DP-039 扩展范围评估台账](docs/plans/2026-11-11-master-development-plan.md#dp-039)（不在本期） · 前置：无 · 状态：待审核 · 证据：尚无本任务实施证据

## 用户批准记录

DP-004批准A-011（2026-11-13）：用户在四批工作区提交归档后回复“继续”，承接已提交的DP-004具体方案与既定顺序；仅含本方案的认证／会话／CLI恢复与隔离验收，不含部门开发、生产恢复、发布或glibc修复。

DP-003批准A-010（2026-11-13）：用户在具体分组方案确认请求后回复“继续”；范围仅DP-003分组／夹具／命令／CI复用及约定验证，不含DP-004或部门与数据范围的具体实现。

| 批次 | 对应计划版本／任务 | 用户确认依据 | 批准时间 | 实际范围 |
|---|---|---|---|---|
| A-001 | DP-001；PLAN-20261111 v0.1方案 | 用户对逐项确认方案回复“确认” | 2026-11-12 | 仅冻结文档口径及执行边界；不含DP-002或后续业务编码 |
| A-002 | DP-002.1现状审计 | 用户回复“继续”，承接上一条审计范围确认 | 2026-11-12 | 审计／许可／可达性盘点与报告；不含依赖升级或锁文件改动 |

| A-003 | DP-002.2-A定向修复 | 用户对上一条具体修复与验证方案回复“确认” | 2026-11-12 | 仅router子依赖8.2.0→8.4.2、回归与约定验证；不含其他升级或发布 |

| A-004 | DP-002.2-B请求链修复 | 用户对B批四依赖及验证计划回复“确认” | 2026-11-12 | 仅B批四依赖及必要传递解析、回归／构建／集成／授权E2E；不含C／D／E或发行物发布 |

| A-005 | DP-002.2-C依赖与构建链修复 | 用户在B批交付及C批确认请求后回复“继续” | 2026-11-12 | 仅C批约定版本、必要家族／传递依赖与4处共享模型兼容适配；按计划构建／类型／集成／完整E2E；不含D／E或镜像发布 |

| A-006 | DP-002.2-D模式解析修复 | 用户在C批交付及D批确认请求后回复“继续” | 2026-11-12 | D批父依赖定向glob14.0.5／minimatch11.0.8、调用兼容／取消回归、两端构建／真库集成；不含E批实施或发行物发布 |

| A-007 | DP-002.2-E方案v1.0 | 用户对E批具体方案确认请求回复“继续” | 2026-11-12 | 定向Zod4升级、3份兼容安全补丁、安装与失效阻断／表单／构建／类型／真库／完整E2E；不含发行物或发布 |

| A-008 | DP-002.3发行物与许可验证 | 用户对发行镜像与许可证分发确认请求回复“继续” | 2026-11-12 | 应用运行依赖闭包／许可材料、两端镜像与独立运行／浏览器／本地扫描；不含新基础系统裁剪或接受未修复风险 |

## 阻塞与决策

2026-11-13 用户调整优先级：暂缓剩余两条glibc风险修复，依次推进DP-003、DP-004、部门及数据范围；不等于风险已修复、发布放行或后续具体实施方案已获批准。DP-003具体方案见上方链接。

本计划D01—D08处理结论见DP-001决策记录；密码／哈希与未分配记录策略已确认，具体历史映射在DP-006实施前审核；周投入和交付承诺仍待后续冻结。未决项只阻塞其相关任务，不能绕过安全门槛。

| A-009 | DP-002.3-b基础系统差异方案 | 用户对具体方案回复“继续” | 2026-11-12 | 仅固定Node来源最小系统、同分支Web安全更新及隔离镜像验证；不含自行回补glibc、生产发布或下一项业务开发 |

## 状态与变更约定

- 勾选前填写对应提交和验证证据；不能仅凭源码存在或历史测试通过勾选。
- 已批准、进行中、待验证、已验证、已交付按实际更新；阻塞时写原因／下一动作。
- 缺陷使用BUG-YYYYMMDD-NNN，关联DP、AC、复现和回归；修复后保存证据。
- 本计划变更保留任务ID与历史依据；正式版要46项P0通过，P1生成器另验4项。

当前阻断（2026-11-13）：A-009基础系统实施与验证已完成；2026-11-12新镜像扫描critical／high均为0，但2条glibc unknown仍阻断。今日厂商状态复核仍未列出修复包，见[复核与后续处置](docs/verification/2026-11-13-glibc-status-review.md)。今日未重扫；DP-002及正式发布不放行。

## 2026-11-13 提交归档

- 4569b3e：依赖约束、安全补丁、兼容适配及定向验证证据。
- 640bf35：最小运行层、发行许可材料、镜像验证及glibc风险记录。
- 85f0bc1：DP-003测试分组、入口保护、CI构建复用及本地验证证据。
- DP-003已勾选；DP-002仍未闭项，glibc修复按用户要求暂缓，发布门槛保留。DP-004仅归档待审方案，未授权或实施。
