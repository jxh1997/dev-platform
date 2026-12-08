import {
  test,
  expect,
  type Page,
  type BrowserContext,
  type Route,
} from '@playwright/test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { hash } from 'bcryptjs';
import { resolve } from 'node:path';
import { completeLoginSlider } from './login-helper';
const require = createRequire(import.meta.url);
const {
  createDataSource,
  User,
  Role,
  UserRole,
  RolePermission,
  RoleMenu,
  Menu,
  Session,
  DemoRecord,
} =
  require('../../dist/packages/database/src') as typeof import('../../packages/database/src');
if (
  process.env.APP_ENV !== 'test' ||
  process.env.INSTANCE_ID !== 'dev-platform-test' ||
  process.env.DB_DATABASE !== 'dev_platform_test' ||
  process.env.DB_USERNAME !== 'devplatform_test' ||
  !['localhost', '127.0.0.1'].includes(process.env.DB_HOST ?? '')
)
  throw new Error('会话E2E仅允许独立本机测试实例');
const db = createDataSource();
let username = `session_${randomUUID().slice(0, 8)}`;
const fixtureUserIds: string[] = [];
const password = randomUUID().slice(0, 12);
const rootUsername = `root_${randomUUID().slice(0, 8)}`;
let rootUserId = '';
const storesUrl = '/@fs' + resolve('packages/stores/src/index.ts');
let userId = '',
  roleId = '';
test.setTimeout(60000);
// Request traces may contain short-lived cookies. These tests retain only assertion results.
test.use({ trace: 'off', screenshot: 'off' });
test.beforeAll(async () => {
  await db.initialize();
  const user = await db.getRepository(User).save({
    username,
    realName: '合成会话验收账号',
    passwordHash: await hash(password, 12),
    enabled: true,
    mustChangePassword: false,
    securityVersion: 1,
    version: 1,
  });
  userId = user.id;
  fixtureUserIds.push(userId);
  const role = await db.getRepository(Role).save({
    code: username,
    name: '合成会话验收角色',
    enabled: true,
    isSuperAdmin: false,
    version: 1,
  });
  roleId = role.id;
  await db.getRepository(UserRole).insert({ userId, roleId });
  for (const action of ['list', 'read', 'create', 'update', 'delete'])
    await db
      .getRepository(RolePermission)
      .insert({ roleId, code: `demo:record:${action}`, scope: 'SELF' });
  const menu = await db
    .getRepository(Menu)
    .findOneByOrFail({ code: 'records' });
  await db.getRepository(RoleMenu).insert({ roleId, menuId: menu.id });
  const rootUser = await db.getRepository(User).save({
    username: rootUsername,
    realName: '合成状态验收管理员',
    passwordHash: await hash(password, 12),
    enabled: true,
    mustChangePassword: false,
    securityVersion: 1,
    version: 1,
  });
  rootUserId = rootUser.id;
  fixtureUserIds.push(rootUserId);
  const superRole = await db
    .getRepository(Role)
    .findOneByOrFail({ code: 'super-admin' });
  await db
    .getRepository(UserRole)
    .insert({ userId: rootUserId, roleId: superRole.id });
});
test.beforeEach(async () => {
  // 每个场景使用独立账号，避免正常回归流量耗尽同一账号的登录限流额度。
  username = `session_${randomUUID().slice(0, 8)}`;
  const user = await db.getRepository(User).save({
    username,
    realName: '合成会话验收账号',
    passwordHash: await hash(password, 12),
    enabled: true,
    mustChangePassword: false,
    securityVersion: 1,
    version: 1,
  });
  userId = user.id;
  fixtureUserIds.push(userId);
  await db.getRepository(UserRole).insert({ userId, roleId });
});
test.afterAll(async () => {
  try {
    for (const fixtureUserId of fixtureUserIds) {
      for (const table of [
        'sys_idempotency',
        'sys_audit',
        'sys_session',
        'sys_user_role',
        'sys_user_permission',
      ])
        await db.query(`DELETE FROM ${table} WHERE user_id=?`, [fixtureUserId]);
      await db.getRepository(DemoRecord).delete({ createdBy: fixtureUserId });
      await db.getRepository(User).delete({ id: fixtureUserId });
    }
    if (roleId) {
      await db.getRepository(RoleMenu).delete({ roleId });
      await db.getRepository(RolePermission).delete({ roleId });
      await db.getRepository(Role).delete({ id: roleId });
    }
  } finally {
    if (db.isInitialized) await db.destroy();
  }
});
async function signIn(page: Page, account = username) {
  await page.goto('/#/auth/login');
  await submitLogin(page, account);
  await expect(
    page.getByRole('heading', { name: '设备台账', exact: true }),
  ).toBeVisible();
}
async function submitLogin(page: Page, account = username) {
  await page.getByPlaceholder('请输入账号').fill(account);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(password);
  await completeLoginSlider(page);
  await page.getByRole('button', { name: 'login', exact: true }).click();
}
async function profile(page: Page) {
  return page
    .evaluate(async () => {
      const url = '/src/api/request.ts';
      const { requestClient } = await import(url);
      try {
        const me = await requestClient.get('/auth/me');
        return Boolean(me.userId);
      } catch {
        return false;
      }
    })
    .catch(() => false);
}
function expire(route: Route) {
  return route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({
      code: 401,
      businessCode: 'AUTH_ACCESS_EXPIRED',
      message: '到期传输夹具',
      data: null,
      requestId: 'session-expiry-fixture',
    }),
  });
}
async function expireOncePerPage(context: BrowserContext, ready?: () => void) {
  const expired = new Set<Page>();
  await context.route('**/api/v1/auth/me', async (route) => {
    const page = route.request().frame().page();
    if (!expired.has(page)) {
      expired.add(page);
      if (expired.size === 2) ready?.();
      await expire(route);
    } else await route.continue();
  });
}
test('同页并发到期请求合并一次真实刷新并有限重放只读请求', async ({
  page,
  context,
}) => {
  await signIn(page);
  let expired = 0,
    refreshes = 0;
  let release!: () => void;
  const allExpired = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route('**/api/v1/auth/me', async (route) => {
    if (!route.request().headers()['x-devplatform-retried']) {
      expired++;
      if (expired === 6) release();
      await expire(route);
    } else await route.continue();
  });
  await context.route('**/api/v1/auth/refresh', async (route) => {
    refreshes++;
    await allExpired;
    await route.continue();
  });
  const results = await page.evaluate(async () => {
    const url = '/src/api/request.ts';
    const { requestClient } = await import(url);
    return Promise.all(
      Array.from({ length: 6 }, async () =>
        Boolean((await requestClient.get('/auth/me')).userId),
      ),
    );
  });
  expect(results).toEqual(Array(6).fill(true));
  expect(expired).toBe(6);
  expect(refreshes).toBe(1);
});
test('同一浏览器两个真实标签通过Web Locks串行续期且保持有效', async ({
  page,
  context,
}) => {
  await signIn(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(
    other.getByRole('heading', { name: '设备台账', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => Boolean(navigator.locks))).toBe(true);
  let release!: () => void;
  const expired = new Promise<void>((resolve) => {
    release = resolve;
  });
  await expireOncePerPage(context, release);
  let refreshes = 0;
  await context.route('**/api/v1/auth/refresh', async (route) => {
    refreshes++;
    await expired;
    await route.continue();
  });
  expect(await Promise.all([profile(page), profile(other)])).toEqual([
    true,
    true,
  ]);
  expect(refreshes).toBe(2);
  expect(await profile(page)).toBe(true);
  expect(await profile(other)).toBe(true);
});
test('无Web Locks的真实标签竞争保持严格复用撤销并安全重新登录', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', {
      value: undefined,
      configurable: true,
    });
  });
  await signIn(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(
    other.getByRole('heading', { name: '设备台账', exact: true }),
  ).toBeVisible();
  await expireOncePerPage(context);
  let release!: () => void;
  const both = new Promise<void>((resolve) => {
    release = resolve;
  });
  let refreshes = 0;
  await context.route('**/api/v1/auth/refresh', async (route) => {
    refreshes++;
    if (refreshes === 2) release();
    await both;
    await route.continue();
  });
  await Promise.all([profile(page), profile(other)]);
  // A read already in flight may finish before the competing reuse commits.
  // Once both refreshes finish, every new request must observe revocation.
  expect(await Promise.all([profile(page), profile(other)])).toEqual([
    false,
    false,
  ]);
  await expect(page).toHaveURL(/#\/auth\/login/);
  await expect(other).toHaveURL(/#\/auth\/login/);
  expect(refreshes).toBeLessThanOrEqual(4);
  const sessions = await db.getRepository(Session).findBy({ userId });
  expect(
    sessions.some((session) => session.revokedReason === 'refresh-reuse'),
  ).toBe(true);
});
test('真实刷新提交后丢失响应保留现场，下次续期检测复用后返回登录', async ({
  page,
  context,
}) => {
  await signIn(page);
  const oldCookies = (await context.cookies()).filter(
    (cookie) => cookie.name === 'dp_refresh',
  );
  assert.equal(oldCookies.length, 1);
  let expired = false,
    refreshes = 0;
  await context.route('**/api/v1/auth/me', async (route) => {
    if (!expired) {
      expired = true;
      await expire(route);
    } else await route.continue();
  });
  await context.route('**/api/v1/auth/refresh', async (route) => {
    refreshes++;
    if (refreshes === 1) {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      // Emulate a response lost before Set-Cookie reaches the browser.
      await context.addCookies(oldCookies);
      await route.abort('failed');
    } else await route.continue();
  });
  expect(await profile(page)).toBe(false);
  await expect(page).not.toHaveURL(/#\/auth\/login/);
  expect(refreshes).toBe(1);
  // 丢响应与未提交故障无法区分；不自动重试，下一次显式操作才检测旧凭证重用。
  expired = false;
  expect(await profile(page)).toBe(false);
  await expect(page).toHaveURL(/#\/auth\/login/);
  expect(refreshes).toBe(2);
  const sessions = await db.getRepository(Session).findBy({ userId });
  expect(
    sessions.some((session) => session.revokedReason === 'refresh-reuse'),
  ).toBe(true);
});
test('写请求到期后不自动重放，沿用原幂等键手工重试只写一次', async ({
  page,
  context,
}) => {
  await signIn(page);
  const code = `SESSION-${randomUUID().slice(0, 8).toUpperCase()}`,
    key = randomUUID();
  let writes = 0;
  await context.route('**/api/v1/demo/records', async (route) => {
    if (route.request().method() === 'POST') {
      writes++;
      if (writes === 1) {
        await expire(route);
        return;
      }
    }
    await route.continue();
  });
  async function write() {
    return page.evaluate(
      async ({ code, key }) => {
        const url = '/src/api/request.ts';
        const { requestClient } = await import(url);
        try {
          const result = await requestClient.post(
            '/demo/records',
            { code, name: '合成会话设备' },
            { headers: { 'Idempotency-Key': key } },
          );
          return Boolean(result.id);
        } catch {
          return false;
        }
      },
      { code, key },
    );
  }
  expect(await write()).toBe(false);
  expect(writes).toBe(1);
  expect(await db.getRepository(DemoRecord).countBy({ code })).toBe(0);
  expect(await write()).toBe(true);
  expect(writes).toBe(2);
  expect(await db.getRepository(DemoRecord).countBy({ code })).toBe(1);
});
test('离开登录页并退出返回后已消费滑块不再复用', async ({ page }) => {
  await signIn(page);
  await page.evaluate(async () => {
    const url = '/src/store/auth.ts';
    const { useAuthStore } = await import(url);
    await useAuthStore().logout(false);
  });
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '0');
  await expect(page.getByText('验证通过', { exact: true })).toBeHidden();
  await page.getByPlaceholder('请输入账号').fill(username);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(password);
  let requests = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/auth/login')) requests++;
  });
  await page.getByRole('button', { name: 'login', exact: true }).click();
  await expect(
    page.getByText('请先完成滑块验证', { exact: true }),
  ).toBeVisible();
  expect(requests).toBe(0);
});

for (const failure of ['network', '429', '503'] as const) {
  test(`刷新${failure}临时失败保留凭证，人工重试恢复真实会话`, async ({
    page,
    context,
  }) => {
    await signIn(page);
    const before = (await context.cookies()).find(
      (cookie) => cookie.name === 'dp_refresh',
    );
    expect(before).toBeDefined();
    let refreshes = 0;
    await context.route('**/api/v1/auth/me', expire);
    await context.route('**/api/v1/auth/refresh', async (route) => {
      refreshes++;
      if (failure === 'network') await route.abort('failed');
      else
        await route.fulfill({
          status: Number(failure),
          contentType: 'application/json',
          body: JSON.stringify({
            code: Number(failure),
            businessCode:
              failure === '429' ? 'RATE_LIMITED' : 'DEPENDENCY_UNAVAILABLE',
            message: '临时故障夹具',
            data: null,
            requestId: 'refresh-transient-fixture',
          }),
        });
    });
    expect(await profile(page)).toBe(false);
    expect(refreshes).toBe(1);
    await expect(page).not.toHaveURL(/#\/auth\/login/);
    expect(
      (await context.cookies()).find((cookie) => cookie.name === 'dp_refresh')
        ?.value,
    ).toBe(before?.value);
    await context.unroute('**/api/v1/auth/refresh');
    let expired = false;
    await context.unroute('**/api/v1/auth/me');
    // 原 Access 仍有效，真实读取证明临时故障未清空本地凭证。
    expect(await profile(page)).toBe(true);
    await context.route('**/api/v1/auth/me', async (route) => {
      if (!expired) {
        expired = true;
        await expire(route);
      } else await route.continue();
    });
    expect(await profile(page)).toBe(true);
    expect(
      (await context.cookies()).find((cookie) => cookie.name === 'dp_refresh')
        ?.value,
    ).not.toBe(before?.value);
  });
}

async function sessionSnapshot(page: Page) {
  return page.evaluate(async (storesUrl) => {
    const { useAccessStore, useUserStore } = await import(storesUrl);
    const url = '/src/router/index.ts';
    const { router } = await import(url);
    const access = useAccessStore(),
      user = useUserStore();
    return {
      hasToken: Boolean(access.accessToken),
      checked: access.isAccessChecked,
      codes: access.accessCodes.length,
      menus: access.accessMenus.length,
      accessRoutes: access.accessRoutes.length,
      user: user.userInfo?.username ?? null,
      roles: user.userRoles.length,
      routeNames: router
        .getRoutes()
        .map((route: { name?: string }) => String(route.name)),
    };
  }, storesUrl);
}
function expectCleared(state: Awaited<ReturnType<typeof sessionSnapshot>>) {
  expect(state.hasToken).toBe(false);
  expect(state.checked).toBe(false);
  expect(state.codes).toBe(0);
  expect(state.menus).toBe(0);
  expect(state.accessRoutes).toBe(0);
  expect(state.user).toBeNull();
  expect(state.roles).toBe(0);
  expect(state.routeNames).not.toContain('AccountSessions');
}
test('管理员会话失效后同页登录普通账号，旧身份菜单和路由全部清理', async ({
  page,
}) => {
  await signIn(page, rootUsername);
  const rootState = await sessionSnapshot(page);
  expect(rootState.routeNames).toContain('SystemUsers');
  await db
    .getRepository(Session)
    .update(
      { userId: rootUserId },
      { revokedAt: new Date(), revokedReason: 'state-test-revoke' },
    );
  expect(await profile(page)).toBe(false);
  await expect(page).toHaveURL(/#\/auth\/login/);
  expectCleared(await sessionSnapshot(page));
  await submitLogin(page);
  await expect(
    page.getByRole('heading', { name: '设备台账', exact: true }),
  ).toBeVisible();
  const member = await sessionSnapshot(page);
  expect(member.user).toBe(username);
  expect(member.checked).toBe(true);
  expect(member.routeNames).not.toContain('SystemUsers');
  expect(member.routeNames).not.toContain('SystemRoles');
  expect(
    await page.evaluate(async () => {
      const url = '/src/api/request.ts';
      const { requestClient } = await import(url);
      try {
        await requestClient.get('/system/users');
        return false;
      } catch (error) {
        return Boolean(
          error &&
          typeof error === 'object' &&
          'businessCode' in error &&
          error.businessCode === 'AUTHZ_DENIED',
        );
      }
    }),
  ).toBe(true);
});
test('退出网络失败明确提示并保留现场，点击重试后真实撤销会话', async ({
  page,
  context,
}) => {
  await signIn(page);
  await context.route('**/api/v1/auth/logout', (route) =>
    route.abort('failed'),
  );
  expect(
    await page.evaluate(async () => {
      const url = '/src/store/auth.ts';
      const { useAuthStore } = await import(url);
      return useAuthStore().logout(false);
    }),
  ).toBe(false);
  await expect(
    page.getByText('退出未完成，服务器会话尚未确认撤销，请重试退出。', {
      exact: true,
    }),
  ).toBeVisible();
  expect((await sessionSnapshot(page)).hasToken).toBe(true);
  expect(await profile(page)).toBe(true);
  const active = await db.getRepository(Session).findBy({ userId });
  const ids = active.filter((s) => !s.revokedAt).map((s) => s.id);
  expect(ids.length).toBeGreaterThan(0);
  await context.unroute('**/api/v1/auth/logout');
  await page.getByRole('button', { name: '重试退出', exact: true }).click();
  await expect(page).toHaveURL(/#\/auth\/login/);
  expectCleared(await sessionSnapshot(page));
  for (const id of ids)
    expect(
      (await db.getRepository(Session).findOneByOrFail({ id })).revokedAt,
    ).not.toBeNull();
  await expect
    .poll(async () =>
      (await context.cookies()).some((cookie) => cookie.name === 'dp_refresh'),
    )
    .toBe(false);
});
for (const endpoint of ['me', 'permissions', 'menus']) {
  test(`登录初始化${endpoint}失败清理本地状态并撤销本次真实会话`, async ({
    page,
    context,
  }) => {
    await page.goto('/#/auth/login');
    await context.route(`**/api/v1/auth/${endpoint}`, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 503,
          businessCode: 'DEPENDENCY_UNAVAILABLE',
          message: '初始化故障夹具',
          data: null,
          requestId: 'state-init-fixture',
        }),
      }),
    );
    const before = new Set(
      (await db.getRepository(Session).findBy({ userId })).map((s) => s.id),
    );
    await submitLogin(page);
    await expect
      .poll(async () => {
        const rows = (
          await db.getRepository(Session).findBy({ userId })
        ).filter((s) => !before.has(s.id));
        return rows.length === 1 && rows[0]?.revokedReason === 'logout';
      })
      .toBe(true);
    await expect(page).toHaveURL(/#\/auth\/login/);
    expectCleared(await sessionSnapshot(page));
    expect(
      (await context.cookies()).some((cookie) => cookie.name === 'dp_refresh'),
    ).toBe(false);
    await context.unroute(`**/api/v1/auth/${endpoint}`);
    await submitLogin(page);
    await expect(
      page.getByRole('heading', { name: '设备台账', exact: true }),
    ).toBeVisible();
  });
}
test('登录初始化及补偿退出同时失败，清理本地并提供退出重试入口', async ({
  page,
  context,
}) => {
  await page.goto('/#/auth/login');
  await context.route('**/api/v1/auth/permissions', (route) =>
    route.abort('failed'),
  );
  await context.route('**/api/v1/auth/logout', (route) =>
    route.abort('failed'),
  );
  await submitLogin(page);
  await expect(
    page.getByText('登录初始化失败，服务器会话尚未确认撤销，请重试退出。', {
      exact: true,
    }),
  ).toBeVisible();
  expectCleared(await sessionSnapshot(page));
  expect(
    (await context.cookies()).some((cookie) => cookie.name === 'dp_refresh'),
  ).toBe(true);
  await context.unroute('**/api/v1/auth/logout');
  await page.getByRole('button', { name: '重试退出', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '重试退出', exact: true }),
  ).toBeHidden();
  await expect
    .poll(async () =>
      (await context.cookies()).some((cookie) => cookie.name === 'dp_refresh'),
    )
    .toBe(false);
});

test('旧账号迟到401不能清除同页重新登录的新账号', async ({ page, context }) => {
  await signIn(page, rootUsername);
  let release: (() => void) | undefined;
  await context.route('**/api/v1/auth/me?late=1', async (route) => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 401,
        businessCode: 'AUTH_SESSION_REVOKED',
        message: '旧身份迟到响应',
        data: null,
        requestId: 'late-session-fixture',
      }),
    });
  });
  const late = page.evaluate(async () => {
    const url = '/src/api/request.ts';
    const { requestClient } = await import(url);
    try {
      await requestClient.get('/auth/me?late=1');
      return true;
    } catch {
      return false;
    }
  });
  await expect.poll(() => Boolean(release)).toBe(true);
  try {
    await db
      .getRepository(Session)
      .update(
        { userId: rootUserId },
        { revokedAt: new Date(), revokedReason: 'late-test-revoke' },
      );
    expect(await profile(page)).toBe(false);
    await expect(page).toHaveURL(/#\/auth\/login/);
    await submitLogin(page);
    await expect(
      page.getByRole('heading', { name: '设备台账', exact: true }),
    ).toBeVisible();
  } finally {
    release?.();
  }
  expect(await late).toBe(false);
  expect((await sessionSnapshot(page)).user).toBe(username);
  expect(await profile(page)).toBe(true);
});

async function recordPair() {
  const pair = [];
  for (const letter of ['A', 'B']) {
    const code = `BOUNDARY-${randomUUID().slice(0, 8).toUpperCase()}-${letter}`;
    await db.getRepository(DemoRecord).insert({
      code,
      name: `边界合成${letter}`,
      status: 'enabled',
      remark: null,
      createdBy: userId,
      updatedBy: userId,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });
    pair.push(await db.getRepository(DemoRecord).findOneByOrFail({ code }));
  }
  return pair;
}
async function dirtyRole(page: Page) {
  await page.evaluate(async () => {
    const url = '/src/router/index.ts';
    const { router } = await import(url);
    await router.push('/system/roles');
  });
  await page.getByRole('button', { name: '新增角色', exact: true }).click();
  await page
    .getByLabel('角色编码', { exact: true })
    .fill(`draft-${randomUUID().slice(0, 8)}`);
  await page.getByLabel('角色名称', { exact: true }).fill('未保存的边界草稿');
}
async function revokeRoot() {
  await db
    .getRepository(Session)
    .update(
      { userId: rootUserId },
      { revokedAt: new Date(), revokedReason: 'boundary-revoke' },
    );
}
for (const late of ['success', 'failure', 'closed', 'unmounted'] as const) {
  test(`台账迟到${late}不覆盖最后选择或重新打开表单`, async ({
    page,
    context,
  }) => {
    const [a, b] = await recordPair();
    await signIn(page);
    let release: (() => void) | undefined;
    const replied = page.waitForResponse((r) =>
      new URL(r.url()).pathname.endsWith(`/demo/records/${a!.id}`),
    );
    await context.route(`**/api/v1/demo/records/${a!.id}`, async (route) => {
      const response = await route.fetch();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      if (late === 'failure')
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 503,
            businessCode: 'DEPENDENCY_UNAVAILABLE',
            message: '过期详情响应',
            data: null,
            requestId: 'late-detail-fixture',
          }),
        });
      else await route.fulfill({ response });
    });
    const row = (code: string) =>
      page
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: code, exact: true }) });
    await row(a!.code)
      .getByRole('button', { name: '编辑', exact: true })
      .click();
    await expect.poll(() => Boolean(release)).toBe(true);
    try {
      if (late !== 'unmounted') {
        await row(b!.code)
          .getByRole('button', { name: '编辑', exact: true })
          .click();
        await expect(page.getByPlaceholder('请输入设备名称')).toHaveValue(
          b!.name,
        );
        if (late === 'closed') {
          await page
            .getByRole('dialog')
            .getByRole('button', { name: '取消', exact: true })
            .click();
          await expect(page.getByRole('dialog')).toBeHidden();
        }
      } else {
        await page.evaluate(async () => {
          const url = '/src/router/index.ts';
          const { router } = await import(url);
          await router.push('/account/sessions');
        });
        await expect(page).toHaveURL(/#\/account\/sessions/);
      }
    } finally {
      release?.();
    }
    await (await replied).finished();
    // 真实请求 Promise 及 Vue 更新均完成后检查，避免迟到回调尚未执行的假阳性。
    await page.evaluate(
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    );
    if (late === 'closed' || late === 'unmounted') {
      await expect(page.getByRole('dialog')).toBeHidden();
      if (late === 'closed') {
        await page
          .getByRole('button', { name: '新增设备', exact: true })
          .click();
        await expect(page.getByPlaceholder('请输入设备名称')).toHaveValue('');
      }
    } else {
      await expect(page.getByPlaceholder('请输入设备名称')).toHaveValue(
        b!.name,
      );
      await expect(
        page.getByText('无法读取最新记录，请重试', { exact: true }),
      ).toBeHidden();
      await page.getByPlaceholder('请输入设备名称').fill('仅更新最后选择B');
      await page.getByRole('button', { name: '保存设备', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
      expect(
        (await db.getRepository(DemoRecord).findOneByOrFail({ id: a!.id }))
          .name,
      ).toBe(a!.name);
      expect(
        (await db.getRepository(DemoRecord).findOneByOrFail({ id: b!.id }))
          .name,
      ).toBe('仅更新最后选择B');
    }
  });
}
test('正常导航取消仍保留草稿', async ({ page }) => {
  await signIn(page, rootUsername);
  await dirtyRole(page);
  const navigation = page.evaluate(async () => {
    const url = '/src/router/index.ts';
    const { router } = await import(url);
    await router.push('/account/sessions');
  });
  await expect(
    page.getByText('离开后将丢失未保存的修改。', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await navigation;
  await expect(page).toHaveURL(/#\/system\/roles/);
  await expect(page.getByLabel('角色名称', { exact: true })).toHaveValue(
    '未保存的边界草稿',
  );
  expect((await sessionSnapshot(page)).hasToken).toBe(true);
});
for (const saving of [false, true]) {
  test(`角色表单${saving ? '保存中' : '有草稿'}遇会话撤销直接进入登录页`, async ({
    page,
    context,
  }) => {
    await signIn(page, rootUsername);
    await dirtyRole(page);
    let release: (() => void) | undefined;
    if (saving) {
      await context.route('**/api/v1/system/roles', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 401,
            businessCode: 'AUTH_SESSION_REVOKED',
            message: '保存期间会话失效',
            data: null,
            requestId: 'saving-revoke-fixture',
          }),
        });
      });
      await page.getByRole('button', { name: '保存角色', exact: true }).click();
      await expect.poll(() => Boolean(release)).toBe(true);
    }
    try {
      await revokeRoot();
      expect(await profile(page)).toBe(false);
      await expect(page).toHaveURL(/#\/auth\/login/);
      expectCleared(await sessionSnapshot(page));
      await expect(
        page.getByText('离开后将丢失未保存的修改。', { exact: true }),
      ).toBeHidden();
      await expect(page.getByLabel('角色名称', { exact: true })).toBeHidden();
    } finally {
      release?.();
    }
  });
}
test('有草稿时成功退出不被守卫阻拦，返回成功对应实际登录页', async ({
  page,
  context,
}) => {
  await signIn(page, rootUsername);
  await dirtyRole(page);
  expect(
    await page.evaluate(async () => {
      const url = '/src/store/auth.ts';
      const { useAuthStore } = await import(url);
      return useAuthStore().logout(false);
    }),
  ).toBe(true);
  await expect(page).toHaveURL(/#\/auth\/login/);
  expectCleared(await sessionSnapshot(page));
  await expect(
    page.getByText('离开后将丢失未保存的修改。', { exact: true }),
  ).toBeHidden();
  expect(
    (await context.cookies()).some((cookie) => cookie.name === 'dp_refresh'),
  ).toBe(false);
  expect(
    (await db.getRepository(Session).findBy({ userId: rootUserId })).every(
      (s) => Boolean(s.revokedAt),
    ),
  ).toBe(true);
});
test('有草稿时退出网络失败保留现场，重试成功进入登录页', async ({
  page,
  context,
}) => {
  await signIn(page, rootUsername);
  await dirtyRole(page);
  await context.route('**/api/v1/auth/logout', (route) =>
    route.abort('failed'),
  );
  expect(
    await page.evaluate(async () => {
      const url = '/src/store/auth.ts';
      const { useAuthStore } = await import(url);
      return useAuthStore().logout(false);
    }),
  ).toBe(false);
  await expect(page).toHaveURL(/#\/system\/roles/);
  await expect(page.getByLabel('角色名称', { exact: true })).toHaveValue(
    '未保存的边界草稿',
  );
  expect((await sessionSnapshot(page)).hasToken).toBe(true);
  await context.unroute('**/api/v1/auth/logout');
  await page.getByRole('button', { name: '重试退出', exact: true }).click();
  await expect(page).toHaveURL(/#\/auth\/login/);
  expectCleared(await sessionSnapshot(page));
});
test('草稿离开确认已打开时撤销会话，关闭旧确认并进入登录页', async ({
  page,
}) => {
  await signIn(page, rootUsername);
  await dirtyRole(page);
  const navigation = page
    .evaluate(async () => {
      const url = '/src/router/index.ts';
      const { router } = await import(url);
      await router.push('/account/sessions');
    })
    .then(
      () => true,
      () => false,
    );
  await expect(
    page.getByText('离开后将丢失未保存的修改。', { exact: true }),
  ).toBeVisible();
  await revokeRoot();
  expect(await profile(page)).toBe(false);
  expect(
    await Promise.race([
      navigation,
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000)),
    ]),
  ).toBe(true);
  await expect(page).toHaveURL(/#\/auth\/login/);
  await expect(
    page.getByText('离开后将丢失未保存的修改。', { exact: true }),
  ).toBeHidden();
  expectCleared(await sessionSnapshot(page));
});
test('退出导航被其他守卫取消时不报告成功，解除后可重试', async ({ page }) => {
  await signIn(page, rootUsername);
  await dirtyRole(page);
  const result = await page.evaluate(async () => {
    const authUrl = '/src/store/auth.ts',
      routerUrl = '/src/router/index.ts';
    const { useAuthStore } = await import(authUrl),
      { router } = await import(routerUrl);
    const remove = router.beforeEach((to: { path: string }) =>
      to.path === '/auth/login' ? false : true,
    );
    try {
      return await useAuthStore().logout(false);
    } finally {
      remove();
    }
  });
  expect(result).toBe(false);
  await expect(
    page.getByText('服务器会话已退出，但登录页跳转未完成，请重试退出。', {
      exact: true,
    }),
  ).toBeVisible();
  expect((await sessionSnapshot(page)).hasToken).toBe(false);
  await page.getByRole('button', { name: '重试退出', exact: true }).click();
  await expect(page).toHaveURL(/#\/auth\/login/);
  expectCleared(await sessionSnapshot(page));
});
