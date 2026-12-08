# DP-004 认证、会话与受控CLI恢复验证

日期：2026-11-13；批准A-011；[具体方案](../plans/2026-11-13-dp004-auth-acceptance.md)。状态：已实现／本地验证完成，未提交／未发布；正式M1验收不在本轮签署。

## 实现与安全复核

- 新增数据库包内部`admin-recovery.ts`，仅由CLI调用，不注册业务Provider、不增加HTTP接口。支持`pnpm admin:recover`及编译后的`node dist/packages/database/src/cli.js admin-recover`；ID、当前version、原因及隐藏密码通过环境变量输入，拒绝命令行参数。
- 目标必须是已有且关联启用的受保护`super-admin`角色的账号。未知／普通账号、停用的角色、未初始化实例、待迁移结构、非法／过期版本均拒绝。不创建账号、不提升权限、不改角色配置。原因20—500字符且单行；拒绝其中包含本次密码或显式凭据键值，操作说明另要求维护者不得输入其他秘密。
- 同一事务先锁`sys_security_state.id=1`，重读用户及角色资格，以ID＋version更新并核对affected=1；重新启用、强制改密、递增version／securityVersion，撤销活跃会话、递增authzEpoch。系统主体0的`system:admin:recover`审计只保留原因和白名单差异；审计失败全部回滚。密码哈希、Cookie及Token不进入CLI输出或审计。
- **BUG-20261113-001**：刷新失败后原请求处理只清空内存Access，页面仍停在业务页。新增浏览器场景复现后，在已有catch中补返回登录路由；严格轮换、复用撤销、只重放GET及写入人工重试策略保持不变。
- **BUG-20261113-002**：实现复核发现TypeORM的`showMigrations()`会在空库创建迁移记录表。恢复预检查改为`MigrationExecutor.getPendingMigrations()`，并用空库拒绝前后`SHOW TABLES`均为空的真实断言验证。恢复命令不承担DDL或自动迁移。
- 竞争夹具只构造本轮随机账号及角色，新增“并发解除最后两名管理员角色”用例与已有“并发禁用”分别验证。被测角色变更仍走真实HTTP／MySQL事务；不操作真实管理员。
- **BUG-20261113-003**：真实连接池关闭后抛出的基础`TypeORMError`未被既有依赖分类识别，认证／续期／就绪返回500。按BE-05／运行规范，补充读取现有DataSource初始化状态的窄范围分类，恢复503＋`DEPENDENCY_UNAVAILABLE`；连接池正常时的审计失败等普通错误仍为500。
- 无数据库结构变化、迁移、业务API／DTO变化或依赖升级；既有30个check调用主体摘要全部保留，新增6个真库用例，当前分组3／7／26，共36组。[用例、源码摘要及脱敏证据](2026-11-13-dp004-auth-data.json)。

## 实际环境与检查

macOS宿主，Node24.22.2／pnpm10.33.4；Colima aarch64内MySQL8.4.7。HTTP／浏览器仅使用`dev-platform-test`与`dev_platform_test`专用实例；CLI使用随机Compose项目、`dev_platform_auth_test`库及独立账号／卷，仅绑定`127.0.0.1:13310`，凭据临时随机生成，不写入仓库或日志。最终CLI项目名称保留于结构化证据。

| 检查／命令 | 实际结果与边界 |
|---|---|
| `pnpm test:auth-cli` | 最终10组通过：空库只读拒绝、未初始化拒绝、双进程初始化竞争、重复初始化及真实容器重启、非法输入、普通账号／停用角色拒绝、审计回滚、恢复并发CAS、旧Access／Refresh失效、停用账号恢复且关系不变 |
| `pnpm exec tsx tests/auth-acceptance.ts` | 5组认证专项通过；根`pnpm test:auth`是同一入口并附带构建，未另行重复运行该包装命令 |
| `pnpm test:integration:run` | 最终36组通过，29.55s；identity26组，25.31s。新增登录限流用例包含一次真实错误凭据及后续伪造滑块的失败尝试，验证这些请求不能绕过账号限流 |
| `pnpm test:e2e tests/e2e/session.spec.ts` | 初轮4通过／2失败，复现BUG-001；修复后两条失败路径定向复测2通过 |
| `pnpm test:e2e` | 原有7项＋新增5项通过；1项无锁竞争因夹具错误假设失败，详见下一节，原始退出1保留 |
| `pnpm test:e2e tests/e2e/session.spec.ts -g '无Web Locks' --repeat-each=2` | 修正夹具后同一场景连续2次通过；最终13个独立浏览器场景均有通过证据，没有把原全套退出1改写为0 |
| `pnpm build:server` | 通过，已由CLI／标准身份入口实际执行；CLI最终运行使用编译产物 |
| `pnpm exec tsc -p tsconfig.server.json --noEmit` | 通过 |
| 测试源码额外严格检查 | `pnpm exec tsc --ignoreConfig --noEmit --target ES2022 --module ESNext --moduleResolution Bundler --strict --experimentalDecorators --emitDecoratorMetadata --esModuleInterop --skipLibCheck tests/integration.ts tests/auth-cli.ts tests/auth-acceptance.ts tests/e2e/session.spec.ts`通过 |
| `pnpm --filter @dev-platform/admin-web typecheck` | 通过 |
| `pnpm build:web --concurrency=1` | 11任务成功，4.923s；相关Web构建已执行，不宣称全新无缓存构建 |
| 修改TS的oxfmt／oxlint；`pnpm check:boundaries`；`git diff --check` | 通过；入口保护`tsx --test tests/integration-cli.test.ts`3项回归通过；全局错误分类修复后另执行`pnpm api:check`验证HTTP契约未漂移 |

## 故障夹具、失败与停止条件

1. 会话浏览器用例运行真实页面和应用请求模块，所有刷新都由真实后端处理。Access到期在传输层制造401响应，丢响应在后端真实提交后中断传输并保留旧Cookie；不宣称实际等待15分钟到期。后端JWT到期验证仍由原有真实签名集成用例覆盖。没有服务端验证绕过或生产测试开关。
2. 关闭连接池的首轮503断言失败，复核工程规范后按BUG-003修复后端分类，最终认证／续期／就绪均精确断言503和`DEPENDENCY_UNAVAILABLE`，恢复连接池后断言200。最终结果不依赖将断言放宽为任意5xx。另修正伪造滑块长度，使其符合DTO形状后进入凭证拒绝分支；未设置生产成功回退。
3. 无锁竞争时，获胜的在途读取可能早于另一个刷新提交复用撤销，不能要求它读取未来状态。修正夹具在两次刷新都完成后再发出新请求，要求两页均被拒绝并返回登录，且刷新次数有界；后端仍须出现`refresh-reuse`撤销。没有放宽生产轮换策略或删除断言来追求绿色。
4. 夹具修正只影响该竞争场景；此前全套其余12项及登录／授权／后台流程的证据仍有效，因此仅定向复测竞争场景两次，不再重跑全套。后续BUG-003仅补充DataSource未初始化时的错误分类，已通过完整36组集成和API契约检查；正常连接及401分支未变，未重复浏览器套件。新会话规格关闭网络trace及失败截图，避免短期Cookie／Token落入留存材料；结构化证据不含原始请求／凭据。

## AC对应与交接

| AC | 本任务新增或复核的实际证据 |
|---|---|
| AC01 | 独立空库迁移、两个初始化进程竞争、重复初始化及数据库容器重启持久化 |
| AC02 | 原有真实登录／菜单／权限页面流程完整回归，数据来自专用MySQL |
| AC03 | 未知账号／错误密码反馈一致、失败尝试限流及原有滑块错误反馈；不宣称恒定响应时间 |
| AC04 | 同页并发、双真实标签Web Locks、无锁安全退出、刷新丢响应、写请求不自动重放；到期夹具边界如上 |
| AC05 | 原有禁用／重置／撤销HTTP验证保留，新增CLI恢复后旧Access／Refresh拒绝与强制改密 |
| AC06 | 原有系统路由直连401／403与普通管理员越级限制完整回归 |
| AC09 | 原有授权替换／角色停用后新请求按新权限拒绝，未增加授权缓存 |
| AC10／AC41 | 最后两个管理员分别并发禁用与解除角色；撤权后新请求403，保留者仍可管理 |
| AC40 | 原有未知组件、危险外链、菜单与API独立权限的验证及浏览器授权链路保留 |

本轮是DP-004本地验收证据，不提前签署包含部门／数据范围的M1门槛或完整正式AC。正式矩阵保留阶段验收边界。远程CI、生产管理员恢复、生产发布及发行镜像重建未执行；本次验证不等于发布。

CLI专用MySQL已停止，独立卷保留；常规专用测试服务在交接前停止，不重启日常开发服务。下一项为DP-005部门树，仍需具体方案确认。glibc修复按用户指示暂缓，既有发布门槛保留。
