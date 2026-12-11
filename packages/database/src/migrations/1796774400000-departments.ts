import type { MigrationInterface, QueryRunner } from 'typeorm';
/** DDL first; transactional registration may be retried after interruption. No customer rows are overwritten. */
export class Departments1796774400000 implements MigrationInterface {
  transaction = false;
  async up(q: QueryRunner): Promise<void> {
    if (!(await q.hasTable('sys_dept')))
      await q.query(`CREATE TABLE sys_dept (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(64) COLLATE utf8mb4_0900_as_cs NOT NULL UNIQUE,
        name VARCHAR(100) NOT NULL, parent_id BIGINT UNSIGNED NULL,
        sort INT NOT NULL DEFAULT 0, enabled TINYINT NOT NULL DEFAULT 1,
        version INT NOT NULL DEFAULT 1,
        INDEX idx_dept_parent_sort(parent_id,sort,id),
        CONSTRAINT fk_dept_parent FOREIGN KEY(parent_id) REFERENCES sys_dept(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    const table = await q.getTable('sys_dept');
    const codeColumns: { collationName: string }[] = await q.query(
      "SELECT COLLATION_NAME AS collationName FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sys_dept' AND COLUMN_NAME='code'",
    );
    const expected = [
      ['id', 'bigint', false],
      ['code', 'varchar', false],
      ['name', 'varchar', false],
      ['parent_id', 'bigint', true],
      ['sort', 'int', false],
      ['enabled', 'tinyint', false],
      ['version', 'int', false],
    ] as const;
    if (
      !table ||
      table.columns.length !== expected.length ||
      expected.some(([name, type, nullable]) => {
        const column = table.findColumnByName(name);
        return (
          !column || column.type !== type || column.isNullable !== nullable
        );
      }) ||
      !table.findColumnByName('id')?.isGenerated ||
      !table.findColumnByName('id')?.unsigned ||
      !table.findColumnByName('parent_id')?.unsigned ||
      table.findColumnByName('code')?.length !== '64' ||
      table.findColumnByName('name')?.length !== '100' ||
      codeColumns[0]?.collationName !== 'utf8mb4_0900_as_cs' ||
      !table.indices.some(
        (i) => i.isUnique && i.columnNames.join(',') === 'code',
      ) ||
      !table.indices.some(
        (i) => i.columnNames.join(',') === 'parent_id,sort,id',
      ) ||
      !table.foreignKeys.some(
        (f) =>
          f.columnNames.join(',') === 'parent_id' &&
          f.referencedTableName === 'sys_dept' &&
          f.referencedColumnNames.join(',') === 'id' &&
          ['RESTRICT', 'NO ACTION'].includes(f.onDelete ?? ''),
      )
    ) {
      throw new Error('sys_dept 结构与迁移定义不一致；拒绝覆盖，需前滚修复');
    }
    // MySQL DDL commits implicitly; keep registration atomic in its own transaction.
    await q.startTransaction();
    try {
      for (const action of ['list', 'read', 'create', 'update', 'delete'])
        await q.query(
          `INSERT INTO sys_permission(code,title) SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM sys_permission WHERE code=?)`,
          [
            `system:department:${action}`,
            `部门 · ${action}`,
            `system:department:${action}`,
          ],
        );
      const conflicts = await q.query(
        `SELECT id FROM sys_menu WHERE (code='departments' OR name='SystemDepartments' OR path='/system/departments') AND NOT (code='departments' AND name='SystemDepartments' AND path='/system/departments' AND component='/system/departments/index' AND permission='system:department:list' AND type='page')`,
      );
      if (conflicts.length)
        throw new Error(
          '部门菜单标识冲突；请先通过前滚修复解决，不覆盖客户配置',
        );
      await q.query(
        `INSERT INTO sys_menu(code,name,path,title,component,permission,type,sort,icon) SELECT 'departments','SystemDepartments','/system/departments','部门管理','/system/departments/index','system:department:list','page',50,'lucide:network' WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE code='departments')`,
      );
      await q.query(
        `INSERT INTO sys_role_permission(role_id,code,scope) SELECT r.id,p.code,'ALL' FROM sys_role r JOIN sys_permission p ON p.code IN ('system:department:list','system:department:read','system:department:create','system:department:update','system:department:delete') WHERE r.is_super_admin=1 AND NOT EXISTS (SELECT 1 FROM sys_role_permission rp WHERE rp.role_id=r.id AND rp.code=p.code)`,
      );
      await q.query(
        `INSERT INTO sys_role_menu(role_id,menu_id) SELECT r.id,m.id FROM sys_role r JOIN sys_menu m ON m.code='departments' WHERE r.is_super_admin=1 AND NOT EXISTS (SELECT 1 FROM sys_role_menu rm WHERE rm.role_id=r.id AND rm.menu_id=m.id)`,
      );
      await q.query(
        'UPDATE sys_security_state SET authz_epoch=authz_epoch+1 WHERE id=1',
      );
      await q.commitTransaction();
    } catch (error) {
      await q.rollbackTransaction();
      throw error;
    }
  }
  async down(): Promise<void> {
    throw new Error('部门数据不自动删除；使用前滚迁移。');
  }
}
