# 部门树（DP-005）

范围：用户于 2026-12-09 明确批准部门树最小闭环。仅有效超级管理员且持有对应操作的 ALL 权限可以维护。用户部门、指定部门授权、五种范围及业务归属属于 DP-006—008，本模块不推定或回填历史归属。

## 数据与树规则

`sys_dept`：id BIGINT UNSIGNED（接口字符串）；code VARCHAR(64)，规范化为小写、唯一、大小写敏感；name VARCHAR(100)，去首尾空白后非空；parent_id 可空 BIGINT，空为根；sort 整数 0—10000；enabled 布尔，默认 true；version 正整数，默认 1。编码创建后不可修改。状态仅标记当前节点，不自动级联，不在本阶段改变用户授权。

采用邻接表，`(parent_id, sort, id)` 索引，父节点自引用外键 RESTRICT。最多五层（根为第一层）；禁止自身／后代作为父；移动后验证整个子树；有子部门禁止删除。删除为物理删除，审计保留前值。当前无用户／业务部门外键，后续引入引用时必须在相同锁与事务边界内增加删除保护。

## API 与页面

统一前缀 `/api/v1`，默认认证保护，返回统一 JSON 封装。

| 方法／路径 | 操作权限 | 约定 |
| --- | --- | --- |
| GET /system/departments | system:department:list | 完整树，按 sort、id 升序，无分页或文本筛选 |
| GET /system/departments/:id | system:department:read | 字段白名单详情 |
| POST /system/departments | system:department:create | code/name/parentId/sort/enabled 必填；Idempotency-Key 必需 |
| POST /system/departments/:id/update | system:department:update | version 必填；name/parentId/sort/enabled 部分更新，只有 parentId 接受 null |
| POST /system/departments/:id/delete | system:department:delete | JSON version；无子节点才删除 |

空更新／未知字段／超范围 ID 拒绝 400；对象／父节点不存在 404；循环、超深、引用、版本及重复编码 409。普通角色即使有遗留部门权限仍拒绝 403，后台角色授权禁止给普通角色新增部门权限。

页面 `/system/departments` 由服务端菜单注册 `/system/departments/index`。复用系统列表排版、Element Plus 树表和独立编辑弹窗：主要任务为组织树维护，名称优先、编码／排序／状态辅助，同行编辑／新增下级／删除；无额外统计或装饰卡片。父节点选项由已加载树计算，排除当前节点及其子树；无额外异步选项请求。加载失败显示重试，保存失败保留草稿及 version；冲突需放弃后刷新比较，不自动替换预期版本。关闭脏表单确认，提交中防重复和关闭。

## 一致性与迁移恢复

写入固定先锁 `sys_security_state(id=1)`，与既有授权写入保持同一锁序；锁后重新检查有效用户、session、securityVersion、当前角色及操作权限，再读取幂等结果。树查询／约束、条件 version 写入、epoch、幂等结果和成功审计全部使用同一事务 EntityManager；受影响行数必须为 1。串行树写入避免并发互挂或移动／删除形成孤儿。读取无业务副作用。

当前无可复用的公共写 Provider，模块内仅实现部门用例所需边界，不调用其他模块私有方法，不新增泛化框架。

新迁移 `Departments1796774400000` 明确禁用外层迁移事务：MySQL DDL 单独创建表，随后验证实际结构并开启注册事务，注册五项权限、菜单、超级管理员关联与 epoch。现有权限／菜单内容不覆盖；冲突标识拒绝。注册中断可保留表后重试；结构不一致须调查并以前滚迁移处理，不自动覆盖或删表。down 明确拒绝自动删除数据。部署执行仍须使用既有带命名锁的迁移 CLI；不与在线旧服务并行执行未经协调的升级。

迁移清单实际注册 `RecoverableDepartments1796774400000` 恢复包装层，历史成功名称仍为 `Departments1796774400000`。包装层只在本迁移内规范化克隆的 Table 元数据：按 information_schema.STATISTICS 的 INDEX_NAME／SEQ_IN_INDEX 还原真实索引列序，避免依赖 ORM 未排序的返回数组；从 information_schema.COLUMNS 检查 code／name 必须为 utf8mb4。实际错误索引和字符集不兼容均拒绝，不自动 ALTER 客户表。已成功记录不会重复执行，不对其增加运行时扫描；冻结历史类不作为迁移清单的直接入口。修复前后历史文件校验和相同，证据见[迁移补修报告](../../../verification/2026-12-09-dp005-migration-fix.md)。

验证证据见 [DP-005 报告](../../../verification/2026-12-09-dp005-departments.md)。本模块完成不代表 M1 五种数据范围已验收或已部署。

部门弹窗的提交锁与本地关闭确认生命周期已统一接入系统表单规则：校验／提交期间禁用编辑，失败恢复草稿；失效或卸载结束所属确认等待，不遮挡登录或误关其他确认。见[页面补修验证](../../../verification/2026-12-11-editor-lifecycle-fix.md)。

删除确认固定 id／version 并从确认起锁定入口；路由离开、缓存停用、卸载或会话结束会取消未提交意图。请求发出后保留对应锁，缓存返回重读列表；迟到结果不能清除新操作的锁或显示旧提示。关闭确认不撤销已到服务端的写入。见[列表修复验证](../../../verification/2026-12-11-list-confirmation-fix.md)。
