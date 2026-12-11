import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { hash } from 'bcryptjs';
import { completeLoginSlider } from './login-helper';
const require = createRequire(import.meta.url);
const {
  createDataSource,
  User,
  UserRole,
  Role,
  RoleMenu,
  RolePermission,
  Department,
  Menu,
  DemoRecord,
  Session,
  Audit,
} =
  require('../../dist/packages/database/src') as typeof import('../../packages/database/src');
if (
  process.env.APP_ENV !== 'test' ||
  process.env.INSTANCE_ID !== 'dev-platform-test' ||
  process.env.DB_DATABASE !== 'dev_platform_test' ||
  process.env.DB_USERNAME !== 'devplatform_test' ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '')
)
  throw new Error('仅允许专用本机测试环境');
const db = createDataSource(),
  password = randomUUID().slice(0, 12);
let passwordHash = '';
let f: Awaited<ReturnType<typeof fixture>>;
const extraDepartments: string[] = [],
  extraMenus: string[] = [];
type Mode = 'departments' | 'roles' | 'menus' | 'records';
const modes: Mode[] = ['departments', 'roles', 'menus', 'records'];
test.use({ trace: 'off', screenshot: 'off', actionTimeout: 10000 });
test.setTimeout(60000);
test.beforeAll(async () => {
  await db.initialize();
  passwordHash = await hash(password, 12);
});
async function fixture() {
  const run = randomUUID().slice(0, 8),
    code = `list-confirm-${run}`,
    username = `list_${run}`;
  await db.manager.insert(User, {
    username,
    realName: '合成列表管理员',
    passwordHash,
    enabled: true,
    mustChangePassword: false,
    securityVersion: 1,
    version: 1,
  });
  const user = await db.manager.findOneByOrFail(User, { username }),
    superRole = await db.manager.findOneByOrFail(Role, { code: 'super-admin' });
  await db.manager.insert(UserRole, { userId: user.id, roleId: superRole.id });
  await db.manager.insert(Department, {
    code,
    name: '合成确认部门',
    parentId: null,
    sort: 0,
    enabled: true,
    version: 1,
  });
  await db.manager.insert(Role, {
    code,
    name: '合成确认角色',
    enabled: true,
    isSuperAdmin: false,
    version: 1,
  });
  await db.manager.insert(Menu, {
    code,
    name: `ListConfirm${run}`,
    path: `/list-confirm-${run}`,
    title: '合成确认目录',
    icon: 'lucide:folder',
    type: 'directory',
    parentId: null,
    component: '',
    permission: '',
    sort: 0,
    enabled: true,
    visible: true,
    version: 1,
  });
  await db.manager.insert(DemoRecord, {
    code,
    name: '合成确认设备',
    status: 'enabled',
    remark: null,
    createdBy: user.id,
    updatedBy: user.id,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  });
  return {
    user,
    code,
    department: await db.manager.findOneByOrFail(Department, { code }),
    role: await db.manager.findOneByOrFail(Role, { code }),
    menu: await db.manager.findOneByOrFail(Menu, { code }),
    record: await db.manager.findOneByOrFail(DemoRecord, { code }),
  };
}
test.beforeEach(async () => {
  extraDepartments.length = 0;
  extraMenus.length = 0;
  f = await fixture();
});
test.afterEach(async () => {
  for (const id of extraDepartments)
    await db.manager.delete(Department, { id });
  for (const id of extraMenus) await db.manager.delete(Menu, { id });
  await db.manager.delete(DemoRecord, { id: f.record.id });
  await db.manager.delete(RoleMenu, { roleId: f.role.id });
  await db.manager.delete(RolePermission, { roleId: f.role.id });
  for (const table of [
    'sys_user_role',
    'sys_user_permission',
    'sys_session',
    'sys_idempotency',
    'sys_audit',
  ])
    await db.query(`DELETE FROM ${table} WHERE user_id=?`, [f.user.id]);
  await db.manager.delete(User, { id: f.user.id });
  await db.manager.delete(Department, { id: f.department.id });
  await db.manager.delete(Menu, { id: f.menu.id });
  await db.manager.delete(Role, { id: f.role.id });
});
test.afterAll(async () => {
  if (db.isInitialized) await db.destroy();
});
async function signIn(page: Page, navigate = true) {
  if (navigate) await page.goto('/#/auth/login');
  await page.getByPlaceholder('请输入账号').fill(f.user.username);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(password);
  await completeLoginSlider(page);
  await page.getByRole('button', { name: 'login', exact: true }).click();
  if (navigate)
    await expect(
      page.getByRole('heading', { name: '设备台账', exact: true }),
    ).toBeVisible();
  else await expect(page).not.toHaveURL(/#\/auth\/login/);
}
const path = (mode: Mode) =>
  mode === 'records' ? '/demo/records' : `/system/${mode}`;
const otherPath = (mode: Mode) =>
  mode === 'records' ? '/system/departments' : '/demo/records';
const id = (mode: Mode) =>
  mode === 'departments'
    ? f.department.id
    : mode === 'roles'
      ? f.role.id
      : mode === 'menus'
        ? f.menu.id
        : f.record.id;
const endpoint = (mode: Mode) => `/api/v1${path(mode)}/${id(mode)}/delete`;
const title = (mode: Mode) =>
  mode === 'departments'
    ? '确认删除部门'
    : mode === 'roles'
      ? '确认删除角色'
      : mode === 'menus'
        ? '确认删除菜单'
        : '确认删除';
async function navigate(page: Page, to: string) {
  await page.evaluate(async (path) => {
    const url = '/src/router/index.ts';
    const { router } = await import(url);
    await router.push(path);
  }, to);
}
function row(page: Page) {
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: f.code, exact: true }) });
}
async function visit(page: Page, mode: Mode) {
  await navigate(page, otherPath(mode));
  await navigate(page, path(mode));
  await expect(row(page)).toBeVisible();
}
async function confirmDelete(page: Page, mode: Mode) {
  await row(page).getByRole('button', { name: '删除', exact: true }).click();
  const box = page.getByRole('dialog', { name: title(mode), exact: true });
  await expect(box).toBeVisible();
  return box;
}
async function unchanged(mode: Mode, version = 1) {
  if (mode === 'departments')
    expect(
      (await db.manager.findOneByOrFail(Department, { id: id(mode) })).version,
    ).toBe(version);
  if (mode === 'roles')
    expect(
      (await db.manager.findOneByOrFail(Role, { id: id(mode) })).version,
    ).toBe(version);
  if (mode === 'menus')
    expect(
      (await db.manager.findOneByOrFail(Menu, { id: id(mode) })).version,
    ).toBe(version);
  if (mode === 'records') {
    const record = await db.manager.findOneByOrFail(DemoRecord, {
      id: id(mode),
    });
    expect(record.version).toBe(version);
    expect(record.deletedAt).toBe(null);
  }
}
async function removed(mode: Mode) {
  if (mode === 'departments')
    expect(await db.manager.existsBy(Department, { id: id(mode) })).toBe(false);
  if (mode === 'roles')
    expect(await db.manager.existsBy(Role, { id: id(mode) })).toBe(false);
  if (mode === 'menus')
    expect(await db.manager.existsBy(Menu, { id: id(mode) })).toBe(false);
  if (mode === 'records') {
    const record = await db.manager.findOneByOrFail(DemoRecord, {
      id: id(mode),
    });
    expect(record.version).toBe(2);
    expect(record.deletedAt).not.toBe(null);
  }
}
async function profile(page: Page) {
  return page.evaluate(async () => {
    const url = '/src/api/core/user.ts';
    const { getUserInfoApi } = await import(url);
    try {
      await getUserInfoApi();
      return true;
    } catch {
      return false;
    }
  });
}
for (const mode of modes) {
  test(`${mode}: 取消、程序导航、缓存返回及浏览器后退不执行旧删除`, async ({
    page,
  }) => {
    await signIn(page);
    await visit(page, mode);
    let count = 0;
    page.on('request', (r) => {
      if (new URL(r.url()).pathname === endpoint(mode)) count++;
    });
    let box = await confirmDelete(page, mode);
    await expect(
      row(page).getByRole('button', { name: '删除', exact: true }),
    ).toBeDisabled();
    await box.getByRole('button', { name: '取消', exact: true }).click();
    await expect(box).not.toBeVisible();
    await expect(
      row(page).getByRole('button', { name: '删除', exact: true }),
    ).toBeEnabled();
    box = await confirmDelete(page, mode);
    await navigate(page, otherPath(mode));
    await expect(box).not.toBeVisible();
    await unchanged(mode);
    await navigate(page, path(mode));
    await expect(
      row(page).getByRole('button', { name: '删除', exact: true }),
    ).toBeEnabled();
    box = await confirmDelete(page, mode);
    await page.goBack();
    await expect(box).not.toBeVisible();
    expect(count).toBe(0);
    await unchanged(mode);
  });
  test(`${mode}: 会话结束取消确认并可直接登录`, async ({ page }) => {
    await signIn(page);
    await visit(page, mode);
    let count = 0;
    page.on('request', (r) => {
      if (new URL(r.url()).pathname === endpoint(mode)) count++;
    });
    const box = await confirmDelete(page, mode);
    await db.manager.update(
      Session,
      { userId: f.user.id },
      { revokedAt: new Date(), revokedReason: 'list-confirmation-test' },
    );
    expect(await profile(page)).toBe(false);
    await expect(page).toHaveURL(/#\/auth\/login/);
    await expect(box).not.toBeVisible();
    await page.getByPlaceholder('请输入账号').click();
    expect(count).toBe(0);
    await unchanged(mode);
  });
  test(`${mode}: 慢删除锁定入口，缓存返回保持锁并在结束后重读`, async ({
    page,
    context,
  }) => {
    await signIn(page);
    await visit(page, mode);
    let release!: () => void,
      count = 0;
    const held = new Promise<void>((resolve) => (release = resolve));
    await context.route(`**${endpoint(mode)}`, async (route) => {
      count++;
      await held;
      await route.continue();
    });
    try {
      const box = await confirmDelete(page, mode);
      await box.getByRole('button', { name: '确认删除', exact: true }).click();
      await expect.poll(() => count).toBe(1);
      await expect(
        row(page).getByRole('button', { name: '删除', exact: true }),
      ).toBeDisabled();
      await navigate(page, otherPath(mode));
      await navigate(page, path(mode));
      await expect(row(page)).toBeVisible();
      await expect(
        row(page).getByRole('button', { name: '删除', exact: true }),
      ).toBeDisabled();
      const response = page.waitForResponse(
        (r) => new URL(r.url()).pathname === endpoint(mode),
      );
      release();
      expect((await response).status()).toBe(200);
      await expect(row(page)).toHaveCount(0);
      expect(count).toBe(1);
      await removed(mode);
      const action =
        mode === 'records'
          ? 'demo:record:delete'
          : `system:${mode === 'departments' ? 'department' : mode === 'roles' ? 'role' : 'menu'}:delete`;
      expect(
        await db.manager.countBy(Audit, { action, resourceId: id(mode) }),
      ).toBe(1);
    } finally {
      release();
      await context.unroute(`**${endpoint(mode)}`);
    }
  });
  test(`${mode}: 失败可重试、旧version冲突不自动覆盖`, async ({
    page,
    context,
  }) => {
    await signIn(page);
    await visit(page, mode);
    await context.route(`**${endpoint(mode)}`, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 503,
          message: '合成删除失败',
          data: null,
        }),
      }),
    );
    let box = await confirmDelete(page, mode);
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect(page.getByText('合成删除失败', { exact: true })).toBeVisible();
    await expect(
      row(page).getByRole('button', { name: '删除', exact: true }),
    ).toBeEnabled();
    await unchanged(mode);
    await context.unroute(`**${endpoint(mode)}`);
    if (mode === 'departments')
      await db.manager.update(Department, { id: id(mode) }, { version: 2 });
    if (mode === 'roles')
      await db.manager.update(Role, { id: id(mode) }, { version: 2 });
    if (mode === 'menus')
      await db.manager.update(Menu, { id: id(mode) }, { version: 2 });
    if (mode === 'records')
      await db.manager.update(DemoRecord, { id: id(mode) }, { version: 2 });
    box = await confirmDelete(page, mode);
    const conflict = page.waitForResponse(
      (r) => new URL(r.url()).pathname === endpoint(mode),
    );
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    expect((await conflict).status()).toBe(409);
    await unchanged(mode, 2);
    await expect(row(page)).toBeVisible();
    if (mode === 'departments')
      await page.getByRole('button', { name: '刷新部门', exact: true }).click();
    else await page.getByRole('button', { name: '查询', exact: true }).click();
    // 刷新等待列表 GET 完成，才允许用户按最新版本再次确认。
    await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0);
    box = await confirmDelete(page, mode);
    const deleted = page.waitForResponse(
      (r) => new URL(r.url()).pathname === endpoint(mode),
    );
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    expect((await deleted).status()).toBe(200);
    await expect(row(page)).toHaveCount(0);
  });
}
for (const mode of ['departments', 'roles', 'menus'] as const) {
  test(`${mode}: 引用保护失败恢复入口`, async ({ page }) => {
    if (mode === 'departments') {
      await db.manager.insert(Department, {
        code: f.code + '-child',
        name: '合成下级',
        parentId: f.department.id,
        sort: 0,
        enabled: true,
        version: 1,
      });
      extraDepartments.push(
        (
          await db.manager.findOneByOrFail(Department, {
            code: f.code + '-child',
          })
        ).id,
      );
    }
    if (mode === 'roles')
      await db.manager.insert(UserRole, {
        userId: f.user.id,
        roleId: f.role.id,
      });
    if (mode === 'menus') {
      await db.manager.insert(Menu, {
        ...f.menu,
        id: undefined,
        code: f.code + '-child',
        name: f.menu.name + 'Child',
        path: f.menu.path + '-child',
        parentId: f.menu.id,
      });
      extraMenus.push(
        (await db.manager.findOneByOrFail(Menu, { code: f.code + '-child' }))
          .id,
      );
    }
    await signIn(page);
    await visit(page, mode);
    const box = await confirmDelete(page, mode),
      response = page.waitForResponse(
        (r) => new URL(r.url()).pathname === endpoint(mode),
      );
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    expect((await response).status()).toBe(409);
    await expect(
      row(page).getByRole('button', { name: '删除', exact: true }),
    ).toBeEnabled();
    await unchanged(mode);
  });
}
test('其他守卫取消导航后可以重新确认', async ({ page }) => {
  await signIn(page);
  await visit(page, 'departments');
  const box = await confirmDelete(page, 'departments');
  expect(
    await page.evaluate(async () => {
      const url = '/src/router/index.ts';
      const { router } = await import(url);
      let remove = () => {};
      remove = router.beforeEach((to: { path: string }) => {
        if (to.path === '/demo/records') {
          remove();
          return false;
        }
      });
      return Boolean(await router.push('/demo/records'));
    }),
  ).toBe(true);
  await expect(box).not.toBeVisible();
  await expect(
    row(page).getByRole('button', { name: '删除', exact: true }),
  ).toBeEnabled();
  const next = await confirmDelete(page, 'departments');
  await next.getByRole('button', { name: '取消', exact: true }).click();
  await unchanged('departments');
});
test('离页迟到失败不在新页面提示，返回后可重试', async ({ page, context }) => {
  await signIn(page);
  await visit(page, 'departments');
  let release!: () => void,
    started = false;
  const held = new Promise<void>((resolve) => (release = resolve));
  await context.route(`**${endpoint('departments')}`, async (route) => {
    started = true;
    await held;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 503,
        message: '旧页面迟到错误',
        data: null,
      }),
    });
  });
  try {
    let box = await confirmDelete(page, 'departments');
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect.poll(() => started).toBe(true);
    await navigate(page, otherPath('departments'));
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === endpoint('departments'),
    );
    release();
    await response;
    await page.evaluate(
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    );
    await expect(page.getByText('旧页面迟到错误', { exact: true })).toHaveCount(
      0,
    );
    await context.unroute(`**${endpoint('departments')}`);
    await navigate(page, path('departments'));
    await expect(
      row(page).getByRole('button', { name: '删除', exact: true }),
    ).toBeEnabled();
    await unchanged('departments');
  } finally {
    release();
    await context.unroute(`**${endpoint('departments')}`);
  }
});
test('失效页面的迟到401仍执行会话清理', async ({ page, context }) => {
  await signIn(page);
  await visit(page, 'departments');
  let release!: () => void,
    started = false;
  const held = new Promise<void>((resolve) => (release = resolve));
  await context.route(`**${endpoint('departments')}`, async (route) => {
    started = true;
    await held;
    await route.continue();
  });
  try {
    const box = await confirmDelete(page, 'departments');
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect.poll(() => started).toBe(true);
    await navigate(page, otherPath('departments'));
    await db.manager.update(
      Session,
      { userId: f.user.id },
      { revokedAt: new Date(), revokedReason: 'late-delete-401' },
    );
    release();
    await expect(page).toHaveURL(/#\/auth\/login/);
    await page.getByPlaceholder('请输入账号').click();
    await unchanged('departments');
  } finally {
    release();
    await context.unroute(`**${endpoint('departments')}`);
  }
});

test('换会话后旧请求完成不解除新删除的锁', async ({ page, context }) => {
  const code = f.code + '-second';
  await db.manager.insert(Department, {
    code,
    name: '合成第二部门',
    parentId: null,
    sort: 0,
    enabled: true,
    version: 1,
  });
  const second = (await db.manager.findOneByOrFail(Department, { code })).id;
  extraDepartments.push(second);
  await signIn(page);
  await visit(page, 'departments');
  let releaseOld!: () => void,
    releaseNew!: () => void,
    oldStarted = false,
    newStarted = false;
  const oldHeld = new Promise<void>((resolve) => (releaseOld = resolve)),
    newHeld = new Promise<void>((resolve) => (releaseNew = resolve));
  const oldPath = endpoint('departments'),
    newPath = `/api/v1/system/departments/${second}/delete`;
  await context.route(
    '**/api/v1/system/departments/*/delete',
    async (route) => {
      if (new URL(route.request().url()).pathname === oldPath) {
        oldStarted = true;
        await oldHeld;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 503,
            message: '旧会话迟到错误',
            data: null,
          }),
        });
      } else {
        newStarted = true;
        await newHeld;
        await route.continue();
      }
    },
  );
  try {
    let box = await confirmDelete(page, 'departments');
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect.poll(() => oldStarted).toBe(true);
    await db.manager.update(
      Session,
      { userId: f.user.id },
      { revokedAt: new Date(), revokedReason: 'new-session-old-job' },
    );
    expect(await profile(page)).toBe(false);
    await expect(page).toHaveURL(/#\/auth\/login/);
    await signIn(page, false);
    await visit(page, 'departments');
    const target = page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: code, exact: true }) });
    await target.getByRole('button', { name: '删除', exact: true }).click();
    box = page.getByRole('dialog', { name: title('departments'), exact: true });
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect.poll(() => newStarted).toBe(true);
    const oldResponse = page.waitForResponse(
      (r) => new URL(r.url()).pathname === oldPath,
    );
    releaseOld();
    await (await oldResponse).finished();
    await page.evaluate(
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    );
    await expect(
      target.getByRole('button', { name: '删除', exact: true }),
    ).toBeDisabled();
    await expect(page.getByText('旧会话迟到错误', { exact: true })).toHaveCount(
      0,
    );
    await expect(page).toHaveURL(/#\/system\/departments/);
    const newResponse = page.waitForResponse(
      (r) => new URL(r.url()).pathname === newPath,
    );
    releaseNew();
    expect((await newResponse).status()).toBe(200);
    await expect(target).toHaveCount(0);
    await unchanged('departments');
  } finally {
    releaseOld();
    releaseNew();
    await context.unroute('**/api/v1/system/departments/*/delete');
  }
});

test('删除凭证到期不自动重放，续期后手工确认仅写一次', async ({
  page,
  context,
}) => {
  await signIn(page);
  await visit(page, 'departments');
  let attempts = 0;
  await context.route(`**${endpoint('departments')}`, async (route) => {
    attempts++;
    if (attempts === 1)
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 401,
          businessCode: 'AUTH_ACCESS_EXPIRED',
          message: '合成到期请求',
          data: null,
        }),
      });
    else await route.continue();
  });
  try {
    let box = await confirmDelete(page, 'departments');
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect(
      page.getByText('登录凭证已续期，请重试原操作', { exact: true }),
    ).toBeVisible();
    await expect(
      row(page).getByRole('button', { name: '删除', exact: true }),
    ).toBeEnabled();
    expect(attempts).toBe(1);
    await unchanged('departments');
    box = await confirmDelete(page, 'departments');
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === endpoint('departments'),
    );
    await box.getByRole('button', { name: '确认删除', exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect(row(page)).toHaveCount(0);
    expect(attempts).toBe(2);
    await removed('departments');
    expect(
      await db.manager.countBy(Audit, {
        action: 'system:department:delete',
        resourceId: f.department.id,
      }),
    ).toBe(1);
  } finally {
    await context.unroute(`**${endpoint('departments')}`);
  }
});
