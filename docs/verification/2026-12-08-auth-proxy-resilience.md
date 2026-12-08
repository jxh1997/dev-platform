# 认证限流与临时续期故障修复验证

状态：已实现／本地定向验证通过，未提交、未发布

日期：2026-12-08

基线 commit：447dcbb；工作区在本次任务前已有 DP-004 等未提交改动。

授权：用户确认本轮两个 P1 修复方案，不包含其他公共能力开发或生产发布。

## 改动与影响

1. `apps/server/src/application.ts` 增加 `TRUSTED_PROXY_IPS`，默认不信任转发头，只接受明确 IPv4／IPv6 地址列表；非法值在创建应用、连接数据库之前拒绝。不使用全信任或固定跳数。现有单实例来源／账号限流阈值不变。
2. Compose 新增独立 proxy 网络，固定 Nginx IP，Server 仅信任它；Web 继续仅绑定宿主回环端口。Nginx 仅接受指定宿主网关的来源头，然后覆盖转发到 Server 的头。Web Dockerfile 改为通过原镜像入口渲染模板；限制 envsubst 仅替换网关参数。
3. 刷新 Controller 只在确定 401 时清除 Cookie；数据库连接故障等异常保留 Cookie。前端对网络错误、429、503 保留本地凭证与当前页面，明确提示人工重试；真实会话失效仍退出，不增加自动刷新重试，不自动重放写操作。
4. 保留严格刷新轮换：成功轮换但响应丢失时先保留现场，下次人工续期检测旧凭证重用后撤销并退出。不是恢复旧凭证或放宽服务端复用检查。
5. 补充代理测试、真实 MySQL 故障断言、浏览器恢复场景；CI 接入不依赖数据库的代理测试。部署说明和环境示例同步。未修改 API DTO、权限码、数据库结构、依赖或锁文件。

## 实际验证

统一使用本机 Node 24.22.2、pnpm 10.33.4。数据库目标经校验为本机 13307、实例 dev-platform-test、库 dev_platform_test、专用账号 devplatform_test。

| 命令／检查 | 结果与范围 |
|---|---|
| `pnpm typecheck` | 前端 Vue 与后端 TypeScript 通过 |
| `pnpm lint` | 格式、correctness、shell 检查通过；最终浏览器用例补强后另执行该文件 oxfmt 检查通过 |
| `pnpm check:boundaries` | 通过；不等价于完整运行时授权审计 |
| `pnpm api:check` | 构建 Server 后契约一致；最终 Server 启动配置调整后再次通过 |
| `pnpm build:web` | 11/11 构建任务成功；Server 由 build:server／api:check 构建成功 |
| `pnpm exec tsx --test tests/proxy.test.ts tests/integration-cli.test.ts` | 6 项通过：配置校验、默认不信任伪造头、可信来源隔离、伪造前置来源不可绕过及测试入口保护 |
| `pnpm exec tsx tests/proxy-deployment.ts` | 本机真实 Nginx 1.28.0 → Nest 链路通过：可信宿主来源隔离、60 次后 429、第二来源不受影响、非可信同网络客户端更换伪造头不能绕过、模板渲染及 nginx -t |
| `docker compose --env-file deployment/.env.example -f deployment/compose.yaml config --quiet` | 使用无秘密配置校验占位值，通过 |
| `pnpm exec tsx tests/auth-acceptance.ts` | 真实 MySQL 认证专项 5 组通过；实际关闭应用数据库连接池并恢复，503 不清 Cookie，恢复后原 Cookie 可续期 |
| `pnpm exec tsx tests/integration.ts --group identity` | 26 组通过，含最终补强的失效 Cookie 清除断言、认证并发／审计回滚／系统授权与限流回归 |
| `pnpm exec playwright test tests/e2e/session.spec.ts` | Chromium 9 项通过：同页并发、跨标签锁、有／无锁竞争、丢响应后复用撤销、写操作不自动重放、滑块消费及三类临时失败恢复 |
| `pnpm exec playwright test tests/e2e/session.spec.ts --grep '临时失败'` | 最终补强后 3 项通过：网络错误／429／503 保留 Cookie、留在原页、原 Access 真实接口读取仍成功、人工续期恢复且 Cookie 轮换 |
| `git diff --check` | 通过 |

测试故障注入产生的 500／503 属预期断言，不是未解决失败。浏览器会话用例关闭 trace 和截图保存，未保存 Cookie、Token 或用户秘密。

## 未执行与限制

- 未验证真实公网域名／HTTPS 证书及客户宿主代理。生产宿主代理必须覆盖 X-Forwarded-For，不能追加用户传入值；容器网关地址须与实际直连来源一致。文档明确不适用于未经校验的任意多层代理。
- 未构建新的完整发行镜像、未扫描最新依赖漏洞、未重跑无关台账分组或全部浏览器测试。Web 构建和真实基础 Nginx 镜像的模板／转发验证分别通过，不宣称生产镜像验收完成。
- 仍为单实例内存限流。多实例共享状态不属于本次修复。
- 默认 proxy 网段 172.30.42.0/24 如冲突须成套调整网段、Nginx 地址和网关，不得扩大为全信任。传输回归使用独立 172.30.43.0/24 临时网络。

## 迁移与恢复

未新增 Migration；未操作生产数据库。集成入口仅对经保护校验的测试库检查／执行现有迁移并清理本次合成夹具。回退需一起恢复本次 Server、Web 请求层、Compose、Nginx 模板和 Dockerfile 配置，不回退用户原有改动。

## 当前工作区

已有 DP-004／恢复工具／文档等改动保留。本次修改认证 Controller、请求层、应用代理配置、部署及相应测试／说明，新增 proxy.test.ts、proxy-deployment.ts 和本报告；未提交。

临时代理容器与网络已清理。Playwright 管理的 Web／API 进程已退出。本次启动的 dev-platform-test MySQL 在验证后停止，保留原卷。Colima 保持运行，以免影响启动时恢复的既有其他项目容器；未停止或清理其他项目。

## 接续与发布状态

本轮修复已完成。发布前按 deployment/README.md 核对真实宿主代理覆盖头与地址、网络冲突和环境参数，再走现有镜像及生产验收流程。本轮未发布。
