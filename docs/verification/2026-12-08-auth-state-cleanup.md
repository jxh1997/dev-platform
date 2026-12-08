# 认证状态清理、退出重试与登录失败收尾验证

状态：已实现／本地相关验证通过；未提交、未发布

日期：2026-12-08

基线：447dcbb 加任务开始时已有工作区改动；上一轮代理／续期修复及 DP-004 等改动保留。

授权：用户明确确认本轮三个认证状态问题的具体修复方案。

## 改动与影响

- `store/session-state.ts` 提供应用内统一清理入口：清除身份、Token、权限、菜单、标签缓存与动态路由；移除旧 Root 后重新注册空容器，避免生成器保留旧账号子树。确认失效、成功退出与成功改密复用该入口，不在清理中调用 HTTP，避免错误拦截递归。
- 请求拦截器确认会话失效后通过认证 Store 清理并使用 Router 跳转，替代只清 Token 和写死 hash。请求附带浏览器内代次；上一账号迟到错误不清除新账号。身份读取、菜单与刷新结果也核对当前代次。该代次不替代后端权限或安全代次，且仅用于当前页面生命周期。
- 登录先完成用户、操作权限与菜单路由准备，再进入业务页。并行身份读取全部结束后才收尾，避免失败清理后迟到结果回写；初始化失败尝试撤销本次服务端会话，清理本地状态。撤销未确认时显示登录页提示与重试退出按钮，未处理前不再创建新登录。
- 退出使用基础客户端，不续期、不自动重放。失败保留当前页面与凭证，显示明确的服务器撤销未确认提示；重试按钮在请求中显示 loading，成功后才清理跳转。后台提示通过布局 extra 槽显示，避免被固定头部遮挡。登录页保留单根容器以兼容现有 KeepAlive 和页面过渡。
- 登录准备期间阻止其他导航提前进入业务页；正常首次强制改密继续走原身份入口。
- 本轮不修改后端业务、接口 DTO、权限码、数据库结构、依赖或锁文件；不存在生产迁移。

## 实际验证

环境：Node 24.22.2、pnpm 10.33.4；Chromium；本机专用 MySQL 8.4.7。启动前核实 APP_ENV=test、INSTANCE_ID=dev-platform-test、数据库 dev_platform_test、专用账号 devplatform_test、127.0.0.1:13307。所有账号与业务样本均为合成随机夹具。

| 命令／检查 | 结果与覆盖 |
|---|---|
| `pnpm typecheck` | 最终前端 Vue 与后端 TypeScript 检查通过 |
| `pnpm lint` | 最终格式、correctness 和 shell 检查通过 |
| `pnpm exec oxlint --deny correctness apps/admin-web/src/store/auth.ts apps/admin-web/src/store/session-state.ts apps/admin-web/src/router/access.ts apps/admin-web/src/router/guard.ts apps/admin-web/src/views/_core/authentication/session-exit-alert.vue apps/admin-web/src/views/_core/authentication/change-password.vue` | 补足根 lint 未包含的本轮源文件，通过 |
| `pnpm exec oxfmt --check apps/admin-web/src/store apps/admin-web/src/router/access.ts apps/admin-web/src/router/guard.ts apps/admin-web/src/views/_core/authentication/session-exit-alert.vue apps/admin-web/src/views/_core/authentication/change-password.vue` | 补充格式检查通过 |
| `pnpm check:boundaries` | 相关依赖边界通过；不等价于完整运行时授权审计 |
| `pnpm api:check` | Server 构建成功、API 契约一致；本轮未改后端 DTO 或方法 |
| `pnpm build`、最终 `pnpm build:web` | Server 构建和 Web 11/11 任务通过；最终界面／守卫修正后 Web 再构建通过 |
| `pnpm exec playwright test tests/e2e/session.spec.ts --max-failures=1` | 16/16 通过，48.8 秒，真实 API 与 MySQL；故障分支由传输夹具注入 |
| `pnpm exec tsx tests/auth-acceptance.ts` | 真实 MySQL 认证专项 5 组通过，含并发刷新复用撤销、审计失败回滚、关闭真实连接池后的 503 和恢复、限流 |
| `pnpm exec playwright test tests/e2e/authorization.spec.ts --trace off` | 1/1 完整流程通过，含管理员配置角色／用户／菜单、普通账号首次强制改密、受限页面及直接 API 授权 |
| `git diff --check` | 通过 |

会话 16 项包括原有 9 项及本轮新增 7 项：

1. 管理员会话真实撤销后，同一页面切换普通账号，旧用户、权限、菜单、路由及检查标记清空；新账号无旧管理员路由，直连管理 API 仍拒绝。
2. 退出网络失败保留页面与凭证并显示提示；点击实际重试按钮后，数据库会话撤销、刷新 Cookie 清除、本地状态清空。
3. 用户信息、权限和菜单初始化各自返回 503 时，本次真实服务端会话被补偿撤销、本地状态清空，恢复后可以重新登录。
4. 初始化和补偿退出同时网络失败时，本地清理但明确保留未确认退出提示；通过 Cookie 重试成功撤销。
5. 旧账号迟到 401 不清除同页新登录账号，新账号真实接口仍可用。

原有 9 项继续覆盖同页并发、跨标签有／无 Web Locks、成功轮换后丢响应的严格重用撤销、写请求不自动重放、滑块消费，以及网络／429／503 临时续期失败恢复。每个场景使用独立合成账号，避免回归本身耗尽单账号限流，不修改生产阈值。

## 验证中修正的问题

首轮新增场景定向执行 6 项，4 项通过、2 项失败。发现后台固定布局遮挡退出重试按钮，以及重试开始时提示过早隐藏；随后调整提示至布局 extra 浮层并保留到服务器确认，最终完整 16 项通过。另修正登录页多根节点引起的属性继承／过渡警告，未通过强制点击、删除断言或放宽超时规避问题。

类型检查曾发现上游 UserInfo 不含 mustChangePassword，已改为复用 getUserInfoApi 的真实契约返回类型；格式检查发现的问题已修正并复查通过。

## 未执行与限制

- 未运行全部无关页面 E2E、未重做发行镜像、依赖漏洞扫描或真实生产 HTTPS 验收；本轮为前端认证流程修复，不宣称全仓库无缺陷或已发布。
- 页面内代次隔离不新增跨标签身份同步或取消浏览器已收到的 Cookie。现有跨标签刷新竞争仍按已验证的 Web Locks／严格复用撤销策略执行。
- 退出无法访问服务器时不会宣称服务器会话已撤销；用户须在连接恢复后通过明确的重试入口完成退出。
- 本轮会话测试关闭 trace／截图，完整授权流程关闭 trace，仅保留已有合成 UI 截图；未写出 Token、Cookie、密码或客户数据。

## 迁移、恢复与当前工作区

未新增迁移，未操作生产数据。测试入口只在专用测试库检查既有迁移并清理本次随机夹具。回退本轮需一起恢复认证 Store、请求层、守卫／菜单准备、登录／改密与提示组件，不回退上一轮修复或用户原有工作。

本轮新增 session-state.ts、session-exit-alert.vue 和本报告；修改认证相关前端文件、会话测试及 auth 模块说明。已有 DP-004、管理员恢复、代理修复等未提交内容保留。未执行 Git 提交。

临时 Web／API 由 Playwright 管理并退出；本次启动的测试 MySQL 已停止，保留原卷。未停止其他项目容器，未清理未知卷。

## 接续与发布状态

本轮三个问题修复和相关验证完成，无待处理的本轮验证失败。后续按现有交付流程审查工作区、提交和准备发布；本轮未发布。
