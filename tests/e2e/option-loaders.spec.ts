import {
  test,
  expect,
  type Page,
  type BrowserContext,
  type Route,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { hash } from 'bcryptjs';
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
} =
  require('../../dist/packages/database/src') as typeof import('../../packages/database/src');
if (
  process.env.APP_ENV !== 'test' ||
  process.env.INSTANCE_ID !== 'dev-platform-test' ||
  process.env.DB_DATABASE !== 'dev_platform_test' ||
  process.env.DB_USERNAME !== 'devplatform_test' ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '')
)
  throw new Error('选项E2E仅允许本机专用测试实例');
const db = createDataSource();
const password = randomUUID().slice(0, 12);
let passwordHash = '';
let userIds: string[] = [],
  roleIds: string[] = [],
  menuIds: string[] = [];
let fixture: Awaited<ReturnType<typeof createFixture>>;
type Mode = 'grants' | 'menu' | 'userRoles';
test.setTimeout(60000);
test.use({ trace: 'off', screenshot: 'off', actionTimeout: 10000 });
test.beforeAll(async () => {
  await db.initialize();
  passwordHash = await hash(password, 12);
});
async function createFixture() {
  const run = randomUUID().slice(0, 8);
  async function user(label: string) {
    const username = `options_${label}_${run}`;
    await db.getRepository(User).insert({
      username,
      realName: `合成选项${label}`,
      passwordHash,
      enabled: true,
      mustChangePassword: false,
      securityVersion: 1,
      version: 1,
    });
    const row = await db.getRepository(User).findOneByOrFail({ username });
    userIds.push(row.id);
    return row;
  }
  async function role(label: string) {
    const code = `options-${label}-${run}`;
    await db.getRepository(Role).insert({
      code,
      name: `合成选项角色${label}-${run}`,
      enabled: true,
      isSuperAdmin: false,
      version: 1,
    });
    const row = await db.getRepository(Role).findOneByOrFail({ code });
    roleIds.push(row.id);
    return row;
  }
  async function menu(label: string) {
    const code = `options-menu-${label}-${run}`;
    await db.getRepository(Menu).insert({
      code,
      name: `Options${label}${run}`,
      path: `/options-${label}-${run}`,
      title: `合成选项目录${label}-${run}`,
      icon: 'lucide:folder',
      type: 'directory',
      component: '',
      permission: '',
      parentId: null,
      sort: 0,
      visible: true,
      enabled: true,
      version: 1,
    });
    const row = await db.getRepository(Menu).findOneByOrFail({ code });
    menuIds.push(row.id);
    return row;
  }
  const root = await user('root'),
    a = await user('a'),
    b = await user('b');
  const superRole = await db
    .getRepository(Role)
    .findOneByOrFail({ code: 'super-admin' });
  await db
    .getRepository(UserRole)
    .insert({ userId: root.id, roleId: superRole.id });
  const roleA = await role('a'),
    roleB = await role('b');
  const records = await db
    .getRepository(Menu)
    .findOneByOrFail({ code: 'records' });
  await db.getRepository(UserRole).insert([
    { userId: a.id, roleId: roleA.id },
    { userId: b.id, roleId: roleB.id },
  ]);
  await db.getRepository(RolePermission).insert([
    { roleId: roleA.id, code: 'demo:record:list', scope: 'SELF' },
    { roleId: roleB.id, code: 'demo:record:read', scope: 'SELF' },
  ]);
  await db.getRepository(RoleMenu).insert([
    { roleId: roleA.id, menuId: records.id },
    { roleId: roleB.id, menuId: records.id },
  ]);
  return {
    root,
    a,
    b,
    roleA,
    roleB,
    menuA: await menu('a'),
    menuB: await menu('b'),
    records,
  };
}
test.beforeEach(async () => {
  userIds = [];
  roleIds = [];
  menuIds = [];
  fixture = await createFixture();
});
test.afterEach(async () => {
  for (const id of userIds) {
    for (const table of [
      'sys_idempotency',
      'sys_audit',
      'sys_session',
      'sys_user_role',
      'sys_user_permission',
    ])
      await db.query(`DELETE FROM ${table} WHERE user_id=?`, [id]);
    await db.getRepository(User).delete({ id });
  }
  for (const id of roleIds) {
    await db.getRepository(RoleMenu).delete({ roleId: id });
    await db.getRepository(RolePermission).delete({ roleId: id });
    await db.getRepository(Role).delete({ id });
  }
  for (const id of [...menuIds].reverse())
    await db.getRepository(Menu).delete({ id });
});
test.afterAll(async () => {
  if (db.isInitialized) await db.destroy();
});
async function login(page: Page) {
  await page.goto('/#/auth/login');
  await page.getByPlaceholder('请输入账号').fill(fixture.root.username);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(password);
  await completeLoginSlider(page);
  await page.getByRole('button', { name: 'login', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '设备台账', exact: true }),
  ).toBeVisible();
}
const saveName = (mode: Mode) =>
  mode === 'grants' ? '保存授权' : mode === 'menu' ? '保存菜单' : '保存用户';
const errorText = (mode: Mode) =>
  mode === 'grants'
    ? '授权选项加载失败，请关闭后重试。'
    : mode === 'menu'
      ? '菜单选项加载失败，请关闭后重试。'
      : '角色选项加载失败，请关闭后重试。';
async function visit(page: Page, mode: Mode) {
  const path =
    mode === 'grants'
      ? '/system/roles'
      : mode === 'menu'
        ? '/system/menus'
        : '/system/users';
  await page.evaluate(async (path) => {
    const url = '/src/router/index.ts';
    const { router } = await import(url);
    await router.push(path);
  }, path);
  const text =
    mode === 'grants'
      ? fixture.roleA.code
      : mode === 'menu'
        ? fixture.menuA.code
        : fixture.a.username;
  await expect(
    page.getByRole('cell', { name: text, exact: true }),
  ).toBeVisible();
}
async function open(page: Page, mode: Mode, target: 'a' | 'b') {
  const text =
    mode === 'grants'
      ? target === 'a'
        ? fixture.roleA.code
        : fixture.roleB.code
      : mode === 'menu'
        ? target === 'a'
          ? fixture.menuA.code
          : fixture.menuB.code
        : fixture[target].username;
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: text, exact: true }) });
  await row
    .getByRole('button', {
      name: mode === 'grants' ? '授权' : mode === 'menu' ? '编辑' : '分配角色',
      exact: true,
    })
    .click();
}
async function close(page: Page) {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '取消', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
}
function optionRequest(mode: Mode, route: Route) {
  const url = new URL(route.request().url());
  return mode === 'grants'
    ? url.pathname === '/api/v1/system/permissions'
    : url.pathname ===
        `/api/v1/system/${mode === 'menu' ? 'menus' : 'roles'}` &&
        url.searchParams.get('pageSize') === '100';
}
async function delayedOptions(
  context: BrowserContext,
  mode: Mode,
  outcome: 'success' | 'failure',
  holdNew = false,
) {
  let releaseOld: (() => void) | undefined,
    releaseNew: (() => void) | undefined;
  let finishOld!: () => void, finishNew!: () => void;
  const oldFinished = new Promise<void>((resolve) => {
    finishOld = resolve;
  });
  const newFinished = new Promise<void>((resolve) => {
    finishNew = resolve;
  });
  let count = 0;
  await context.route('**/api/v1/system/**', async (route) => {
    if (!optionRequest(mode, route)) return route.continue();
    const current = ++count;
    if (current > 2 || (current === 2 && !holdNew)) return route.continue();
    const response = await route.fetch();
    if (current === 1) {
      await new Promise<void>((resolve) => {
        releaseOld = resolve;
      });
      if (outcome === 'failure')
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 503,
            businessCode: 'DEPENDENCY_UNAVAILABLE',
            message: '旧选项失败夹具',
            data: null,
            requestId: 'old-option-fixture',
          }),
        });
      else {
        const body = await response.json();
        if (mode === 'grants')
          body.data = body.data.map((p: { code: string; title: string }) =>
            p.code === 'demo:record:list' ? { ...p, title: '过期权限标题' } : p,
          );
        else
          body.data.list = body.data.list.map(
            (row: { id: string; title?: string; name?: string }) =>
              row.id === (mode === 'menu' ? fixture.menuA.id : fixture.roleA.id)
                ? {
                    ...row,
                    ...(mode === 'menu'
                      ? { title: '过期目录标题' }
                      : { name: '过期角色标题' }),
                  }
                : row,
          );
        await route.fulfill({ response, json: body });
      }
      await (await route.request().response())?.finished();
      finishOld();
    } else {
      await new Promise<void>((resolve) => {
        releaseNew = resolve;
      });
      await route.fulfill({ response });
      await (await route.request().response())?.finished();
      finishNew();
    }
  });
  return {
    oldReady: () => Boolean(releaseOld),
    newReady: () => Boolean(releaseNew),
    releaseOld: () => releaseOld?.(),
    releaseNew: () => releaseNew?.(),
    oldFinished,
    newFinished,
  };
}
async function settle(page: Page) {
  await page.evaluate(
    () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  );
}
async function unchangedA() {
  expect(
    (await db.getRepository(User).findOneByOrFail({ id: fixture.a.id }))
      .version,
  ).toBe(fixture.a.version);
  expect(
    (await db.getRepository(Role).findOneByOrFail({ id: fixture.roleA.id }))
      .version,
  ).toBe(fixture.roleA.version);
  expect(
    (await db.getRepository(Menu).findOneByOrFail({ id: fixture.menuA.id }))
      .version,
  ).toBe(fixture.menuA.version);
  expect(
    (
      await db
        .getRepository(RolePermission)
        .findBy({ roleId: fixture.roleA.id })
    ).map((p) => [p.code, p.scope]),
  ).toEqual([['demo:record:list', 'SELF']]);
  expect(
    (await db.getRepository(UserRole).findBy({ userId: fixture.a.id })).map(
      (r) => r.roleId,
    ),
  ).toEqual([fixture.roleA.id]);
  expect(
    (await db.getRepository(Menu).findOneByOrFail({ id: fixture.menuA.id }))
      .title,
  ).toBe(fixture.menuA.title);
}
async function verifyOptionsAndSave(page: Page, mode: Mode) {
  const dialog = page.getByRole('dialog');
  if (mode === 'grants') {
    await expect(
      dialog.getByRole('checkbox', {
        name: '授予 demo:record:read',
        exact: true,
      }),
    ).toBeChecked();
    await expect(
      dialog.getByText('过期权限标题', { exact: true }),
    ).toBeHidden();
    await dialog
      .getByLabel('demo:record:read 数据范围', { exact: true })
      .focus();
    await dialog
      .getByLabel('demo:record:read 数据范围', { exact: true })
      .press('ArrowDown');
    await page.getByRole('option', { name: '全部', exact: true }).click();
  } else if (mode === 'menu') {
    await expect(dialog.getByLabel('标题', { exact: true })).toHaveValue(
      fixture.menuB.title,
    );
    await dialog.getByLabel('父目录', { exact: true }).focus();
    await dialog.getByLabel('父目录', { exact: true }).press('ArrowDown');
    await expect(
      page.getByRole('option', { name: '过期目录标题', exact: true }),
    ).toBeHidden();
    await page
      .getByRole('option', { name: fixture.menuA.title, exact: true })
      .click();
    await dialog.getByLabel('标题', { exact: true }).fill('当前目录修改');
  } else {
    await expect(
      dialog
        .locator('.el-select__tags-text')
        .filter({ hasText: fixture.roleB.name }),
    ).toBeVisible();
    await dialog.getByLabel('分配角色', { exact: true }).focus();
    await dialog.getByLabel('分配角色', { exact: true }).press('ArrowDown');
    await expect(
      page.getByRole('option', { name: '过期角色标题', exact: true }),
    ).toBeHidden();
    // 可搜索多选框使用真实键盘过滤／选择，避免动画中选项节点重建的点击竞态。
    await dialog
      .getByLabel('分配角色', { exact: true })
      .fill(fixture.roleA.name);
    await expect(
      page.getByRole('option', { name: fixture.roleA.name, exact: true }),
    ).toBeVisible();
    await dialog.getByLabel('分配角色', { exact: true }).press('ArrowDown');
    await dialog.getByLabel('分配角色', { exact: true }).press('Enter');
    await expect(
      dialog
        .locator('.el-select__tags-text')
        .filter({ hasText: fixture.roleA.name }),
    ).toBeVisible();
    await dialog.locator('.el-dialog__header').click();
  }
  await dialog
    .getByRole('button', { name: saveName(mode), exact: true })
    .click();
  await expect(dialog).toBeHidden();
  if (mode === 'grants') {
    expect(
      (
        await db
          .getRepository(RolePermission)
          .findBy({ roleId: fixture.roleB.id })
      ).map((p) => [p.code, p.scope]),
    ).toEqual([['demo:record:read', 'ALL']]);
    expect(
      (
        await db.getRepository(RoleMenu).findBy({ roleId: fixture.roleB.id })
      ).map((m) => m.menuId),
    ).toEqual([fixture.records.id]);
  } else if (mode === 'menu') {
    const menu = await db
      .getRepository(Menu)
      .findOneByOrFail({ id: fixture.menuB.id });
    expect(menu.title).toBe('当前目录修改');
    expect(menu.parentId).toBe(fixture.menuA.id);
  } else
    expect(
      (await db.getRepository(UserRole).findBy({ userId: fixture.b.id }))
        .map((r) => r.roleId)
        .sort(),
    ).toEqual([fixture.roleA.id, fixture.roleB.id].sort());
  await unchangedA();
}
for (const mode of ['grants', 'menu', 'userRoles'] as const) {
  for (const outcome of ['success', 'failure'] as const) {
    test(`${mode}旧${outcome}不污染重开窗口且只保存当前目标`, async ({
      page,
      context,
    }) => {
      await login(page);
      await visit(page, mode);
      const pending = await delayedOptions(context, mode, outcome);
      await open(page, mode, 'a');
      await expect.poll(pending.oldReady).toBe(true);
      try {
        await close(page);
        await open(page, mode, 'b');
        await expect(
          page.getByRole('button', { name: saveName(mode), exact: true }),
        ).toBeEnabled();
      } finally {
        pending.releaseOld();
      }
      await pending.oldFinished;
      await settle(page);
      await expect(
        page.getByText(errorText(mode), { exact: true }),
      ).toBeHidden();
      await expect(
        page.getByRole('button', { name: saveName(mode), exact: true }),
      ).toBeEnabled();
      await verifyOptionsAndSave(page, mode);
    });
  }
  test(`${mode}旧finally不解除新请求的加载状态`, async ({ page, context }) => {
    await login(page);
    await visit(page, mode);
    const pending = await delayedOptions(context, mode, 'success', true);
    await open(page, mode, 'a');
    await expect.poll(pending.oldReady).toBe(true);
    try {
      await close(page);
      await open(page, mode, 'b');
      await expect.poll(pending.newReady).toBe(true);
      pending.releaseOld();
      await pending.oldFinished;
      await settle(page);
      await expect(
        page.getByRole('button', { name: saveName(mode), exact: true }),
      ).toBeDisabled();
    } finally {
      pending.releaseOld();
      pending.releaseNew();
    }
    await pending.newFinished;
    await expect(
      page.getByRole('button', { name: saveName(mode), exact: true }),
    ).toBeEnabled();
    await verifyOptionsAndSave(page, mode);
  });
  test(`${mode}当前加载失败后重开可恢复`, async ({ page, context }) => {
    await login(page);
    await visit(page, mode);
    const pending = await delayedOptions(context, mode, 'failure');
    await open(page, mode, 'a');
    await expect.poll(pending.oldReady).toBe(true);
    pending.releaseOld();
    await pending.oldFinished;
    await expect(
      page.getByText(errorText(mode), { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: saveName(mode), exact: true }),
    ).toBeDisabled();
    await close(page);
    await open(page, mode, 'b');
    await expect(
      page.getByRole('button', { name: saveName(mode), exact: true }),
    ).toBeEnabled();
    await verifyOptionsAndSave(page, mode);
  });
}
for (const outcome of ['success', 'failure'] as const) {
  test(`用户分配角色旧${outcome}不影响普通编辑模式`, async ({
    page,
    context,
  }) => {
    await login(page);
    await visit(page, 'userRoles');
    const pending = await delayedOptions(context, 'userRoles', outcome);
    await open(page, 'userRoles', 'a');
    await expect.poll(pending.oldReady).toBe(true);
    try {
      await close(page);
      const row = page.getByRole('row').filter({
        has: page.getByRole('cell', {
          name: fixture.b.username,
          exact: true,
        }),
      });
      await row.getByRole('button', { name: '编辑', exact: true }).click();
      await expect(
        page.getByRole('button', { name: '保存用户', exact: true }),
      ).toBeEnabled();
    } finally {
      pending.releaseOld();
    }
    await pending.oldFinished;
    await settle(page);
    await expect(
      page.getByText(errorText('userRoles'), { exact: true }),
    ).toBeHidden();
    await page.getByLabel('姓名', { exact: true }).fill('当前普通编辑');
    await page.getByRole('button', { name: '保存用户', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(
      (await db.getRepository(User).findOneByOrFail({ id: fixture.b.id }))
        .realName,
    ).toBe('当前普通编辑');
    expect(
      (await db.getRepository(UserRole).findBy({ userId: fixture.b.id })).map(
        (r) => r.roleId,
      ),
    ).toEqual([fixture.roleB.id]);
    await unchangedA();
  });
}
test('菜单选项卸载后迟到失败不影响重建表单', async ({ page, context }) => {
  await login(page);
  await visit(page, 'menu');
  const pending = await delayedOptions(context, 'menu', 'failure');
  await open(page, 'menu', 'a');
  await expect.poll(pending.oldReady).toBe(true);
  try {
    await page.evaluate(async () => {
      const url = '/src/router/index.ts';
      const { router } = await import(url);
      await router.push('/account/sessions');
    });
    await expect(page).toHaveURL(/#\/account\/sessions/);
  } finally {
    pending.releaseOld();
  }
  await pending.oldFinished;
  await settle(page);
  await visit(page, 'menu');
  await open(page, 'menu', 'b');
  await expect(page.getByText(errorText('menu'), { exact: true })).toBeHidden();
  await expect(
    page.getByRole('button', { name: '保存菜单', exact: true }),
  ).toBeEnabled();
  await verifyOptionsAndSave(page, 'menu');
});
