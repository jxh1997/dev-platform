import {
  Role,
  RegisteredPermission,
  UserRole,
  RolePermission,
  Menu,
  RoleMenu,
  SecurityState,
} from './entities/system/authorization.entity';
import {
  User,
  UserPermission,
  BootstrapState,
} from './entities/system/user.entity';
import { Session } from './entities/system/session.entity';
import { Audit, Idempotency } from './entities/system/audit.entity';
import { DemoRecord } from './entities/demo/record.entity';
import { Department } from './entities/system/department.entity';
export const entities = [
  Department,
  Role,
  RegisteredPermission,
  UserRole,
  RolePermission,
  Menu,
  RoleMenu,
  SecurityState,
  User,
  UserPermission,
  BootstrapState,
  Session,
  Audit,
  Idempotency,
  DemoRecord,
];
