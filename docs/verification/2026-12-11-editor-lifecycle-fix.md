# 系统弹窗生命周期修复验证

完成日期：2026-12-11。实施从 2026-12-10 开始，用户于次日要求继续完成验证。范围承接[已提出的五类弹窗方案](../plans/2026-12-10-editor-lifecycle-fix.md)，对应[U1／U2 复查证据](2026-12-09-dp005-ui-review.md)。基线 d80ad4f 加此前未提交的 DP-005、迁移恢复与选项弹窗修复，原改动保留。

## 行为与实现

部门、用户、角色、菜单表单在异步校验之前取得提交锁，校验／提交期间锁定编辑与关闭，finally 恢复。校验失败先恢复控件再定位错误字段。显式 disabled 属性也合并 saving，避免 Element Plus 的局部 false 覆盖表单禁用状态。角色授权表格在表单外，其勾选、范围选择和导航分别禁用，事件处理同时拒绝提交／加载期间变更。

五类弹窗本地 close() 统一调用 useUnsavedChanges 返回的 confirmDiscard，路由离开确认也复用该入口。每个组件仅维护自己的待确认任务；会话结束／卸载时结束 Promise 并调用该确认实例的关闭句柄。使用 Element Plus 2.14.0 消息函数提供的实例操作，不调用全局 close()，避免误关其他组件确认。重复确认复用等待，实例关闭最多发起一次。

保留普通取消后的草稿、错误后输入、创建幂等键及原 expected version。用户模式包括新增、分配角色、密码重置；选项请求序号和关闭／卸载失效逻辑保持原样。没有改后端 API、授权、迁移、契约或依赖。

## 实际环境与检查

Node 24.22.2、pnpm 10.33.4、MySQL 8.4.7，真实 Chromium／Vite 页面。启动前核验 APP_ENV=test、INSTANCE_ID=dev-platform-test、dev_platform_test／devplatform_test 和本机目标 127.0.0.1:13307。恢复停止的 dev-platform Colima profile，只使用独立测试 MySQL；迁移准备使用既有命名锁入口。所有账号、部门、角色及菜单均为随机构造夹具，trace／自动截图关闭。

| 检查 | 结果 |
| --- | --- |
| pnpm typecheck | 前后端通过 |
| pnpm build:server | 通过 |
| pnpm build:web | 通过，11 项任务成功 |
| pnpm lint | 通过；修正测试定位后再次检查通过 |
| pnpm check:boundaries | 通过 |
| oxfmt／oxlint 单独检查 apps/admin-web/tests/fixtures/editor-guard-probe.ts | 通过；该夹具位于 src 外，不计入生产入口 |

## 新增浏览器回归

`tests/e2e/editor-lifecycle.spec.ts` 共 16 项，分阶段全部通过：首次全文件执行 12 项通过；修正测试选择操作后，userRoles 两项、grants 两项定向复测通过。不将首次失败记录伪装为一次全绿。

- 七种表单模式各验证两项：部门、角色、菜单、用户新增、用户分配角色、用户重置密码、角色授权。
- 慢 POST 请求期间，逐个验证可编辑 input／textarea／switch／checkbox 均禁用，取消按钮也禁用。模拟 503 后控件恢复；重试请求正文与原请求完全相同，创建幂等键不变；重试真实后端成功，断言对应数据库结果。
- 本地关闭确认选择「继续编辑」保留草稿；再次打开确认后在真库撤销会话，通过真实用户信息请求触发失效，实际进入登录页，旧确认框消失，账号输入可点击。
- 校验失败不关闭草稿，字段解除锁定，错误字段获得焦点。
- src 外浏览器夹具挂载真实 composable；组件卸载后 Promise 返回 false、所属确认消失，其他组件的独立确认仍保留。没有通过 Mock 替代该生命周期断言。

执行命令：

- `pnpm exec playwright test tests/e2e/editor-lifecycle.spec.ts --trace off`：初轮 12 通过／4 失败，2.6 分钟。
- `pnpm exec playwright test tests/e2e/editor-lifecycle.spec.ts --grep 'userRoles:|grants:' --trace off`：用户分配两项通过；授权两项仍为夹具定位问题。
- `pnpm exec playwright test tests/e2e/editor-lifecycle.spec.ts --grep 'grants:' --trace off`：授权两项通过，14.5s。

失败诊断：测试最初仅填筛选词并按键，没有可靠选择用户角色；补充展开、选项可见、选中标签断言并关闭下拉后，两项通过。授权原生 checkbox 输入不可直接点击，改为点击可见 label 并断言实际 checked；同时修正 has 定位的相对作用域。没有修改业务来迁就测试，也没有移除／放宽断言。

## 原功能回归

| 命令 | 实际结果 |
| --- | --- |
| pnpm exec playwright test tests/e2e/departments.spec.ts tests/e2e/option-loaders.spec.ts --trace off | 17 项通过（部门 2、选项 15），1.9 分钟 |
| pnpm exec playwright test tests/e2e/session.spec.ts --grep '正常导航取消\|角色表单\|有草稿时\|草稿离开确认\|退出导航被' --trace off | 7 项通过，33.1s |

相关原场景覆盖：真实增改删、引用删除保护、409 草稿保留与刷新、幂等重试、选项迟到成功／失败／finally、失败重开、用户模式切换和卸载；正常导航取消、保存中会话失效、退出网络失败、已打开路由确认、其他守卫取消后的退出重试。

新增 16 项与原功能 24 项合计 40 个不同浏览器场景已通过，其中新增测试按前述分阶段复测完成。没有重复计入失败或同一场景的重测。

## 验证边界

本轮没有重跑全部后端集成、迁移故障矩阵、认证 CLI、远程 CI、全主题／尺寸视觉矩阵或依赖安全扫描。此前迁移补修结果仍独立保留，未计作本轮重测。没有提交 Git、生产迁移或发布，DP-006—008 仍不在范围内。

## 收尾与状态

U1／U2 已修复并完成上述验证，模块说明、历史复查链接和 TODO 已同步。测试夹具已清理，Playwright 启动的服务退出，测试 MySQL 停止并保留卷，其他项目容器未操作；Colima profile 保留运行。所有原有未提交改动保留。
