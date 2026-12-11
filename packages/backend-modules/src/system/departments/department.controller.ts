import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AppRequest, CurrentRequest, Permission } from '../../common/http';
import { SuccessResponse } from '../../auth/auth.dto';
import { ExpectedVersion } from '../system.dto';
import {
  CreateDepartmentDto,
  DepartmentResponse,
  DepartmentTreeResponse,
  UpdateDepartmentDto,
} from './department.dto';
import { DepartmentService } from './department.service';
@ApiBearerAuth()
@ApiTags('departments')
@Controller('system/departments')
export class DepartmentController {
  constructor(private readonly service: DepartmentService) {}
  @Get()
  @Permission('system:department:list')
  @ApiOkResponse({ type: DepartmentTreeResponse, isArray: true })
  tree(@CurrentRequest() r: AppRequest) {
    return this.service.tree(r.principal);
  }
  @Get(':id')
  @Permission('system:department:read')
  @ApiOkResponse({ type: DepartmentResponse })
  detail(@CurrentRequest() r: AppRequest, @Param('id') id: string) {
    return this.service.detail(r.principal, id);
  }
  @Post()
  @Permission('system:department:create')
  @ApiCreatedResponse({ type: DepartmentResponse })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  create(@CurrentRequest() r: AppRequest, @Body() d: CreateDepartmentDto) {
    return this.service.create(
      r.principal,
      d,
      r.requestId,
      typeof r.headers['idempotency-key'] === 'string'
        ? r.headers['idempotency-key']
        : undefined,
    );
  }
  @Post(':id/update')
  @HttpCode(200)
  @Permission('system:department:update')
  @ApiOkResponse({ type: DepartmentResponse })
  update(
    @CurrentRequest() r: AppRequest,
    @Param('id') id: string,
    @Body() d: UpdateDepartmentDto,
  ) {
    return this.service.update(r.principal, id, d, r.requestId);
  }
  @Post(':id/delete')
  @HttpCode(200)
  @Permission('system:department:delete')
  @ApiOkResponse({ type: SuccessResponse })
  remove(
    @CurrentRequest() r: AppRequest,
    @Param('id') id: string,
    @Body() d: ExpectedVersion,
  ) {
    return this.service.remove(r.principal, id, d.version, r.requestId);
  }
}
