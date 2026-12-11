import { test, expect, type Page } from '@playwright/test';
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
  Department,
  Session,
} =
  require('../../dist/packages/database/src') as typeof import('../../packages/database/src');
if (
  process.env.APP_ENV !== 'test' ||
  process.env.INSTANCE_ID !== 'dev-platform-test' ||
  process.env.DB_DATABASE !== 'dev_platform_test' ||
  process.env.DB_USERNAME !== 'devplatform_test' ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '')
)
  throw new Error('弹窗E2E仅允许本机专用测试实例');
const db = createDataSource();
const password = randomUUID().slice(0, 12);
let passwordHash = '';
let userIds: string[] = [],
  roleIds: string[] = [],
  menuIds: string[] = [];
let fixture: Awaited<ReturnType<typeof createFixture>>;
type Mode =
  | 'department'
  | 'role'
  | 'menu'
  | 'user'
  | 'userRoles'
  | 'userReset'
  | 'grants';
test.setTimeout(60000);
test.use({ trace: 'off', screenshot: 'off', actionTimeout: 10000 });
test.beforeAll(async () => {
  await db.initialize();
  passwordHash = await hash(password, 12);
});
async function createFixture() {
  const run = randomUUID().slice(0, 8);
  async function user(label: string) {
    const username = `lifecycle_${label}_${run}`;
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
    const code = `lifecycle-${label}-${run}`;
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
    const code = `lifecycle-menu-${label}-${run}`;
    await db.getRepository(Menu).insert({
      code,
      name: `Options${label}${run}`,
      path: `/lifecycle-${label}-${run}`,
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
  const deptCode = `lifecycle-dept-${run}`;
  await db.manager.insert(Department, {
    code: deptCode,
    name: `合成部门-${run}`,
    parentId: null,
    sort: 0,
    enabled: true,
    version: 1,
  });
  const department = await db.manager.findOneByOrFail(Department, {
    code: deptCode,
  });
  return {
    department,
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
  const addedUser = await db.manager.findOneBy(User, {
    username: fixture.a.username + '_new',
  });
  if (addedUser) userIds.push(addedUser.id);
  const addedRole = await db.manager.findOneBy(Role, {
    code: fixture.roleA.code + '-new',
  });
  if (addedRole) roleIds.push(addedRole.id);
  await db.manager.delete(Department, {
    code: fixture.department.code + '-new',
  });
  await db.manager.delete(Department, { id: fixture.department.id });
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

const modes: Mode[] = [
  'department',
  'role',
  'menu',
  'user',
  'userRoles',
  'userReset',
  'grants',
];
function saveName(mode: Mode) {
  return mode === 'department'
    ? '保存部门'
    : mode === 'role'
      ? '保存角色'
      : mode === 'menu'
        ? '保存菜单'
        : mode === 'grants'
          ? '保存授权'
          : '保存用户';
}
async function openEditor(page: Page, mode: Mode) {
  const section =
    mode === 'department'
      ? 'departments'
      : mode === 'role' || mode === 'grants'
        ? 'roles'
        : mode === 'menu'
          ? 'menus'
          : 'users';
  await page.evaluate(async (path) => {
    const url = '/src/router/index.ts';
    const { router } = await import(url);
    await router.push(path);
  }, `/system/${section}`);
  if (['department', 'role', 'user'].includes(mode)) {
    await page
      .getByRole('button', {
        name:
          mode === 'department'
            ? '新增部门'
            : mode === 'role'
              ? '新增角色'
              : '新增用户',
        exact: true,
      })
      .click();
    const dialog = page.getByRole('dialog');
    if (mode === 'department') {
      await dialog
        .getByLabel('部门编码')
        .fill(fixture.department.code + '-new');
      await dialog.getByLabel('部门名称').fill('提交时的部门');
    }
    if (mode === 'role') {
      await dialog.getByLabel('角色编码').fill(fixture.roleA.code + '-new');
      await dialog.getByLabel('角色名称').fill('提交时的角色');
    }
    if (mode === 'user') {
      await dialog
        .getByLabel('账号', { exact: true })
        .fill(fixture.a.username + '_new');
      await dialog.getByLabel('姓名', { exact: true }).fill('提交时的用户');
      await dialog.getByLabel('临时密码', { exact: true }).fill('Test123!');
    }
  } else {
    const code =
      mode === 'grants'
        ? fixture.roleA.code
        : mode === 'menu'
          ? fixture.menuA.code
          : fixture.a.username;
    const row = page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: code, exact: true }) });
    await row
      .getByRole('button', {
        name:
          mode === 'grants'
            ? '授权'
            : mode === 'menu'
              ? '编辑'
              : mode === 'userRoles'
                ? '分配角色'
                : '重置密码',
        exact: true,
      })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('button', { name: saveName(mode), exact: true }),
    ).toBeEnabled();
    if (mode === 'menu')
      await dialog.getByLabel('标题', { exact: true }).fill('提交时的菜单');
    if (mode === 'userReset')
      await dialog.getByLabel('临时密码', { exact: true }).fill('Next123!');
    if (mode === 'grants') {
      const checkbox = dialog.getByRole('checkbox', {
        name: '授予 demo:record:read',
        exact: true,
      });
      await dialog
        .locator('label.el-checkbox')
        .filter({
          has: page.getByRole('checkbox', {
            name: '授予 demo:record:read',
            exact: true,
          }),
        })
        .click();
      await expect(checkbox).toBeChecked();
    }
    if (mode === 'userRoles') {
      const input = dialog.getByRole('combobox', {
        name: '分配角色',
        exact: true,
      });
      await input.focus();
      await input.press('ArrowDown');
      await input.fill(fixture.roleB.name);
      await expect(
        page.getByRole('option', { name: fixture.roleB.name, exact: true }),
      ).toBeVisible();
      await input.press('ArrowDown');
      await input.press('Enter');
      await expect(
        dialog
          .locator('.el-select__tags-text')
          .filter({ hasText: fixture.roleB.name }),
      ).toBeVisible();
      await dialog.locator('.el-dialog__header').click();
    }
  }
  return page.getByRole('dialog').filter({
    has: page.getByRole('button', { name: saveName(mode), exact: true }),
  });
}
async function assertUnlocked(
  dialog: ReturnType<Page['getByRole']>,
  mode: Mode,
) {
  if (mode === 'department')
    await expect(dialog.getByLabel('部门名称')).toBeEditable();
  else if (mode === 'role')
    await expect(dialog.getByLabel('角色名称')).toBeEditable();
  else if (mode === 'menu')
    await expect(dialog.getByLabel('标题', { exact: true })).toBeEditable();
  else if (mode === 'user')
    await expect(dialog.getByLabel('姓名', { exact: true })).toBeEditable();
  else if (mode === 'userReset')
    await expect(dialog.getByLabel('临时密码', { exact: true })).toBeEditable();
  else if (mode === 'grants')
    await expect(
      dialog.getByRole('checkbox', {
        name: '授予 demo:record:read',
        exact: true,
      }),
    ).toBeEnabled();
  else
    await expect(
      dialog.getByRole('combobox', { name: '分配角色', exact: true }),
    ).toBeEnabled();
}
for (const mode of modes) {
  test(`${mode}: 慢请求锁定所有编辑字段、失败恢复并保留请求内容`, async ({
    page,
    context,
  }) => {
    await login(page);
    const dialog = await openEditor(page, mode);
    let release!: () => void, seen!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve)),
      started = new Promise<void>((resolve) => (seen = resolve));
    let first: { body: string | null; key: string | undefined } | undefined;
    await context.route('**/api/v1/system/**', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      first = {
        body: route.request().postData(),
        key: route.request().headers()['idempotency-key'],
      };
      seen();
      await held;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 503,
          message: '合成保存失败',
          data: null,
        }),
      });
    });
    try {
      await dialog
        .getByRole('button', { name: saveName(mode), exact: true })
        .click();
      await expect.poll(() => first !== undefined).toBe(true);
      await started;
      const inputs = dialog.locator(
        'input:not([type="hidden"]),textarea,[role="switch"],[role="checkbox"]',
      );
      expect(await inputs.count()).toBeGreaterThan(0);
      for (const control of await inputs.all())
        await expect(control).toBeDisabled();
      await expect(
        dialog.getByRole('button', { name: '取消', exact: true }),
      ).toBeDisabled();
      release();
      await expect(
        page.getByText('合成保存失败', { exact: true }),
      ).toBeVisible();
      await assertUnlocked(dialog, mode);
      await context.unroute('**/api/v1/system/**');
      const saved = page.waitForRequest(
        (r) =>
          r.method() === 'POST' &&
          new URL(r.url()).pathname.startsWith('/api/v1/system/'),
      );
      await dialog
        .getByRole('button', { name: saveName(mode), exact: true })
        .click();
      const request = await saved;
      expect(request.postData()).toBe(first!.body);
      expect(request.headers()['idempotency-key']).toBe(first!.key);
      await expect(dialog).not.toBeVisible();
      if (mode === 'department')
        expect(
          (
            await db.manager.findOneByOrFail(Department, {
              code: fixture.department.code + '-new',
            })
          ).name,
        ).toBe('提交时的部门');
      if (mode === 'role')
        expect(
          (
            await db.manager.findOneByOrFail(Role, {
              code: fixture.roleA.code + '-new',
            })
          ).name,
        ).toBe('提交时的角色');
      if (mode === 'menu')
        expect(
          (await db.manager.findOneByOrFail(Menu, { id: fixture.menuA.id }))
            .title,
        ).toBe('提交时的菜单');
      if (mode === 'user')
        expect(
          (
            await db.manager.findOneByOrFail(User, {
              username: fixture.a.username + '_new',
            })
          ).realName,
        ).toBe('提交时的用户');
      if (mode === 'grants')
        expect(
          await db.manager.existsBy(RolePermission, {
            roleId: fixture.roleA.id,
            code: 'demo:record:read',
          }),
        ).toBe(true);
      if (mode === 'userRoles')
        expect(
          await db.manager.existsBy(UserRole, {
            userId: fixture.a.id,
            roleId: fixture.roleB.id,
          }),
        ).toBe(true);
      if (mode === 'userReset')
        expect(
          (await db.manager.findOneByOrFail(User, { id: fixture.a.id }))
            .mustChangePassword,
        ).toBe(true);
    } finally {
      release();
      await context.unroute('**/api/v1/system/**');
    }
  });
  test(`${mode}: 正常取消确认保留草稿，会话撤销清理本地关闭确认`, async ({
    page,
  }) => {
    await login(page);
    const dialog = await openEditor(page, mode);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    let confirm = page.getByRole('dialog', { name: '放弃修改？', exact: true });
    await expect(confirm).toBeVisible();
    await confirm
      .getByRole('button', { name: '继续编辑', exact: true })
      .click();
    await expect(confirm).not.toBeVisible();
    await expect(dialog).toBeVisible();
    await assertUnlocked(dialog, mode);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await expect(confirm).toBeVisible();
    await db.manager.update(
      Session,
      { userId: fixture.root.id },
      { revokedAt: new Date(), revokedReason: 'editor-lifecycle-fixture' },
    );
    expect(
      await page.evaluate(async () => {
        const url = '/src/api/core/user.ts';
        const { getUserInfoApi } = await import(url);
        try {
          await getUserInfoApi();
          return true;
        } catch {
          return false;
        }
      }),
    ).toBe(false);
    await expect(page).toHaveURL(/#\/auth\/login/);
    await expect(confirm).not.toBeVisible();
    await page.getByPlaceholder('请输入账号').click();
  });
}
test('校验失败恢复字段与焦点，不会关闭草稿', async ({ page }) => {
  await login(page);
  await page.getByRole('menuitem', { name: '部门管理', exact: true }).click();
  await page.getByRole('button', { name: '新增部门', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增部门', exact: true });
  await dialog.getByRole('button', { name: '保存部门', exact: true }).click();
  await expect(dialog.getByLabel('部门编码')).toBeEnabled();
  await expect(dialog.getByLabel('部门编码')).toBeFocused();
  await expect(dialog).toBeVisible();
});

test('组件卸载结束所属确认的等待，保留其他组件确认框', async ({ page }) => {
  await login(page);
  const moduleURL = '/tests/fixtures/editor-guard-probe.ts';
  await page.evaluate(async (url) => {
    const probe = await import(url);
    await probe.mountProbe();
    probe.openConfirmations();
  }, moduleURL);
  await expect(
    page.getByText('卸载前的独立草稿', { exact: true }),
  ).toBeVisible();
  const other = page.getByRole('dialog', {
    name: '保留的独立确认',
    exact: true,
  });
  await expect(other).toBeVisible();
  try {
    await page.evaluate(async (url) => {
      const probe = await import(url);
      probe.unmountProbe();
    }, moduleURL);
    await expect(
      page.getByText('卸载前的独立草稿', { exact: true }),
    ).not.toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          async (url) => (await import(url)).confirmationResult(),
          moduleURL,
        ),
      )
      .toBe(false);
    await expect(other).toBeVisible();
    await other.getByRole('button', { name: '取消', exact: true }).click();
  } finally {
    await page.evaluate(
      async (url) => (await import(url)).unmountProbe(),
      moduleURL,
    );
  }
});
