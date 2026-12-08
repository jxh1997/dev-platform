import { strict as assert } from 'node:assert';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { compare, hash } from 'bcryptjs';

const require = createRequire(import.meta.url);
const {
  createDataSource,
  User,
  UserRole,
  Role,
  Audit,
  Session,
  SecurityState,
} =
  require('../dist/packages/database/src') as typeof import('../packages/database/src');
const { recoverAdmin } =
  require('../dist/packages/database/src/admin-recovery.js') as typeof import('../packages/database/src/admin-recovery');
const { AuthService } =
  require('../dist/packages/backend-modules/src/auth/auth.service.js') as typeof import('../packages/backend-modules/src/auth/auth.service');
const run = randomUUID().slice(0, 8);
const project = `dev-platform-auth-${run}`;
const port = process.env.AUTH_TEST_DB_PORT ?? '13310';
assert.match(port, /^\d+$/);
assert.ok(Number(port) >= 1024 && Number(port) <= 65535);
assert.ok(!['13306', '13307', '13308', '13309'].includes(port));
const env: NodeJS.ProcessEnv = {
  ...process.env,
  APP_ENV: 'test',
  INSTANCE_ID: project,
  DB_HOST: '127.0.0.1',
  DB_PORT: port,
  DB_DATABASE: 'dev_platform_auth_test',
  DB_USERNAME: 'devplatform_auth_test',
  DB_PASSWORD: randomBytes(24).toString('hex'),
  MYSQL_ROOT_PASSWORD: randomBytes(24).toString('hex'),
  AUTH_TEST_DB_PORT: port,
  JWT_SECRET: randomBytes(32).toString('hex'),
};
const compose = [
  'compose',
  '-p',
  project,
  '-f',
  'deployment/compose.auth-test.yaml',
];
const db = createDataSource(env);
const password = randomUUID().slice(0, 12);
const recoveryPassword = randomUUID().slice(0, 12);
const reason =
  'Isolated acceptance test of an explicitly authorized administrator recovery';
const checks: string[] = [];
async function command(file: string, args: string[], vars = env) {
  return new Promise<{ code: number; output: string }>((resolve, reject) => {
    execFile(
      file,
      args,
      { env: vars, timeout: 120000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        try {
          const output = stdout + stderr;
          assert.equal(
            output.includes(password),
            false,
            '命令输出不得包含初始化密码',
          );
          assert.equal(
            output.includes(recoveryPassword),
            false,
            '命令输出不得包含恢复密码',
          );
          resolve({ code: error ? 1 : 0, output });
        } catch (failure) {
          reject(failure);
        }
      },
    );
  });
}
const cli = (
  action: string,
  vars: NodeJS.ProcessEnv = {},
  args: string[] = [],
) =>
  command(
    process.execPath,
    ['dist/packages/database/src/cli.js', action, ...args],
    { ...env, ...vars },
  );
async function check(name: string, fn: () => Promise<void>) {
  await fn();
  checks.push(name);
  console.log(`PASS ${name}`);
}
let started = false;
try {
  const up = await command('docker', [...compose, 'up', '-d', '--wait']);
  started = true;
  assert.equal(up.code, 0, '专用认证MySQL启动失败；检查本机端口与Docker状态');
  await db.initialize();
  console.log(
    `AUTH_CLI_PROJECT ${project} (volume retained; local port ${port})`,
  );
  await check('待迁移结构拒绝恢复', async () => {
    assert.equal((await db.query('SHOW TABLES')).length, 0);
    const result = await cli('admin-recover', {
      RECOVER_ADMIN_ID: '1',
      RECOVER_ADMIN_VERSION: '1',
      RECOVER_ADMIN_PASSWORD: recoveryPassword,
      RECOVER_ADMIN_REASON: reason,
    });
    assert.equal(result.code, 1);
    assert.match(result.output, /待执行迁移/);
    assert.equal((await db.query('SHOW TABLES')).length, 0);
  });
  assert.equal((await cli('run')).code, 0);
  await check('迁移后未完成初始化拒绝恢复', async () => {
    const result = await cli('admin-recover', {
      RECOVER_ADMIN_ID: '1',
      RECOVER_ADMIN_VERSION: '1',
      RECOVER_ADMIN_PASSWORD: recoveryPassword,
      RECOVER_ADMIN_REASON: reason,
    });
    assert.equal(result.code, 1);
    assert.match(result.output, /尚未完成初始化/);
  });
  await check('两个CLI并发初始化只能创建一个管理员及一份成功审计', async () => {
    const results = await Promise.all(
      ['a', 'b'].map((suffix) =>
        cli('admin', {
          INIT_ADMIN_USERNAME: `bootstrap_${run}_${suffix}`,
          INIT_ADMIN_PASSWORD: password,
        }),
      ),
    );
    assert.deepEqual(results.map((r) => r.code).sort(), [0, 1]);
    assert.equal(await db.getRepository(User).count(), 1);
    assert.equal(
      await db.getRepository(Audit).countBy({ action: 'system:admin:init' }),
      1,
    );
  });
  const admin = await db
    .getRepository(User)
    .findOneByOrFail({ realName: '平台管理员' });
  const vars = {
    RECOVER_ADMIN_ID: admin.id,
    RECOVER_ADMIN_VERSION: String(admin.version),
    RECOVER_ADMIN_PASSWORD: recoveryPassword,
    RECOVER_ADMIN_REASON: reason,
  };
  async function current() {
    return db
      .getRepository(User)
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.id = :id', { id: admin.id })
      .getOneOrFail();
  }
  await check('重复初始化与容器重启不修改已有管理员、密码或审计', async () => {
    const before = await current();
    assert.equal(
      (
        await cli('admin', {
          INIT_ADMIN_USERNAME: 'replacement',
          INIT_ADMIN_PASSWORD: recoveryPassword,
        })
      ).code,
      1,
    );
    assert.equal((await cli('show')).code, 0);
    assert.equal((await cli('run')).code, 0);
    await db.destroy();
    assert.equal(
      (await command('docker', [...compose, 'stop', 'mysql'])).code,
      0,
    );
    assert.equal(
      (await command('docker', [...compose, 'up', '-d', '--wait'])).code,
      0,
    );
    await db.initialize();
    const after = await current();
    assert.equal(before.passwordHash === after.passwordHash, true);
    assert.equal(after.username, before.username);
    assert.equal(await db.getRepository(User).count(), 1);
    assert.equal(
      await db.getRepository(Audit).countBy({ action: 'system:admin:init' }),
      1,
    );
  });
  await check(
    '缺少原因、非法ID／版本／密码、参数及原因含凭据均拒绝',
    async () => {
      for (const changes of [
        { RECOVER_ADMIN_REASON: '' },
        { RECOVER_ADMIN_REASON: reason + '\n' + reason },
        { RECOVER_ADMIN_REASON: recoveryPassword + reason },
        { RECOVER_ADMIN_ID: '0' },
        { RECOVER_ADMIN_ID: '18446744073709551616' },
        { RECOVER_ADMIN_VERSION: '0' },
        { RECOVER_ADMIN_VERSION: '2147483647' },
        { RECOVER_ADMIN_PASSWORD: '12345' },
        { RECOVER_ADMIN_PASSWORD: '1234567890123' },
      ])
        assert.equal(
          (await cli('admin-recover', { ...vars, ...changes })).code,
          1,
        );
      assert.equal(
        (await cli('admin-recover', vars, ['--unexpected'])).code,
        1,
      );
      assert.equal(
        (
          await cli('admin-recover', {
            ...vars,
            RECOVER_ADMIN_ID: '18446744073709551615',
          })
        ).code,
        1,
      );
      assert.equal(
        await db
          .getRepository(Audit)
          .countBy({ action: 'system:admin:recover' }),
        0,
      );
    },
  );
  await check('拒绝普通账号及停用的超级管理员角色，不擅自提权', async () => {
    const ordinary = await db.getRepository(User).save({
      username: `ordinary_${run}`,
      realName: '普通合成账号',
      passwordHash: await hash(password, 12),
      enabled: true,
      mustChangePassword: false,
      securityVersion: 1,
      version: 1,
    });
    assert.equal(
      (await cli('admin-recover', { ...vars, RECOVER_ADMIN_ID: ordinary.id }))
        .code,
      1,
    );
    assert.equal(
      await db.getRepository(UserRole).countBy({ userId: ordinary.id }),
      0,
    );
    const role = await db
      .getRepository(Role)
      .findOneByOrFail({ code: 'super-admin' });
    await db.getRepository(Role).update({ id: role.id }, { enabled: false });
    try {
      assert.equal((await cli('admin-recover', vars)).code, 1);
    } finally {
      await db.getRepository(Role).update({ id: role.id }, { enabled: true });
    }
  });
  const auth = new AuthService(db);
  // AuthService reads only the instance JWT configuration; credentials never enter a log.
  const oldSecret = process.env.JWT_SECRET,
    oldInstance = process.env.INSTANCE_ID;
  process.env.JWT_SECRET = env.JWT_SECRET;
  process.env.INSTANCE_ID = env.INSTANCE_ID;
  try {
    const signed = await auth.login(admin.username, password, randomUUID());
    await check(
      '恢复审计失败时密码、会话、版本及授权代次全部回滚',
      async () => {
        const before = await current();
        const epoch = await db
          .getRepository(SecurityState)
          .findOneByOrFail({ id: 1 });
        const original = db.createQueryRunner.bind(db);
        db.createQueryRunner = (...args) => {
          const runner = original(...args),
            query = runner.query.bind(runner);
          runner.query = async (...params: Parameters<typeof query>) => {
            if (/INSERT INTO `?sys_audit/.test(String(params[0])))
              throw new Error('test-only recovery audit failure');
            return query(...params);
          };
          return runner;
        };
        try {
          await assert.rejects(
            recoverAdmin(db, { ...env, ...vars }),
            /test-only recovery audit failure/,
          );
        } finally {
          db.createQueryRunner = original;
        }
        const after = await current();
        assert.equal(before.passwordHash === after.passwordHash, true);
        assert.equal(after.version, before.version);
        assert.equal(after.securityVersion, before.securityVersion);
        assert.equal(
          (await db.getRepository(SecurityState).findOneByOrFail({ id: 1 }))
            .authzEpoch,
          epoch.authzEpoch,
        );
        assert.equal(
          await db
            .getRepository(Audit)
            .countBy({ action: 'system:admin:recover' }),
          0,
        );
        assert.equal(
          (await auth.authenticate(signed.accessToken)).userId,
          admin.id,
        );
      },
    );
    await check(
      '同版本并发恢复仅成功一次，安全版本与审计各递增一次',
      async () => {
        const before = await current();
        const epoch = await db
          .getRepository(SecurityState)
          .findOneByOrFail({ id: 1 });
        const results = await Promise.all([
          cli('admin-recover', vars),
          cli('admin-recover', vars),
        ]);
        assert.deepEqual(results.map((r) => r.code).sort(), [0, 1]);
        const after = await current();
        assert.equal(after.version, before.version + 1);
        assert.equal(after.securityVersion, before.securityVersion + 1);
        assert.equal(after.mustChangePassword, true);
        assert.equal(after.enabled, true);
        assert.equal(await compare(recoveryPassword, after.passwordHash), true);
        assert.equal(
          BigInt(
            (await db.getRepository(SecurityState).findOneByOrFail({ id: 1 }))
              .authzEpoch,
          ),
          BigInt(epoch.authzEpoch) + 1n,
        );
        const audits = await db
          .getRepository(Audit)
          .findBy({ action: 'system:admin:recover' });
        assert.equal(audits.length, 1);
        assert.equal(audits[0]!.userId, '0');
        assert.equal(audits[0]!.resourceId, admin.id);
        assert.equal(audits[0]!.details.reason, reason);
        const text = JSON.stringify(audits[0]);
        assert.equal(text.includes(password), false);
        assert.equal(text.includes(recoveryPassword), false);
        assert.equal(text.includes('passwordHash'), false);
        assert.equal(text.includes('refreshHash'), false);
      },
    );
    await check(
      '恢复提交后旧Access与Refresh均拒绝，当前密码登录仍须改密',
      async () => {
        await assert.rejects(auth.authenticate(signed.accessToken));
        await assert.rejects(auth.refresh(signed.cookie));
        assert.equal(
          await db
            .getRepository(Session)
            .countBy({ userId: admin.id, revokedReason: 'admin-recovery' }),
          1,
        );
        await assert.rejects(
          auth.login(admin.username, password, randomUUID()),
        );
        const recovered = await auth.login(
          admin.username,
          recoveryPassword,
          randomUUID(),
        );
        assert.equal(
          (await auth.authenticate(recovered.accessToken)).mustChangePassword,
          true,
        );
      },
    );
    await check(
      '显式版本恢复已停用管理员，未创建账号或重写角色关系',
      async () => {
        const before = await current();
        await db
          .getRepository(User)
          .update({ id: admin.id }, { enabled: false });
        const count = await db.getRepository(User).count(),
          roles = await db
            .getRepository(UserRole)
            .countBy({ userId: admin.id });
        assert.equal(
          (
            await cli('admin-recover', {
              ...vars,
              RECOVER_ADMIN_VERSION: String(before.version),
            })
          ).code,
          0,
        );
        assert.equal((await current()).enabled, true);
        assert.equal(await db.getRepository(User).count(), count);
        assert.equal(
          await db.getRepository(UserRole).countBy({ userId: admin.id }),
          roles,
        );
      },
    );
  } finally {
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
    if (oldInstance === undefined) delete process.env.INSTANCE_ID;
    else process.env.INSTANCE_ID = oldInstance;
  }
  console.log(`真实MySQL认证CLI验证：${checks.length}组通过`);
} finally {
  if (db.isInitialized) await db.destroy();
  if (started) {
    const stopped = await command('docker', [...compose, 'stop', 'mysql']);
    assert.equal(stopped.code, 0, '专用测试MySQL停止失败');
  }
}
