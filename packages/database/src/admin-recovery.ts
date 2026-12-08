import { hash } from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { DataSource, IsNull, MigrationExecutor } from 'typeorm';
import { Audit } from './entities/system/audit.entity';
import {
  Role,
  SecurityState,
  UserRole,
} from './entities/system/authorization.entity';
import { Session } from './entities/system/session.entity';
import { BootstrapState, User } from './entities/system/user.entity';

export class AdminRecoveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminRecoveryError';
  }
}

export function recoveryInput(env: NodeJS.ProcessEnv) {
  const id = env.RECOVER_ADMIN_ID ?? '';
  const version = env.RECOVER_ADMIN_VERSION ?? '';
  const reason = env.RECOVER_ADMIN_REASON?.trim() ?? '';
  const password = env.RECOVER_ADMIN_PASSWORD ?? '';
  if (!/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 18446744073709551615n)
    throw new AdminRecoveryError('RECOVER_ADMIN_ID必须为有效的正整数账号ID');
  if (!/^[1-9]\d{0,9}$/.test(version) || Number(version) >= 2147483647)
    throw new AdminRecoveryError(
      'RECOVER_ADMIN_VERSION必须为可递增的当前正整数版本',
    );
  if (
    [...password].length < 6 ||
    [...password].length > 12 ||
    Buffer.byteLength(password, 'utf8') > 72
  )
    throw new AdminRecoveryError(
      'RECOVER_ADMIN_PASSWORD必须为6—12字符，不会自动截断或去除空格',
    );
  if (
    [...reason].length < 20 ||
    [...reason].length > 500 ||
    /\p{Cc}/u.test(reason)
  )
    throw new AdminRecoveryError(
      'RECOVER_ADMIN_REASON必须为20—500字符的单行恢复原因',
    );
  if (
    reason.includes(password) ||
    /(?:password|token|secret|密码|令牌)\s*[:=：]/iu.test(reason)
  )
    throw new AdminRecoveryError('恢复原因不得包含密码、令牌或其他凭据');
  return { id, version: Number(version), reason, password };
}

/** CLI内部用例，不导出为业务Provider，也不提供HTTP入口。 */
export async function recoverAdmin(db: DataSource, env: NodeJS.ProcessEnv) {
  const input = recoveryInput(env);
  // showMigrations() creates a missing history table; recovery preflight must be read-only.
  if ((await new MigrationExecutor(db).getPendingMigrations()).length)
    throw new AdminRecoveryError('存在待执行迁移，拒绝管理员恢复');
  const passwordHash = await hash(input.password, 12);
  return db.transaction(async (em) => {
    const security = await em.findOne(SecurityState, {
      where: { id: 1 },
      lock: { mode: 'pessimistic_write' },
    });
    const bootstrap = await em.findOneBy(BootstrapState, { id: 1 });
    if (!security || !bootstrap?.completed)
      throw new AdminRecoveryError('实例尚未完成初始化，拒绝管理员恢复');
    const user = await em.findOne(User, {
      where: { id: input.id },
      lock: { mode: 'pessimistic_write' },
    });
    const role = await em.findOneBy(Role, {
      code: 'super-admin',
      enabled: true,
      isSuperAdmin: true,
    });
    if (
      !user ||
      !role ||
      !(await em.existsBy(UserRole, { userId: user.id, roleId: role.id }))
    )
      throw new AdminRecoveryError(
        '目标必须为已关联启用的受保护超级管理员角色的现有账号',
      );
    if (user.version !== input.version)
      throw new AdminRecoveryError('目标版本已变化，请核对当前版本后重新执行');
    if (user.securityVersion >= 2147483647)
      throw new AdminRecoveryError('账号安全版本已达上限，拒绝恢复');
    const before = {
      enabled: user.enabled,
      mustChangePassword: user.mustChangePassword,
      version: user.version,
      securityVersion: user.securityVersion,
    };
    const after = {
      enabled: true,
      mustChangePassword: true,
      version: user.version + 1,
      securityVersion: user.securityVersion + 1,
    };
    const updated = await em.update(
      User,
      { id: user.id, version: input.version },
      { ...after, passwordHash },
    );
    if (updated.affected !== 1)
      throw new AdminRecoveryError('目标版本已变化，恢复未提交');
    await em.update(
      Session,
      { userId: user.id, revokedAt: IsNull() },
      {
        revokedAt: new Date(),
        revokedReason: 'admin-recovery',
      },
    );
    const epoch = await em.increment(SecurityState, { id: 1 }, 'authzEpoch', 1);
    if (epoch.affected !== 1)
      throw new AdminRecoveryError('授权状态更新失败，恢复未提交');
    await em.insert(Audit, {
      userId: '0',
      action: 'system:admin:recover',
      resourceId: user.id,
      requestId: randomUUID(),
      createdAt: new Date(),
      details: { reason: input.reason, before, after },
    });
    return { id: user.id, version: after.version };
  });
}
