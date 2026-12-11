import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
@Entity('sys_dept')
@Index('idx_dept_parent_sort', ['parentId', 'sort', 'id'])
export class Department {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id!: string;
  @Column({
    type: 'varchar',
    length: 64,
    unique: true,
    collation: 'utf8mb4_0900_as_cs',
  })
  code!: string;
  @Column({ type: 'varchar', length: 100 }) name!: string;
  @Column({ name: 'parent_id', type: 'bigint', unsigned: true, nullable: true })
  parentId!: string | null;
  @Column({ type: 'int', default: 0 }) sort!: number;
  @Column({ type: 'boolean', default: true }) enabled!: boolean;
  @Column({ type: 'int', default: 1 }) version!: number;
}
