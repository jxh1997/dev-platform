import type { MigrationInterface, QueryRunner } from 'typeorm';
import { Departments1796774400000 } from '../migrations/1796774400000-departments';

/** 保留已执行名称与历史源码，只修正未完成迁移的结构读取和恢复校验。 */
export class RecoverableDepartments1796774400000 implements MigrationInterface {
  readonly name = 'Departments1796774400000';
  transaction = false;

  async up(q: QueryRunner): Promise<void> {
    const getTable: QueryRunner['getTable'] = async (path) => {
      const table = await q.getTable(path);
      if (path !== 'sys_dept' || !table) return table;
      // TypeORM 会省略与库默认值相同的字符集，必须读取数据库实际定义。
      const columns: { name: string; charset: string | null }[] = await q.query(
        `SELECT COLUMN_NAME AS name, CHARACTER_SET_NAME AS charset
           FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sys_dept'
             AND COLUMN_NAME IN ('code','name')`,
      );
      for (const name of ['code', 'name']) {
        if (
          columns.find((column) => column.name === name)?.charset !== 'utf8mb4'
        )
          throw new Error(
            `sys_dept.${name} 字符集必须为 utf8mb4；拒绝覆盖，需前滚修复`,
          );
      }
      // 索引顺序由 SEQ_IN_INDEX 决定，不能依赖 ORM 无 ORDER BY 的返回顺序。
      const rows: { indexName: string; columnName: string }[] = await q.query(
        `SELECT INDEX_NAME AS indexName, COLUMN_NAME AS columnName
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sys_dept'
         ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
      );
      const orderedColumns = new Map<string, string[]>();
      for (const row of rows) {
        const names = orderedColumns.get(row.indexName) ?? [];
        names.push(row.columnName);
        orderedColumns.set(row.indexName, names);
      }
      const normalized = table.clone();
      for (const index of normalized.indices) {
        const names = orderedColumns.get(index.name!);
        if (!names)
          throw new Error('sys_dept 索引元数据不一致；拒绝覆盖，需前滚修复');
        index.columnNames = names;
      }
      return normalized;
    };
    // 不替换共享 QueryRunner 方法，也不改变历史迁移的事务、注册或冲突策略。
    const runner = new Proxy(q, {
      get: (target, key, receiver) =>
        key === 'getTable' ? getTable : Reflect.get(target, key, receiver),
    });
    await new Departments1796774400000().up(runner);
  }

  async down(): Promise<void> {
    await new Departments1796774400000().down();
  }
}
