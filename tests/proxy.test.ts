import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { test } from 'node:test';
const require = createRequire(import.meta.url);
const { createApplication, closeApplication, trustedProxyIps } =
  require('../dist/apps/server/src/application.js') as typeof import('../apps/server/src/application');

test('代理配置只接受明确 IP，拒绝全信任、跳数、空条目和网段', () => {
  assert.deepEqual(trustedProxyIps(''), []);
  assert.deepEqual(trustedProxyIps('127.0.0.1, ::1'), ['127.0.0.1', '::1']);
  for (const value of [
    'true',
    '1',
    '*',
    'loopback',
    '127.0.0.1/8',
    '127.0.0.1,',
  ])
    assert.throws(() => trustedProxyIps(value), /TRUSTED_PROXY_IPS/);
});

for (const trusted of [false, true]) {
  test(
    trusted
      ? '可信代理按来源隔离限流，伪造前置地址不能绕过'
      : '默认不信任转发头，更换伪造来源仍被限流',
    async () => {
      const saved = {
        proxy: process.env.TRUSTED_PROXY_IPS,
        origin: process.env.APP_ORIGIN,
        export: process.env.OPENAPI_EXPORT,
      };
      process.env.TRUSTED_PROXY_IPS = trusted ? '127.0.0.1,::1' : '';
      process.env.APP_ORIGIN = 'http://proxy-test.invalid';
      const app = await createApplication(true);
      try {
        await app.listen(0, '127.0.0.1');
        const base = await app.getUrl();
        async function refresh(forwarded: string) {
          const response = await fetch(base + '/api/v1/auth/refresh', {
            method: 'POST',
            headers: {
              Origin: process.env.APP_ORIGIN!,
              'X-Forwarded-For': forwarded,
              'Content-Type': 'application/json',
            },
            body: '{}',
          });
          await response.arrayBuffer();
          return response;
        }
        for (let index = 0; index < 60; index++)
          assert.equal(
            (await refresh(`198.51.100.${index + 1}, 192.0.2.10`)).status,
            401,
          );
        const blocked = await refresh('198.51.100.200, 192.0.2.10');
        assert.equal(blocked.status, 429);
        assert.equal(blocked.headers.get('retry-after'), '60');
        assert.equal((await refresh('192.0.2.11')).status, trusted ? 401 : 429);
      } finally {
        await closeApplication(app);
        for (const [key, value] of Object.entries({
          TRUSTED_PROXY_IPS: saved.proxy,
          APP_ORIGIN: saved.origin,
          OPENAPI_EXPORT: saved.export,
        })) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    },
  );
}
