import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { createRequire } from 'node:module';
import { completeLoginSlider } from './login-helper';
const require = createRequire(import.meta.url);
const { createDataSource, Department, User, Role, UserRole } =
  require('../../dist/packages/database/src') as typeof import('../../packages/database/src');
if (
  process.env.APP_ENV !== 'test' ||
  process.env.INSTANCE_ID !== 'dev-platform-test' ||
  process.env.DB_DATABASE !== 'dev_platform_test' ||
  process.env.DB_USERNAME !== 'devplatform_test' ||
  !['localhost', '127.0.0.1'].includes(process.env.DB_HOST ?? '')
)
  throw new Error('仅允许独立本机测试库');
const db = createDataSource(),
  run = randomUUID().slice(0, 8),
  username = `dept_ui_${run}`,
  password = randomUUID().slice(0, 12);
let userId = '';
test.use({ trace: 'off', screenshot: 'off', actionTimeout: 10000 });
test.setTimeout(90000);
test.beforeAll(async () => {
  await db.initialize();
  await db.getRepository(User).insert({
    username,
    realName: '部门验收管理员',
    passwordHash: await hash(password, 12),
    enabled: true,
    mustChangePassword: false,
    securityVersion: 1,
    version: 1,
  });
  userId = (await db.manager.findOneByOrFail(User, { username })).id;
  const role = await db.manager.findOneByOrFail(Role, { code: 'super-admin' });
  await db.manager.insert(UserRole, { userId, roleId: role.id });
});
test.afterAll(async () => {
  if (!db.isInitialized) return;
  const rows: { id: string }[] = await db.query(
    'SELECT id FROM sys_dept WHERE code LIKE ?',
    [`ui-dept-${run}-%`],
  );
  for (const row of rows)
    await db.manager.update(Department, { id: row.id }, { parentId: null });
  for (const row of rows) await db.manager.delete(Department, { id: row.id });
  for (const table of [
    'sys_user_role',
    'sys_session',
    'sys_user_permission',
    'sys_idempotency',
    'sys_audit',
  ])
    await db.query(`DELETE FROM ${table} WHERE user_id=?`, [userId]);
  await db.manager.delete(User, { id: userId });
  await db.destroy();
});
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('请输入账号').fill(username);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(password);
  await completeLoginSlider(page);
  await page.getByRole('button', { name: 'login', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '设备台账', exact: true }),
  ).toBeVisible();
  await page.getByRole('menuitem', { name: '部门管理', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '部门管理', exact: true }),
  ).toBeVisible();
});
test('部门树真实增改删、下级删除保护和版本冲突保留草稿', async ({ page }) => {
  const rootCode = `ui-dept-${run}-root`,
    childCode = `ui-dept-${run}-child`;
  const dialog = page.getByRole('dialog', { name: /^(新增|编辑)部门$/ });
  await page.getByRole('button', { name: '新增部门', exact: true }).click();
  await dialog.getByLabel('部门编码').fill(rootCode);
  await dialog.getByLabel('部门名称').fill('测试根部门');
  await dialog.getByRole('button', { name: '保存部门' }).click();
  await expect(dialog).not.toBeVisible();
  const root = page.getByRole('row').filter({ hasText: rootCode });
  await expect(root).toBeVisible();
  await root.getByRole('button', { name: '新增下级' }).click();
  await dialog.getByLabel('部门编码').fill(childCode);
  await dialog.getByLabel('部门名称').fill('测试子部门');
  await dialog.getByRole('button', { name: '保存部门' }).click();
  await expect(dialog).not.toBeVisible();
  const child = page.getByRole('row').filter({ hasText: childCode });
  await expect(child).toBeVisible();
  const rootRow = await db.manager.findOneByOrFail(Department, {
    code: rootCode,
  });
  {
    const childRow = await db.manager.findOneByOrFail(Department, {
      code: childCode,
    });
    expect(childRow.parentId).toBe(rootRow.id);
  }
  await root.getByRole('button', { name: '编辑', exact: true }).click();
  await dialog.getByLabel('部门名称').fill('待比较的部门草稿');
  await db.manager.update(
    Department,
    { id: rootRow.id },
    { name: '外部已修改', version: 2 },
  );
  const conflict = page.waitForResponse((r) =>
    r.url().endsWith(`/system/departments/${rootRow.id}/update`),
  );
  await dialog.getByRole('button', { name: '保存部门' }).click();
  expect((await conflict).status()).toBe(409);
  await expect(dialog.getByLabel('部门名称')).toHaveValue('待比较的部门草稿');
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await page.getByRole('button', { name: '放弃修改', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: '刷新部门' }).click();
  await expect(root).toContainText('外部已修改');
  await root.getByRole('button', { name: '编辑', exact: true }).click();
  await dialog.getByLabel('部门名称').fill('已保存根部门');
  await dialog.getByRole('button', { name: '保存部门' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(root).toContainText('已保存根部门');
  await root.getByRole('button', { name: '删除', exact: true }).click();
  const rejected = page.waitForResponse((r) =>
    r.url().endsWith(`/system/departments/${rootRow.id}/delete`),
  );
  await page.getByRole('button', { name: '确认删除', exact: true }).click();
  expect((await rejected).status()).toBe(409);
  await expect(root).toBeVisible();
  await expect(page.locator('.el-message')).toHaveCount(0, { timeout: 10000 });
  await page.screenshot({
    path: 'tmp/verification/dp005-departments.png',
    fullPage: true,
    animations: 'disabled',
  });
  for (const row of [child, root]) {
    await row.getByRole('button', { name: '删除', exact: true }).click();
    await page.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect(row).toHaveCount(0);
  }
});
test('部门加载失败可重试；保存失败保留输入并复用幂等键', async ({ page }) => {
  const path = '**/api/v1/system/departments',
    code = `ui-dept-${run}-retry`;
  await page.route(path, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 503,
            message: '测试依赖不可用',
            data: null,
          }),
        })
      : route.continue(),
  );
  await page.getByRole('button', { name: '刷新部门' }).click();
  await expect(page.getByText('部门加载失败，请重试')).toBeVisible();
  await expect(
    page.getByRole('button', { name: '新增部门', exact: true }),
  ).toBeDisabled();
  await page.unroute(path);
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByText('部门加载失败，请重试')).toHaveCount(0);
  await page.getByRole('button', { name: '新增部门', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /^(新增|编辑)部门$/ });
  await dialog.getByLabel('部门编码').fill(code);
  await dialog.getByLabel('部门名称').fill('失败保留输入');
  let firstKey: string | undefined;
  await page.route(path, (route) => {
    if (route.request().method() === 'POST') {
      firstKey = route.request().headers()['idempotency-key'];
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 503,
          message: '测试保存失败',
          data: null,
        }),
      });
    }
    return route.continue();
  });
  await dialog.getByRole('button', { name: '保存部门' }).click();
  await expect(page.getByText('测试保存失败', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('部门名称')).toHaveValue('失败保留输入');
  await page.unroute(path);
  const saved = page.waitForRequest(
    (r) => r.url().endsWith('/system/departments') && r.method() === 'POST',
  );
  await dialog.getByRole('button', { name: '保存部门' }).click();
  expect((await saved).headers()['idempotency-key']).toBe(firstKey);
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: code })).toBeVisible();
  expect(await db.manager.countBy(Department, { code })).toBe(1);
});
