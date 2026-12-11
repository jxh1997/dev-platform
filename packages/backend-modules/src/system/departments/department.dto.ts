import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { ExpectedVersion } from '../system.dto';
const defined = (_: unknown, v: unknown) => v !== undefined;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export class CreateDepartmentDto {
  @ApiProperty()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @Matches(/^[a-z][a-z0-9_-]{2,63}$/)
  code!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 100) name!: string;
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((_, v: unknown) => v !== null)
  @Matches(/^[1-9]\d{0,19}$/)
  parentId!: string | null;
  @ApiProperty() @IsInt() @Min(0) @Max(10000) sort!: number;
  @ApiProperty() @IsBoolean() enabled!: boolean;
}
export class UpdateDepartmentDto extends ExpectedVersion {
  @ApiPropertyOptional()
  @ValidateIf(defined)
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  name?: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  @ValidateIf((_, v: unknown) => v !== undefined && v !== null)
  @Matches(/^[1-9]\d{0,19}$/)
  parentId?: string | null;
  @ApiPropertyOptional()
  @ValidateIf(defined)
  @IsInt()
  @Min(0)
  @Max(10000)
  sort?: number;
  @ApiPropertyOptional() @ValidateIf(defined) @IsBoolean() enabled?: boolean;
}
export class DepartmentResponse {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) parentId!: string | null;
  @ApiProperty() sort!: number;
  @ApiProperty() enabled!: boolean;
  @ApiProperty() version!: number;
}
export class DepartmentTreeResponse extends DepartmentResponse {
  @ApiProperty({ type: () => [DepartmentTreeResponse] })
  children!: DepartmentTreeResponse[];
}
