# DP-005 迁移边界修复与验证

日期：2026-12-09。用户明确确认本轮具体修复方案。对应 [复查 R1／R2](2026-12-09-dp005-review.md)。保留任务开始前的 DP-005 和选项弹窗改动；本轮没有 Git 提交、生产迁移或发布。

## 修复

- 新增 `packages/database/src/migration-recovery/department-recovery.ts`，在 DataSource 显式迁移清单中注册恢复包装层，名称仍为 `Departments1796774400000`、外层 transaction 仍为 false，已执行记录继续有效。
- 包装层只代理本次历史迁移的 getTable：从 information_schema.STATISTICS 按 INDEX_NAME、SEQ_IN_INDEX 读取真实索引列序，在克隆的 Table 元数据上恢复列顺序。没有把字段按字母排序，也没有修改物理索引或替换共享 QueryRunner 方法。
- 从 information_schema.COLUMNS 检查 code／name 的实际 CHARACTER_SET_NAME，必须为 utf8mb4。不兼容时在权限、菜单和 epoch 注册之前拒绝；不自动 ALTER 客户表。
- 历史迁移的字段／FK／唯一约束、事务与菜单冲突策略仍执行，不复制或重写历史注册 SQL。迁移入口继续使用既有命名锁保护。

历史文件 `packages/database/src/migrations/1796774400000-departments.ts` 修复前后 SHA-256 相同：

`fdaeda5131e63d88b6ac2a50ca3db0f9f075f9d5484050f5d8be3067b65f0e9d`

恢复包装层用于未记为成功的迁移。已成功的数据库不会因为换了包装类而重跑；本次不增加运行时结构扫描，也不修正已成功迁移后被外部改坏的客户库。

## 实际验证

Node 24.22.2、pnpm 10.33.4、MySQL 8.4.7。启动前确认 APP_ENV=test、INSTANCE_ID=dev-platform-test、专用 dev_platform_test／devplatform_test 和本机连接。新建 `dev-platform-dp005-fix-upgrade`（13308）及 `dev-platform-dp005-fix-empty`（13309），各自独立卷；没有使用客户数据或主测试库进行结构故障注入。

| 命令 | 实际结果 |
| --- | --- |
| pnpm build:server | 当前源代码构建通过 |
| pnpm typecheck | 前后端类型检查通过 |
| pnpm lint | 格式、正确性及既有 shell 范围通过 |
| pnpm check:boundaries | 通过 |
| pnpm exec tsx scripts/api.ts --check | 复用已构建 server，API 契约一致，无需重新生成 |
| pnpm exec tsx tests/department-migration.ts empty | 全新空库完整迁移在注入乱序元数据的情况下通过；其余新增否定／兼容用例通过 |
| pnpm exec tsx tests/department-migration.ts upgrade | 上一结构升级、菜单冲突回滚与中断重试通过；其余新增否定／兼容用例通过 |
| pnpm exec tsx tmp/verification/dp005-suite.ts | 使用既有集成分组入口指向本轮 13308 隔离实例，departments 14 组通过，3.04s |
| git diff --check | 通过 |

迁移用例保留在 `tests/department-migration.ts`，通过真实 MySQL 和带命名锁的 runDatabaseMigrations 验证：

1. 同一张正确表、同一批索引元数据倒序返回，冻结历史实现仍可复现误拒绝，恢复包装层则通过；空库迁移也执行了该注入，防止只测手工重入。
2. 将真实索引改为 `(sort,parent_id,id)`，包装层拒绝；拒绝后真实错误索引保持原样，未偷偷修正。
3. name 分别改为 latin1 和 utf8mb3，均被拒绝；拒绝后字符集保持原样。测试夹具自行恢复 utf8mb4 后可继续执行，中文及四字节字符「根部门😀」可无损往返。
4. 每个非法结构拒绝前后，权限、菜单、epoch、迁移成功记录均不变。
5. 原迁移名称只登记一次；已经成功的记录再次 run 时返回空结果，epoch 不增加，配置不重复注册。
6. 客户菜单标题／排序不覆盖、菜单标识冲突后权限注册回滚、DDL 保留后的重试、外键删除保护、唯一编码和数据保留继续通过。

升级用例打印的「部门菜单标识冲突」是预期失败断言；部门 14 组中的审计故障 500 也是故障注入断言。没有删除／弱化断言求绿。

## 验证边界与收尾

没有改页面、业务权限或 API，本轮未重复前端生产构建、浏览器套件、其他 36 组业务集成及认证 CLI 专项；前轮结果不计作本轮重跑。未执行远程 CI、生产操作、发布或依赖安全重扫。DP-006—008 不在本次范围。

本轮两个隔离实例和独立卷已清理，其他项目容器未操作。工作区和原有未提交改动保留。R1／R2 已修复并经上述范围验证，TODO 和模块说明已同步；这不代表 M1 整体验收或生产发布。
