# 台账编辑竞态与会话结束导航修复验证

状态：已实现／最终相关分组验证通过；首轮组合运行的单次登录失败未再次复现，见限制

日期：2026-12-08

基线：447dcbb 加任务开始时已有未提交改动，原有 DP-004、代理与认证状态修复均保留。

授权：用户确认本轮台账编辑竞态、会话结束与公共草稿守卫的具体修复方案。

## 改动与影响

### 台账打开请求按最后选择生效

`record-editor.vue` 为每次 startEdit 生成序号。只有当前序号的详情响应可设置 editing、表单和创建幂等键；旧响应／旧错误不修改当前表单。关闭或卸载递增序号，使待处理打开请求失效；保存中不接受新的打开操作。现有 API、版本保护、范围和字段白名单不变。

真实 API／MySQL 用例确认 A 慢 B 快后，保存只更新 B，A 保持原值；旧 A 返回失败时同样保持 B 的选择。关闭后迟到响应不重开窗口，新建表单为空；卸载后不弹出旧窗口。

### 会话结束优先于普通草稿保护

`session-state.ts` 增加明确的会话结束标记与 endSession。确认失效、成功退出及改密后的清理／跳转使用该边界；退出只有在实际到达登录页后才返回 true。其他守卫取消导航时，明确提示服务器已退出但页面跳转未完成，提供重试。

`use-unsaved-changes.ts` 在会话结束时放行，包括保存中；普通业务导航和浏览器关闭仍保护草稿。已打开的离开确认同时关闭并释放旧导航 Promise，不只是隐藏弹窗。退出请求网络失败不进入结束边界，保留凭证、表单和重试入口。

Element Plus 的 close() 不保证确认 Promise 结束，因此守卫使用确认结果与会话结束信号的 Promise.race。定向用例加强了旧导航须完成的断言；该场景从初次约 30 秒降至约 4 秒，最终完整回归中为 3.8 秒。

本轮未改变后端接口、DTO、权限、数据库结构、依赖或锁文件。

## 实际验证

环境：Node 24.22.2、pnpm 10.33.4、Chromium、真实 MySQL 8.4.7。启动前验证 APP_ENV=test、INSTANCE_ID=dev-platform-test、dev_platform_test 库、devplatform_test 专用账号及 127.0.0.1:13307。样本均为随机合成账号和台账。

| 命令／检查 | 实际结果 |
|---|---|
| `pnpm typecheck` | 最终 Vue 和后端 TypeScript 检查通过 |
| `pnpm lint` | 最终格式、correctness、shell 检查通过 |
| `pnpm exec oxlint --deny correctness apps/admin-web/src/store/auth.ts apps/admin-web/src/store/session-state.ts` | 补充根 lint 未包含的本轮 Store 文件，通过 |
| `pnpm exec oxfmt --check apps/admin-web/src/store/auth.ts apps/admin-web/src/store/session-state.ts` | 补充格式检查通过；两文件随后未再修改 |
| `pnpm build`、最终 `pnpm build:web` | Server 和 Web 构建成功，Web 11/11 任务通过；守卫 Promise 收尾加强后重新构建 Web 通过 |
| `pnpm check:boundaries` | 依赖及业务方法静态边界通过，不替代运行时授权审查 |
| `pnpm api:check` | Server 构建后 API 契约一致，本轮没有后端契约变化 |
| 会话新增边界定向运行 | 11 项通过；随后对确认框 Promise 收尾进一步加强并定向复测 1 项通过 |
| `pnpm exec playwright test tests/e2e/session.spec.ts --max-failures=1` | 最终 27/27 通过，约 1.5 分钟；包含原 16 项和新增 11 项，真实 API／MySQL 加传输故障夹具 |
| `pnpm exec playwright test tests/e2e/authorization.spec.ts tests/e2e/framework.spec.ts --trace off --max-failures=1` | 最终组合复测 3/3 通过，约 1 分钟；完整授权／首次改密、台账 CRUD／刷新和改密重新登录 |
| `pnpm exec tsx tests/integration.ts --group transport --group records` | 10 组通过：传输 3、台账 7，含范围、幂等、版本并发、审计回滚、数据表示和软删除 |
| `git diff --check` | 通过 |

新增 11 项覆盖：迟到详情成功、迟到详情失败、关闭后响应、卸载后响应、普通导航取消保留草稿、脏表单遇撤权、保存中遇撤权、带草稿成功退出、带草稿退出网络失败及重试、已有草稿确认框遇撤权、其他守卫取消退出导航时不伪报成功。

没有通过降低断言、强制点击或修改生产限流让测试通过。合成测试角色增加 SELF 更新／删除权限仅服务于本次台账保存验证，不改变产品授权。

## 首轮失败及限制

首次将 authorization、framework、session 共 30 项组合运行时，authorization 通过，framework 第一项登录后未出现台账标题而失败，剩余 28 项未运行。该原始退出码为 1，摘要保留在本机 `/tmp/devplatform-boundary-e2e.log`。

随后 framework 隔离 2/2 通过；为失败分支增加只记录认证接口路径／状态和页面路由的脱敏诊断，未改变断言与超时。authorization＋framework 再次组合 3/3 通过；session 独立完整 27/27 通过。最终 30 个不同用例均有通过证据，但不宣称首次 30 项组合通过，也不将未确定原因的单次登录失败归为环境问题。后续若再次出现，可用新增 LOGIN_DIAGNOSTICS 判断请求是否发出及响应状态。

未重跑无关 shell 场景、未扫描新依赖漏洞、未构建新的发行镜像或验收生产 HTTPS。本轮浏览器会话关闭 trace／截图，其他所选浏览器用例显式关闭 trace；既有截图仅含合成 UI，不保存凭证。

## 迁移与恢复

未新增 Migration、未操作生产库。测试入口只对经过保护校验的专用库检查既有迁移；测试结束按本次随机用户清理台账、审计、会话和授权关系。记录 A／B 为本次合成数据，无客户数据受影响。

回退本轮应一起恢复 record-editor、session-state、auth Store 与 use-unsaved-changes 以及对应测试；不覆盖原有认证／代理修复或其他用户改动。

## 当前工作区与接续

本轮修改上述四个应用源文件，扩充 session E2E，给 framework E2E 的失败分支增加脱敏诊断，并补充模块说明、本报告和上一轮审查报告的后续处置链接。未提交。

Playwright 管理的 Web／API 已退出；本次启动的测试 MySQL 在验证后停止，保留原卷；未停止其他项目或清理未知卷。

本轮两项 P1 修复完成；发布前按现有流程审查和提交工作区。单次组合登录失败仍需后续出现时利用诊断定位，未宣称全仓库无缺陷。本轮未发布。
