import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import {
  require,
  Role,
  UserRole,
  RolePermission,
  Audit,
  type IntegrationContext,
} from '../helpers/integration-context';
const { Department, SecurityState } =
  require('../../dist/packages/database/src') as typeof import('../../packages/database/src');
export async function runDepartments(c: IntegrationContext) {
  const { db, app, call, user, check, run } = c;
  const admin = await user('deptadmin', {}),
    member = await user('deptmember', {});
  const superRole = await db.manager.findOneByOrFail(Role, {
    code: 'super-admin',
  });
  await db.manager.insert(UserRole, { userId: admin.id, roleId: superRole.id });
  const memberRole = await db.manager.findOneByOrFail(Role, {
    code: `test-${run}-deptmember`,
  });
  // A legacy/manual ordinary grant must not bypass the superadmin service boundary.
  for (const action of ['list', 'read', 'create', 'update', 'delete'])
    await db.manager.insert(RolePermission, {
      roleId: memberRole.id,
      code: `system:department:${action}`,
      scope: 'ALL',
    });
  const path = '/system/departments';
  const post = (
    url: string,
    body: unknown,
    token = admin.token,
    key?: string,
  ) => call(url, { token, body, key });
  let serial = 0;
  const make = async (parentId: string | null = null) => {
    const response = await post(
      path,
      {
        code: `dept-${run}-${++serial}`,
        name: `部门 ${serial}`,
        parentId,
        sort: 0,
        enabled: true,
      },
      admin.token,
      randomUUID(),
    );
    assert.equal(response.status, 201);
    return response.body
      .data as import('../../packages/backend-modules/src/system/departments/department.dto').DepartmentResponse;
  };
  const epoch = async () =>
    (await db.manager.findOneByOrFail(SecurityState, { id: 1 })).authzEpoch;
  try {
    await check(
      '部门权限：匿名和普通角色即使持有遗留操作权限也不能直连',
      async () => {
        assert.equal((await call(path)).status, 401);
        for (const [url, body] of [
          [path, undefined],
          [`${path}/1`, undefined],
          [
            path,
            {
              code: 'invalid',
              name: '测试',
              parentId: null,
              sort: 0,
              enabled: true,
            },
          ],
          [`${path}/1/update`, { name: '测试', version: 1 }],
          [`${path}/1/delete`, { version: 1 }],
        ] as const) {
          assert.equal(
            (await call(url, { token: member.token, body, key: randomUUID() }))
              .status,
            403,
          );
        }
      },
    );
    let root!: Awaited<ReturnType<typeof make>>, child!: typeof root;
    await check(
      '部门新增与查询：字符串ID、父子结构、排序和禁用状态',
      async () => {
        root = await make();
        child = await make(root.id);
        assert.equal(typeof root.id, 'string');
        assert.equal(
          (await call(`${path}/${child.id}`, { token: admin.token })).body.data
            .parentId,
          root.id,
        );
        const list = await call(path, { token: admin.token });
        assert.equal(list.status, 200);
        assert.equal(
          list.body.data.find((d: { id: string }) => d.id === root.id)
            .children[0].id,
          child.id,
        );
      },
    );
    await check(
      '部门新增幂等：同键同载荷不重复写审计，同键异载荷409',
      async () => {
        const key = randomUUID(),
          body = {
            code: `dept-${run}-idem`,
            name: '幂等部门',
            parentId: null,
            sort: 5,
            enabled: false,
          };
        const first = await post(path, body, admin.token, key);
        assert.equal(first.status, 201);
        const before = await epoch();
        assert.deepEqual(
          (await post(path, body, admin.token, key)).body.data,
          first.body.data,
        );
        assert.equal(await epoch(), before);
        assert.equal(
          (await post(path, { ...body, name: '不同' }, admin.token, key)).body
            .businessCode,
          'IDEMPOTENCY_CONFLICT',
        );
        assert.equal(
          await db.manager.countBy(Audit, {
            action: 'system:department:create',
            resourceId: first.body.data.id,
          }),
          1,
        );
        const duplicate = await post(path, body, admin.token, randomUUID());
        assert.equal(duplicate.body.businessCode, 'RESOURCE_CONFLICT');
      },
    );
    await check(
      '部门DTO：未知字段、null、空更新、ID范围、非法父节点均拒绝',
      async () => {
        for (const body of [
          { version: 1 },
          { version: 1, name: null },
          { version: 1, enabled: null },
          { version: 1, sort: null },
          { version: 1, name: '   ' },
          { version: 1, code: 'forged' },
          { version: 1, parentId: '18446744073709551616' },
        ])
          assert.equal(
            (await post(`${path}/${root.id}/update`, body)).status,
            400,
          );
        assert.equal(
          (await call(`${path}/18446744073709551616`, { token: admin.token }))
            .status,
          400,
        );
        assert.equal(
          (
            await post(`${path}/${root.id}/update`, {
              version: 1,
              parentId: '18446744073709551615',
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await post(
              path,
              {
                code: `dept-${run}-bad`,
                name: '缺少父字段',
                sort: 0,
                enabled: true,
              },
              admin.token,
              randomUUID(),
            )
          ).status,
          400,
        );
      },
    );
    await check(
      '部门循环：禁止自己或下级成为上级，失败不改版本与授权代次',
      async () => {
        const before = await epoch();
        for (const parentId of [root.id, child.id])
          assert.equal(
            (await post(`${path}/${root.id}/update`, { version: 1, parentId }))
              .body.businessCode,
            'DEPARTMENT_CYCLE',
          );
        assert.equal(await epoch(), before);
        assert.equal(
          (await db.manager.findOneByOrFail(Department, { id: root.id }))
            .version,
          1,
        );
      },
    );
    await check(
      '部门层级：允许五层，新增第六层和移动导致子树超深均回滚',
      async () => {
        let last = child;
        for (let i = 0; i < 3; i++) last = await make(last.id);
        const code = `dept-${run}-sixth`;
        assert.equal(
          (
            await post(
              path,
              {
                code,
                name: '第六层',
                parentId: last.id,
                sort: 0,
                enabled: true,
              },
              admin.token,
              randomUUID(),
            )
          ).body.businessCode,
          'DEPARTMENT_DEPTH_EXCEEDED',
        );
        assert.equal(await db.manager.existsBy(Department, { code }), false);
        const other = await make();
        assert.equal(
          (
            await post(`${path}/${root.id}/update`, {
              version: 1,
              parentId: other.id,
            })
          ).body.businessCode,
          'DEPARTMENT_DEPTH_EXCEEDED',
        );
      },
    );
    await check(
      '部门部分更新：未传保持、null移到根、版本冲突保留当前数据',
      async () => {
        const moved = await post(`${path}/${child.id}/update`, {
          version: 1,
          parentId: null,
          name: '移动后',
          enabled: false,
        });
        assert.equal(moved.status, 200);
        assert.equal(moved.body.data.code, child.code);
        assert.equal(moved.body.data.parentId, null);
        assert.equal(moved.body.data.enabled, false);
        assert.equal(
          (
            await post(`${path}/${child.id}/update`, {
              version: 1,
              name: '陈旧',
            })
          ).body.businessCode,
          'VERSION_CONFLICT',
        );
        const next = await post(`${path}/${child.id}/update`, {
          version: 2,
          sort: 9,
        });
        assert.equal(next.body.data.parentId, null);
        assert.equal(next.body.data.name, '移动后');
      },
    );
    await check(
      '部门删除：有关联子部门拒绝、旧版本拒绝、叶节点成功并写审计',
      async () => {
        assert.equal(
          (await post(`${path}/${child.id}/delete`, { version: 3 })).body
            .businessCode,
          'DEPARTMENT_HAS_CHILDREN',
        );
        const leaf = await make();
        assert.equal(
          (await post(`${path}/${leaf.id}/delete`, { version: 2 })).body
            .businessCode,
          'VERSION_CONFLICT',
        );
        assert.equal(
          (await post(`${path}/${leaf.id}/delete`, { version: 1 })).status,
          200,
        );
        assert.equal(
          (await call(`${path}/${leaf.id}`, { token: admin.token })).status,
          404,
        );
        const audit = await db.manager.findOneByOrFail(Audit, {
          action: 'system:department:delete',
          resourceId: leaf.id,
        });
        assert.ok(audit.details.before);
        assert.equal(audit.details.after, null);
      },
    );
    await check('部门并发更新：相同版本只有一个提交', async () => {
      const row = await make();
      const before = BigInt(await epoch());
      const results = await Promise.all(
        ['甲', '乙'].map((name) =>
          post(`${path}/${row.id}/update`, { version: 1, name }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(BigInt(await epoch()), before + 1n);
      assert.equal(
        await db.manager.countBy(Audit, {
          action: 'system:department:update',
          resourceId: row.id,
        }),
        1,
      );
    });
    await check('部门并发互挂：禁止双成功形成环', async () => {
      const a = await make(),
        b = await make();
      const results = await Promise.all([
        post(`${path}/${a.id}/update`, { version: 1, parentId: b.id }),
        post(`${path}/${b.id}/update`, { version: 1, parentId: a.id }),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(
        results.find((r) => r.status === 409)!.body.businessCode,
        'DEPARTMENT_CYCLE',
      );
    });
    await check(
      '部门并发移动与删除：仅移动成功或删除成功，不留孤儿',
      async () => {
        const parent = await make(),
          moving = await make();
        const [move, remove] = await Promise.all([
          post(`${path}/${moving.id}/update`, {
            version: 1,
            parentId: parent.id,
          }),
          post(`${path}/${parent.id}/delete`, { version: 1 }),
        ]);
        assert.ok(
          (move.status === 200 && remove.status === 409) ||
            (move.status === 404 && remove.status === 200),
        );
        const row = await db.manager.findOneByOrFail(Department, {
          id: moving.id,
        });
        if (row.parentId)
          assert.ok(
            await db.manager.existsBy(Department, { id: row.parentId }),
          );
      },
    );
    await check(
      '部门事务：审计失败回滚新增、幂等结果、版本及授权代次',
      async () => {
        const ds = app.get(
          require('typeorm').DataSource,
        ) as import('typeorm').DataSource;
        const original = ds.createQueryRunner.bind(ds),
          before = await epoch(),
          code = `dept-${run}-rollback`,
          key = randomUUID();
        ds.createQueryRunner = (...args) => {
          const runner = original(...args),
            query = runner.query.bind(runner);
          runner.query = async (...params: Parameters<typeof query>) => {
            if (/INSERT INTO `?sys_audit/.test(String(params[0])))
              throw new Error('test-only audit failure');
            return query(...params);
          };
          return runner;
        };
        try {
          assert.equal(
            (
              await post(
                path,
                { code, name: '回滚', parentId: null, sort: 0, enabled: true },
                admin.token,
                key,
              )
            ).status,
            500,
          );
          assert.equal(
            (
              await post(`${path}/${root.id}/update`, {
                version: 1,
                name: '不能提交',
              })
            ).status,
            500,
          );
          assert.equal(
            (await post(`${path}/${root.id}/delete`, { version: 1 })).status,
            500,
          );
        } finally {
          ds.createQueryRunner = original;
        }
        assert.equal(await db.manager.existsBy(Department, { code }), false);
        assert.equal(
          (await db.manager.findOneByOrFail(Department, { id: root.id }))
            .version,
          1,
        );
        assert.equal(await epoch(), before);
        const rows = await db.query(
          'SELECT request_key FROM sys_idempotency WHERE user_id=? AND request_key=?',
          [admin.id, key],
        );
        assert.equal(rows.length, 0);
      },
    );
    await check(
      '部门排队请求：取得安全锁后重新鉴权，撤销超级角色立即拒绝',
      async () => {
        const ds = app.get(
          require('typeorm').DataSource,
        ) as import('typeorm').DataSource;
        const holder = db.createQueryRunner();
        await holder.startTransaction();
        await holder.query(
          'SELECT id FROM sys_security_state WHERE id=1 FOR UPDATE',
        );
        const original = ds.createQueryRunner.bind(ds);
        let signal!: () => void;
        const entered = new Promise<void>((resolve) => {
          signal = resolve;
        });
        ds.createQueryRunner = (...args) => {
          const runner = original(...args),
            query = runner.query.bind(runner);
          runner.query = async (...params: Parameters<typeof query>) => {
            if (
              /sys_security_state/.test(String(params[0])) &&
              /FOR UPDATE/.test(String(params[0]))
            )
              signal();
            return query(...params);
          };
          return runner;
        };
        const code = `dept-${run}-queued`;
        const request = post(
          path,
          { code, name: '排队请求', parentId: null, sort: 0, enabled: true },
          admin.token,
          randomUUID(),
        );
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            entered,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error('等待部门写入锁超时')),
                5000,
              );
            }),
          ]);
          await holder.manager.delete(UserRole, {
            userId: admin.id,
            roleId: superRole.id,
          });
          await holder.commitTransaction();
          assert.equal((await request).status, 403);
          assert.equal(await db.manager.existsBy(Department, { code }), false);
        } finally {
          clearTimeout(timer);
          ds.createQueryRunner = original;
          if (holder.isTransactionActive) await holder.rollbackTransaction();
          await holder.release();
          await request;
          if (
            !(await db.manager.existsBy(UserRole, {
              userId: admin.id,
              roleId: superRole.id,
            }))
          )
            await db.manager.insert(UserRole, {
              userId: admin.id,
              roleId: superRole.id,
            });
        }
      },
    );
    await check(
      '部门普通角色授权被拒绝，超级管理员撤权后不能重放幂等请求',
      async () => {
        const grant = await post(`/system/roles/${memberRole.id}/grants`, {
          version: 1,
          permissions: [{ code: 'system:department:list', scope: 'ALL' }],
          menuIds: [],
        });
        assert.equal(grant.status, 403);
        const key = randomUUID(),
          body = {
            code: `dept-${run}-revoke`,
            name: '撤权',
            parentId: null,
            sort: 0,
            enabled: true,
          };
        assert.equal((await post(path, body, admin.token, key)).status, 201);
        await db.manager.delete(UserRole, {
          userId: admin.id,
          roleId: superRole.id,
        });
        assert.equal((await post(path, body, admin.token, key)).status, 403);
      },
    );
  } finally {
    const rows: { id: string }[] = await db.query(
      'SELECT id FROM sys_dept WHERE code LIKE ?',
      [`dept-${run}-%`],
    );
    for (const row of rows)
      await db.manager.update(Department, { id: row.id }, { parentId: null });
    for (const row of rows) await db.manager.delete(Department, { id: row.id });
  }
}
