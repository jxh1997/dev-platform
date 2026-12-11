# DP-005 部门树实现与验证

日期：2026-12-09。基线：d80ad4f 加任务开始前已有的三处选项弹窗修复和对应测试／文档，原改动保留。用户明确确认当前 DP-005 计划；[批准范围](../plans/2026-12-09-dp005-departments.md)、[模块设计](../modules/system/departments/README.md)。本轮不提交 Git、不发布、不执行生产迁移。

> 后续复查发现的两项迁移校验问题已完成补修和本地验证：[复查证据](2026-12-09-dp005-review.md)、[迁移补修报告](2026-12-09-dp005-migration-fix.md)。下文保留原轮次实际通过记录，补修结果以新报告为准。

> 后续页面复查发现的两项状态问题已完成补修，并于 2026-12-11 验证收尾：[页面复查证据](2026-12-09-dp005-ui-review.md)、[页面补修报告](2026-12-11-editor-lifecycle-fix.md)。当前状态以 TODO 为准。

## 结果

新增部门表和前滚迁移、树／详情 API、创建／部分更新／删除、服务端菜单及管理页面。有效超级管理员逐操作 ALL 权限；普通角色不可获得新部门权限，手工遗留权限也不能越过服务层超级管理员检查。

固定安全行锁后重新鉴权，检查整棵树的循环及五层上限；有子节点不能删除。条件 version 写入检查受影响行数。审计、授权代次、幂等结果与部门变更同事务。父节点自引用外键 RESTRICT。

管理页面支持根／下级新增、编辑、删除、刷新与失败重试；失败／409 保留草稿和原 version，关闭脏表单需确认。父节点选项由已加载树计算，不引入另一组异步加载生命周期。契约由 DTO／Controller 生成。

## 实际验证

使用 Node 24.22.2、pnpm 10.33.4，本机专用 MySQL 8.4.7：APP_ENV=test、INSTANCE_ID=dev-platform-test、dev_platform_test、devplatform_test、127.0.0.1:13307。迁移使用本轮新建的 dev-platform-dp005-upgrade / dev-platform-dp005-empty 隔离项目与独立卷，端口 13308 / 13309，无客户数据。

| 命令／范围 | 结果 |
| --- | --- |
| pnpm typecheck | 前后端通过 |
| pnpm lint | 格式、正确性和既有 shell 范围通过 |
| pnpm check:boundaries | 通过 |
| pnpm build | server 与 web 构建通过，11 项任务成功 |
| pnpm api:generate | 从源 DTO 生成 OpenAPI 和前端类型 |
| pnpm exec tsx scripts/api.ts --check | 复用已构建 server，契约一致 |
| pnpm exec tsx --test tests/integration-cli.test.ts | 3 项通过；默认全套含 departments，非法筛选与非测试环境仍拒绝 |
| pnpm test:integration:run | 50 组通过：transport 3、records 7、identity 26、departments 14；31.82s |
| pnpm exec tsx tests/department-migration.ts empty | 全新空库回放全部历史、部门结构／权限／菜单／超级角色关联、唯一约束、FK、重入和客户标题／排序不覆盖均通过 |
| pnpm exec tsx tests/department-migration.ts upgrade | 上一结构升级通过；故意制造客户菜单标识冲突后失败且权限注册回滚，保留 DDL、消除夹具冲突后安全重试通过 |
| pnpm exec playwright test tests/e2e/departments.spec.ts --trace off | 2 项通过；真实增改删、子部门引用保护、409 草稿保留、加载重试、保存失败同键重试；23.9s |
| pnpm exec playwright test tests/e2e/authorization.spec.ts --trace off | 既有角色／用户／菜单配置与普通账号页面／直连 API 受限 1 项通过；42.8s |

部门 14 组额外覆盖：匿名／普通角色直连、字符串 ID、缺失／null／未知字段、空更新、超范围 ID、父节点不存在、循环、允许五层／拒绝六层、移动导致整棵子树超深、相同版本并发更新、并发互挂、移动与删除竞争、删除审计、同键幂等及异载荷冲突、审计失败的新增／更新／删除回滚、排队取得安全锁后重新鉴权、撤权后重放拒绝。故障注入产生的 500 为预期断言，没有关闭检查或删除断言。

已查看脱敏截图：`tmp/verification/dp005-departments.png`（忽略的本地产物）。深色主题 1280×720，树表父子缩进、按钮、菜单与文字可见；未执行所有主题／设备尺寸专项验收。

## 排查与证据边界

- 初次静态检查发现 Element Plus 不接受 null 选项值，改为 UI 空字符串并在提交时明确转为 parentId:null，复检通过。
- 迁移结构检查初版依赖 TypeORM 列元数据，但默认 collation 会被省略；改为 information_schema 校验，重建本轮隔离演练实例后，两种迁移路径均通过。
- 浏览器夹具最初直接重新导航与登录后路由恢复竞争，改走实际菜单；确认框退出动画期间通用 dialog 定位匹配两项，改为限定部门弹窗名称。最终两项同时通过，未改业务来迁就夹具。
- 保留先前未提交的选项弹窗修复；本轮角色授权组件仅额外过滤受保护的部门权限。

DP-006 用户部门与指定部门授权、DP-007 五种范围、DP-008 业务归属及引用删除保护尚未实施。本阶段只存在部门自引用，未伪造用户／业务引用能力，不代表 AC11 后续引用场景或 M1 整体验收完成。未跑远程 CI、生产迁移、发布或本次无关的 CLI 专项／全量旧浏览器套件。既有风险仍以 TODO 和原报告为准，本轮未重扫依赖安全。

## 环境收尾

本轮两个新建迁移演练项目及其独立卷已清理；13307 主测试 MySQL 停止且保留卷。其他项目的容器未操作。Playwright 启动的服务已退出。工作区变更保留，未创建提交。
