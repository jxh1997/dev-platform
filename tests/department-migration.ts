import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { strict as assert } from 'node:assert';
import { assertTestEnvironment } from './helpers/integration-context';
assertTestEnvironment();
const mode = process.argv[2];
if (!['empty', 'upgrade'].includes(mode ?? ''))
  throw new Error('指定 empty 或 upgrade 演练');
const { createDataSource, runDatabaseMigrations } =
  require('../dist/packages/database/src') as typeof import('../packages/database/src');
const db = await createDataSource({
  ...process.env,
  DB_PORT: mode === 'empty' ? '13309' : '13308',
}).initialize();
const migrate = () => runDatabaseMigrations(db);
let reorderedQueries = 0;
function reorderMetadata(runner: import('typeorm').QueryRunner) {
  const query = runner.query.bind(runner);
  runner.query = async (...args: Parameters<typeof query>) => {
    const result = await query(...args);
    const sql = String(args[0]);
    if (
      sql.includes('`STATISTICS`') &&
      sql.includes('`s`.*') &&
      sql.includes("'sys_dept'") &&
      Array.isArray(result)
    ) {
      reorderedQueries++;
      return [...result].sort(
        (a: { SEQ_IN_INDEX: number }, b: { SEQ_IN_INDEX: number }) =>
          Number(b.SEQ_IN_INDEX) - Number(a.SEQ_IN_INDEX),
      );
    }
    return result;
  };
  return runner;
}
try {
  if ((await db.query('SHOW TABLES')).length)
    throw new Error('只允许全新独立迁移实例，不清空已有数据库');
  const all = [...db.migrations],
    migration = all.find(
      (m) =>
        m.name === 'Departments1796774400000' ||
        m.constructor.name === 'Departments1796774400000',
    )!;
  assert.ok(migration);
  if (mode === 'upgrade') {
    db.migrations = all.filter((m) => m !== migration);
    await migrate();
    await db.query(
      `INSERT INTO sys_menu(code,name,path,title,component,permission,type,sort) VALUES ('departments','CustomerDepartment','/customer-department','客户目录','','','directory',77)`,
    );
    db.migrations = all;
    await assert.rejects(() => migrate(), /部门菜单标识冲突/);
    assert.equal(
      (
        await db.query(
          "SELECT code FROM sys_permission WHERE code LIKE 'system:department:%'",
        )
      ).length,
      0,
      '注册失败应回滚权限',
    );
    assert.equal(
      (await db.query("SELECT title FROM sys_menu WHERE code='departments'"))[0]
        .title,
      '客户目录',
    );
    assert.equal(
      (await db.query("SHOW TABLES LIKE 'sys_dept'")).length,
      1,
      'DDL保留供重试',
    );
    await db.query(
      "DELETE FROM sys_menu WHERE code='departments' AND name='CustomerDepartment'",
    );
  }
  const createRunner = db.createQueryRunner.bind(db);
  if (mode === 'empty')
    db.createQueryRunner = (...args) => reorderMetadata(createRunner(...args));
  try {
    await migrate();
  } finally {
    db.createQueryRunner = createRunner;
  }
  if (mode === 'empty')
    assert.ok(reorderedQueries > 0, '空库完整迁移确实收到乱序元数据');
  assert.equal(await db.showMigrations(), false);
  assert.equal(
    (
      await db.query(
        "SELECT code FROM sys_permission WHERE code LIKE 'system:department:%'",
      )
    ).length,
    5,
  );
  assert.equal(
    (
      await db.query(
        "SELECT rp.code FROM sys_role_permission rp JOIN sys_role r ON r.id=rp.role_id WHERE r.is_super_admin=1 AND rp.code LIKE 'system:department:%'",
      )
    ).length,
    5,
  );
  assert.equal(
    (
      await db.query(
        "SELECT rm.menu_id FROM sys_role_menu rm JOIN sys_role r ON r.id=rm.role_id JOIN sys_menu m ON m.id=rm.menu_id WHERE r.is_super_admin=1 AND m.code='departments'",
      )
    ).length,
    1,
  );
  await db.query(
    "UPDATE sys_menu SET title='客户部门标题',sort=88 WHERE code='departments'",
  );
  const runner = db.createQueryRunner();
  try {
    await migration.up(runner);
  } finally {
    await runner.release();
  }
  const menu = (
    await db.query("SELECT title,sort FROM sys_menu WHERE code='departments'")
  )[0];
  assert.equal(menu.title, '客户部门标题');
  assert.equal(menu.sort, 88);
  const state = async () => ({
    epoch: (
      await db.query(
        'SELECT authz_epoch AS epoch FROM sys_security_state WHERE id=1',
      )
    )[0].epoch,
    permissions: await db.query(
      "SELECT code,title,enabled FROM sys_permission WHERE code LIKE 'system:department:%' ORDER BY code",
    ),
    menu: await db.query(
      "SELECT title,sort,version FROM sys_menu WHERE code='departments'",
    ),
    history: await db.query(
      "SELECT name FROM sys_migrations WHERE name='Departments1796774400000'",
    ),
  });
  assert.equal(migration.name, 'Departments1796774400000');
  assert.equal((await state()).history.length, 1, '原历史名称只登记一次');
  const completed = await state();
  assert.deepEqual(
    await migrate(),
    [],
    '已完成的历史名称不会因替换包装类而重跑',
  );
  assert.deepEqual(
    await state(),
    completed,
    '已完成迁移不重复注册或递增 epoch',
  );

  const { Departments1796774400000 } =
    require('../dist/packages/database/src/migrations/1796774400000-departments') as typeof import('../packages/database/src/migrations/1796774400000-departments');
  const shuffled = reorderMetadata(db.createQueryRunner());
  try {
    await assert.rejects(
      () => new Departments1796774400000().up(shuffled),
      /sys_dept 结构与迁移定义不一致/,
      '同一合法表可以复现历史实现的误拒绝',
    );
    const before = reorderedQueries;
    await migration.up(shuffled);
    assert.ok(reorderedQueries > before, '恢复包装层确实处理乱序元数据');
  } finally {
    await shuffled.release();
  }
  console.log(
    `PASS ${mode}: legal unordered metadata, full migration identity compatibility`,
  );

  async function rejectInvalidSchema(pattern: RegExp) {
    const before = await state(),
      runner = db.createQueryRunner();
    try {
      await assert.rejects(() => migration.up(runner), pattern);
    } finally {
      await runner.release();
    }
    assert.deepEqual(
      await state(),
      before,
      '结构拒绝不得修改权限、菜单、epoch或迁移记录',
    );
  }
  await db.query(
    'ALTER TABLE sys_dept ADD INDEX review_dept_parent(parent_id)',
  );
  await db.query(
    'ALTER TABLE sys_dept DROP INDEX idx_dept_parent_sort, ADD INDEX idx_dept_parent_sort(sort,parent_id,id)',
  );
  await rejectInvalidSchema(/sys_dept 结构与迁移定义不一致/);
  const wrongIndex = await db.query(
    "SELECT COLUMN_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sys_dept' AND INDEX_NAME='idx_dept_parent_sort' ORDER BY SEQ_IN_INDEX",
  );
  assert.deepEqual(
    wrongIndex.map((r: { name: string }) => r.name),
    ['sort', 'parent_id', 'id'],
    '拒绝不得自动修正真实索引',
  );
  await db.query(
    'ALTER TABLE sys_dept DROP INDEX idx_dept_parent_sort, ADD INDEX idx_dept_parent_sort(parent_id,sort,id)',
  );
  await db.query('ALTER TABLE sys_dept DROP INDEX review_dept_parent');
  console.log(`PASS ${mode}: actual wrong index order rejected without writes`);

  for (const charset of ['latin1', 'utf8mb3']) {
    // 固定白名单 DDL，仅操作本轮空的迁移演练表。
    await db.query(
      charset === 'latin1'
        ? 'ALTER TABLE sys_dept MODIFY name VARCHAR(100) CHARACTER SET latin1 NOT NULL'
        : 'ALTER TABLE sys_dept MODIFY name VARCHAR(100) CHARACTER SET utf8mb3 NOT NULL',
    );
    await rejectInvalidSchema(/sys_dept.name 字符集必须为 utf8mb4/);
    const actual = await db.query(
      "SELECT CHARACTER_SET_NAME AS charset FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sys_dept' AND COLUMN_NAME='name'",
    );
    assert.equal(actual[0].charset, charset, '拒绝不得自动改客户列字符集');
    await db.query(
      'ALTER TABLE sys_dept MODIFY name VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL',
    );
  }
  console.log(`PASS ${mode}: latin1 and utf8mb3 rejected without writes`);
  const valid = db.createQueryRunner();
  try {
    await migration.up(valid);
  } finally {
    await valid.release();
  }
  await db.query(
    "INSERT INTO sys_dept(code,name,parent_id) VALUES ('migration-root','根部门😀',NULL)",
  );
  assert.equal(
    (await db.query("SELECT name FROM sys_dept WHERE code='migration-root'"))[0]
      .name,
    '根部门😀',
  );
  const root = (
    await db.query("SELECT id FROM sys_dept WHERE code='migration-root'")
  )[0].id;
  await db.query(
    "INSERT INTO sys_dept(code,name,parent_id) VALUES ('migration-child','子',?)",
    [root],
  );
  await assert.rejects(() =>
    db.query('DELETE FROM sys_dept WHERE id=?', [root]),
  );
  await assert.rejects(() =>
    db.query(
      "INSERT INTO sys_dept(code,name) VALUES ('migration-root','重复')",
    ),
  );
  const n = (await db.query('SELECT COUNT(*) AS n FROM sys_dept'))[0].n;
  await migrate();
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM sys_dept'))[0].n, n);
  console.log(
    `PASS DP-005 ${mode} migration: full history, grants, no customer overwrite, FK, uniqueness, rerun${mode === 'upgrade' ? ', interrupted registration recovery' : ''}`,
  );
} finally {
  await db.destroy();
}
