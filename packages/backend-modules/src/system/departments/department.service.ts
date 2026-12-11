import { Injectable } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { DataSource, EntityManager, IsNull, QueryFailedError } from 'typeorm';
import {
  Audit,
  Department,
  Idempotency,
  SecurityState,
  Session,
  User,
} from '../../../../database/src';
import { resolveAuthorization } from '../../auth/authorization';
import { fail, validId, type Principal } from '../../common/http';
import {
  CreateDepartmentDto,
  DepartmentResponse,
  DepartmentTreeResponse,
  UpdateDepartmentDto,
} from './department.dto';

@Injectable()
export class DepartmentService {
  constructor(private readonly db: DataSource) {}
  private authorize(p: Principal, action: string) {
    // DP-005 intentionally exposes no ordinary-role department scopes.
    if (
      !p.isSuperAdmin ||
      p.permissions[`system:department:${action}`] !== 'ALL'
    )
      fail(403, 'AUTHZ_DENIED', '只有超级管理员可以管理部门');
  }
  private view(d: Department): DepartmentResponse {
    return {
      id: d.id,
      code: d.code,
      name: d.name,
      parentId: d.parentId,
      sort: d.sort,
      enabled: d.enabled,
      version: d.version,
    };
  }
  async tree(p: Principal) {
    this.authorize(p, 'list');
    const rows = await this.db.manager.find(Department, {
      order: { sort: 'ASC', id: 'ASC' },
    });
    const nodes = new Map(
      rows.map((d) => [
        d.id,
        { ...this.view(d), children: [] as DepartmentTreeResponse[] },
      ]),
    );
    const roots: DepartmentTreeResponse[] = [];
    for (const d of rows) {
      const node = nodes.get(d.id)!;
      if (d.parentId === null) roots.push(node);
      else {
        const parent = nodes.get(d.parentId);
        if (!parent)
          fail(409, 'DEPARTMENT_TREE_INVALID', '部门层级异常，请联系管理员');
        parent.children.push(node);
      }
    }
    this.validateTree(rows);
    return roots;
  }
  async detail(p: Principal, id: string) {
    this.authorize(p, 'read');
    return this.view(await this.target(this.db.manager, id));
  }
  private async target(em: EntityManager, id: string) {
    const row = await em.findOneBy(Department, { id: validId(id) });
    if (!row) fail(404, 'RESOURCE_NOT_FOUND', '部门不存在或无权访问');
    return row;
  }
  /** Check every descendant after a move; a valid parent depth alone is insufficient. */
  private validateTree(rows: Department[]) {
    const nodes = new Map(rows.map((d) => [d.id, d]));
    for (const d of rows) {
      const seen = new Set<string>();
      let current: Department | undefined = d;
      while (current) {
        if (seen.has(current.id))
          fail(409, 'DEPARTMENT_CYCLE', '上级部门不能是自己或下级部门');
        seen.add(current.id);
        if (seen.size > 5)
          fail(409, 'DEPARTMENT_DEPTH_EXCEEDED', '部门层级最多为 5 层');
        if (current.parentId === null) break;
        current = nodes.get(current.parentId);
        if (!current) fail(404, 'RESOURCE_NOT_FOUND', '上级部门不存在');
      }
    }
  }
  private async write(
    p: Principal,
    action: string,
    id: string | null,
    rid: string,
    run: (
      em: EntityManager,
    ) => Promise<DepartmentResponse | { success: boolean }>,
    creation?: { key: string | undefined; input: CreateDepartmentDto },
  ) {
    const permission = `system:department:${action}`;
    try {
      return await this.db.transaction(async (em) => {
        await em.findOneOrFail(SecurityState, {
          where: { id: 1 },
          lock: { mode: 'pessimistic_write' },
        });
        const user = await em.findOneBy(User, { id: p.userId, enabled: true });
        const session = await em.findOneBy(Session, {
          id: p.sessionId,
          userId: p.userId,
          revokedAt: IsNull(),
        });
        if (
          !user ||
          !session ||
          user.securityVersion !== p.securityVersion ||
          session.expiresAt.getTime() <= Date.now()
        )
          fail(401, 'AUTH_SESSION_REVOKED', '会话已失效');
        if (user.mustChangePassword) fail(403, 'AUTHZ_DENIED', '请先修改密码');
        this.authorize(
          { ...p, ...(await resolveAuthorization(em, p.userId)) },
          action,
        );
        let digest = '';
        if (creation) {
          if (!creation.key || !/^[A-Za-z0-9_-]{16,100}$/.test(creation.key))
            fail(
              400,
              'VALIDATION_FAILED',
              '新增操作需要有效的 Idempotency-Key',
            );
          digest = createHmac('sha256', process.env.JWT_SECRET!)
            .update(
              JSON.stringify({
                code: creation.input.code,
                name: creation.input.name,
                parentId: creation.input.parentId,
                sort: creation.input.sort,
                enabled: creation.input.enabled,
              }),
            )
            .digest('hex');
          const previous = await em.findOneBy(Idempotency, {
            userId: p.userId,
            endpoint: permission,
            requestKey: creation.key,
          });
          if (previous) {
            if (previous.digest !== digest)
              fail(409, 'IDEMPOTENCY_CONFLICT', '幂等键已用于其他请求');
            return previous.response;
          }
        }
        const before = id ? this.view(await this.target(em, id)) : null;
        const result = await run(em);
        const actualId = 'id' in result ? result.id : id!;
        const after =
          action === 'delete'
            ? null
            : this.view(await this.target(em, actualId));
        if (creation)
          await em.insert(Idempotency, {
            userId: p.userId,
            endpoint: permission,
            requestKey: creation.key!,
            digest,
            response: JSON.parse(JSON.stringify(result)),
            createdAt: new Date(),
          });
        await em.increment(SecurityState, { id: 1 }, 'authzEpoch', 1);
        const audit = new Audit();
        Object.assign(audit, {
          userId: p.userId,
          action: permission,
          resourceId: actualId,
          requestId: rid,
          details: {
            actor: { username: user.username, realName: user.realName },
            before,
            after,
          },
          createdAt: new Date(),
        });
        await em.save(audit);
        return result;
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        error.driverError.code === 'ER_DUP_ENTRY'
      )
        fail(409, 'RESOURCE_CONFLICT', '部门编码已存在');
      throw error;
    }
  }
  create(p: Principal, d: CreateDepartmentDto, rid: string, key?: string) {
    if (d.parentId !== null) validId(d.parentId);
    return this.write(
      p,
      'create',
      null,
      rid,
      async (em) => {
        if (d.parentId !== null) await this.target(em, d.parentId);
        await em.insert(Department, {
          code: d.code,
          name: d.name,
          parentId: d.parentId,
          sort: d.sort,
          enabled: d.enabled,
          version: 1,
        });
        const row = await em.findOneByOrFail(Department, { code: d.code });
        this.validateTree(await em.find(Department));
        return this.view(row);
      },
      { key, input: d },
    );
  }
  update(p: Principal, id: string, d: UpdateDepartmentDto, rid: string) {
    validId(id);
    if (d.parentId !== undefined && d.parentId !== null) validId(d.parentId);
    if (
      ['name', 'parentId', 'sort', 'enabled'].every(
        (k) => d[k as keyof UpdateDepartmentDto] === undefined,
      )
    )
      fail(400, 'VALIDATION_FAILED', '请提供至少一个修改字段');
    return this.write(p, 'update', id, rid, async (em) => {
      const row = await this.target(em, id);
      if (row.version !== d.version)
        fail(409, 'VERSION_CONFLICT', '记录已更新，请重新加载后比较');
      const next = {
        ...row,
        name: d.name ?? row.name,
        parentId: d.parentId === undefined ? row.parentId : d.parentId,
        sort: d.sort ?? row.sort,
        enabled: d.enabled ?? row.enabled,
        version: row.version + 1,
      };
      const rows = await em.find(Department);
      this.validateTree(rows.map((r) => (r.id === id ? next : r)));
      const result = await em.update(
        Department,
        { id, version: d.version },
        {
          name: next.name,
          parentId: next.parentId,
          sort: next.sort,
          enabled: next.enabled,
          version: next.version,
        },
      );
      if (result.affected !== 1)
        fail(409, 'VERSION_CONFLICT', '记录已更新，请重新加载后比较');
      return this.view(next);
    });
  }
  remove(p: Principal, id: string, version: number, rid: string) {
    validId(id);
    return this.write(p, 'delete', id, rid, async (em) => {
      const row = await this.target(em, id);
      if (row.version !== version)
        fail(409, 'VERSION_CONFLICT', '记录已更新，请重新加载后比较');
      if (await em.existsBy(Department, { parentId: id }))
        fail(409, 'DEPARTMENT_HAS_CHILDREN', '请先移走或删除下级部门');
      const result = await em.delete(Department, { id, version });
      if (result.affected !== 1)
        fail(409, 'VERSION_CONFLICT', '记录已更新，请重新加载后比较');
      return { success: true };
    });
  }
}
