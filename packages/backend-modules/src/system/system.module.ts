import { DepartmentController } from './departments/department.controller';
import { DepartmentService } from './departments/department.service';
import { Module } from '@nestjs/common';
import { SystemController, SessionsController } from './system.controller';
import { SystemService } from './system.service';
@Module({
  controllers: [DepartmentController, SystemController, SessionsController],
  providers: [DepartmentService, SystemService],
})
export class SystemModule {}
