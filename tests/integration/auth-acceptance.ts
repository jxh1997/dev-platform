import { strict as assert } from 'node:assert';
import {
  Audit,
  Session,
  require,
  type IntegrationContext,
} from '../helpers/integration-context';

export async function runAuthAcceptance(context: IntegrationContext) {
  const { app, db, user, call, check, run, password, base } = context;
  await check('未知账号与错误密码使用相同错误且不创建成功会话', async () => {
    const account = await user('privacy', { list: 'SELF' });
    const count = await db
      .getRepository(Session)
      .countBy({ userId: account.id });
    const unknown = await call('/auth/login', {
      body: { username: `unknown_${run}`, password: 'Wrong123!' },
    });
    const wrong = await call('/auth/login', {
      body: { username: account.username, password: 'Wrong123!' },
    });
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, 401);
    for (const field of ['businessCode', 'message', 'data'])
      assert.deepEqual(unknown.body[field], wrong.body[field]);
    assert.equal(
      await db.getRepository(Session).countBy({ userId: account.id }),
      count,
    );
    assert.equal(
      await db
        .getRepository(Audit)
        .countBy({ userId: account.id, action: 'auth:login' }),
      1,
    );
  });
  await check('并发刷新仅一次轮换且旧凭证竞争撤销获胜会话', async () => {
    const account = await user('refresh_race', { list: 'SELF' });
    const results = await Promise.all(
      [0, 1].map(() =>
        call('/auth/refresh', { cookie: account.cookie, body: {} }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
    const rejected = results.find((r) => r.status === 401);
    assert.ok(rejected?.cookie === 'dp_refresh=', '失效凭证仍须清除 Cookie');
    const winner = results.find((r) => r.status === 200);
    assert.ok(winner);
    assert.equal(
      (await call('/auth/me', { token: winner.body.data.accessToken })).status,
      401,
    );
    const session = await db
      .getRepository(Session)
      .findOneByOrFail({ userId: account.id });
    assert.equal(session.generation, 2);
    assert.equal(session.revokedReason, 'refresh-reuse');
    assert.ok(session.revokedAt);
  });
  const ds = app.get(
    require('typeorm').DataSource,
  ) as import('typeorm').DataSource;
  await check('登录成功审计写入失败时会话一并回滚', async () => {
    const account = await user('login_audit', { list: 'SELF' });
    const sessions = await db
      .getRepository(Session)
      .countBy({ userId: account.id });
    const audits = await db
      .getRepository(Audit)
      .countBy({ userId: account.id, action: 'auth:login' });
    const original = ds.createQueryRunner.bind(ds);
    ds.createQueryRunner = (...args) => {
      const runner = original(...args),
        query = runner.query.bind(runner);
      runner.query = async (...params: Parameters<typeof query>) => {
        if (/INSERT INTO `?sys_audit/.test(String(params[0])))
          throw new Error('test-only login audit failure');
        return query(...params);
      };
      return runner;
    };
    try {
      assert.equal(
        (
          await call('/auth/login', {
            body: { username: account.username, password },
          })
        ).status,
        500,
      );
    } finally {
      ds.createQueryRunner = original;
    }
    assert.equal(
      await db.getRepository(Session).countBy({ userId: account.id }),
      sessions,
    );
    assert.equal(
      await db
        .getRepository(Audit)
        .countBy({ userId: account.id, action: 'auth:login' }),
      audits,
    );
    assert.equal(
      (await call('/auth/me', { token: account.token })).status,
      200,
    );
  });
  await check(
    '真实数据库连接池关闭时拒绝认证续期及就绪，恢复后可用',
    async () => {
      const account = await user('db_failure', { list: 'SELF' });
      await ds.destroy();
      try {
        const responses = [
          await call('/auth/me', { token: account.token }),
          await call('/auth/refresh', { cookie: account.cookie, body: {} }),
          await call('/health/ready'),
        ];
        assert.equal(
          responses[1]!.cookie,
          undefined,
          '依赖故障不得清除刷新 Cookie',
        );
        for (const response of responses) {
          assert.equal(response.status, 503);
          assert.equal(response.body.businessCode, 'DEPENDENCY_UNAVAILABLE');
        }
      } finally {
        await ds.initialize();
      }
      assert.equal(
        (await call('/auth/me', { token: account.token })).status,
        200,
      );
      assert.equal((await call('/health/ready')).status, 200);
      const refreshed = await call('/auth/refresh', {
        cookie: account.cookie,
        body: {},
      });
      assert.equal(refreshed.status, 200);
      assert.ok(refreshed.cookie);
      assert.equal(
        (await call('/auth/me', { token: refreshed.body.data.accessToken }))
          .status,
        200,
      );
    },
  );
  await check('错误密码达到账号限流后返回429与明确重试提示', async () => {
    // Use a fresh synthetic username: only the first request needs a real credential proof.
    const username = `limited_${run}`;
    const initial = await call('/auth/login', {
      body: { username, password: 'Wrong123!' },
    });
    assert.equal(initial.status, 401);
    // Missing proofs are still failed login attempts; they must not bypass account limiting.
    for (let index = 1; index < 10; index++) {
      const failed = await call('/auth/login', {
        body: { username, password: 'Wrong123!', captchaToken: 'x'.repeat(43) },
      });
      assert.equal(failed.status, 403);
    }
    const limited = await fetch(base + '/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: process.env.APP_ORIGIN!,
      },
      body: JSON.stringify({
        username,
        password: 'Wrong123!',
        captchaToken: 'x'.repeat(43),
      }),
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '60');
    assert.equal((await limited.json()).businessCode, 'RATE_LIMITED');
  });
}
