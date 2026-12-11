# 四类列表删除确认与防重复复查

更新：本报告保留发现时的证据；D1／D2 已按批准方案完成[修复及验证](2026-12-11-list-confirmation-fix.md)，下文待修／待确认描述为历史状态。
日期：2026-12-11。用户要求继续检查并提供修复方案。本轮只检查、在本机隔离环境复现和整理方案；没有修改业务源码、已有测试、API、认证逻辑或迁移，没有提交／发布。既有五类编辑弹窗修复与 40 项回归保持独立。

## 已确认问题

### D1 · P2：四个列表的旧删除确认未随会话／页面失效取消

位置：

- `apps/admin-web/src/views/system/departments/index.vue:40`
- `apps/admin-web/src/views/system/roles/index.vue:27`
- `apps/admin-web/src/views/system/menus/index.vue:30`
- `apps/admin-web/src/views/demo/records/index.vue:52`

四类列表均直接等待 ElMessageBox.confirm，未管理删除确认的所属实例及有效期。依次在四个页面打开确认，在真库撤销本次构造管理员会话，通过真实 getUserInfoApi 请求触发 401；均已进入登录页，但旧确认仍显示并拦截账号输入。手动取消后，同一账号输入恢复可点击。这把之前只确认部门的范围扩展为四个列表。

额外确认了应用内程序导航的边界：在部门确认打开时，用页面公开 router.push('/demo/records') 切换到设备台账。路由和设备台账标题已就绪，旧部门确认仍可点击；点击后真实部门删除返回 200，并在数据库中删除该测试部门，路由仍是台账。这证明旧确认可以越过页面范围继续执行；测试触发方式是应用内公开路由 API，不声称用户能穿透遮罩直接点击菜单，也没有证明跨账号写入或后端越权。

普通浏览器后退是正确边界：hash 变化会使组件库取消确认。修正初轮错误预期后，已确认后退时确认消失、不发删除请求、测试部门仍存在。不得把浏览器后退记成缺陷。

根因：只依赖全局弹窗 Promise，没有页面／会话有效期；默认配置启用 KeepAlive，仅补 onUnmounted 不足以处理缓存页面停用和程序导航。

### D2 · P2：台账删除请求等待时仍可再次确认同一对象

位置：`apps/admin-web/src/views/demo/records/index.vue:50` 和 `:197`。

台账删除没有 pending 锁、按钮禁用或请求中的重复入口检查。暂挂本次测试设备的第一个删除 POST 后，列表删除按钮仍启用；再次点击并确认，实际捕获两个同 id、同 version 的 POST。

放行两个真实请求，状态为 200／404，记录软删除且 version 从 1 变为 2，只有一次成功。后端版本及未删除条件仍有效，没有重复提交数据库变更；缺陷是前端允许重复操作并产生多余失败反馈，不能描述为后端重复删除。

系统三类列表已有部分请求阶段 pending，但确认期间尚未占用状态；修复时应统一检查并从确认开始保护，不仅给台账补一个加载图标。

## 实际验证

环境：Node 24.22.2、pnpm 10.33.4、MySQL 8.4.7、真实 Chromium／Vite。启动前核验 APP_ENV=test、INSTANCE_ID=dev-platform-test、dev_platform_test／devplatform_test、127.0.0.1:13307。测试使用随机管理员、无用户关联角色、无子节点目录／部门及该管理员创建的设备。没有客户数据，trace／自动截图关闭。复用未变更的既有构建。

临时脚本：`tmp/verification/page-confirm-scope-review.spec.ts`、`page-confirm-scope-review.config.ts`，位于忽略目录。

| 命令 | 结果 |
| --- | --- |
| pnpm exec playwright test --config tmp/verification/page-confirm-scope-review.config.ts | 初轮四个会话失效复现及台账重复请求复现通过；浏览器后退的错误缺陷预期失败（不是产品故障）；5 通过／1 失败，43.2s |
| pnpm exec playwright test --config tmp/verification/page-confirm-scope-review.config.ts --grep '浏览器返回\|程序导航' | 浏览器后退安全边界、应用程序导航缺陷复现均得到预期结果；2 项通过，13.4s |

合计确认 6 个缺陷复现场景和 1 个正确边界，不重复计数，不将缺陷复现的通过表述为产品行为已验收。没有修改生产代码来迁就测试。

本轮未重跑前轮 40 项、全套后端集成、迁移矩阵、依赖安全扫描或远程 CI。git diff --check 通过。后续方案见[列表确认与删除状态修复](../plans/2026-12-11-list-confirmation-fix.md)。

## 收尾

本轮夹具已清理；其中用于程序导航、重复请求验证的测试对象按预期完成真实删除／软删除，其余测试对象在清理阶段移除。Playwright 启动的服务退出，测试 MySQL 停止且保留卷；其他项目容器未操作。工作区原有改动保留。D1／D2 待方案确认后修复。
