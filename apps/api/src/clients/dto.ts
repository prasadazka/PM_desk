import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const PHONE_PATTERN = /^\+?[0-9][0-9\s\-().]{5,31}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ClientContactDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MinLength(2, { message: 'Give the contact a name.' })
  @MaxLength(120)
  @Transform(trim)
  name!: string;

  @IsOptional()
  @IsEmail({}, { message: 'Enter a valid email address for the contact.' })
  @MaxLength(180)
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : undefined,
  )
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(PHONE_PATTERN, {
    message: 'Enter a phone number using digits, and optionally + ( ) - or spaces.',
  })
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  designation?: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class CreateClientDto {
  @IsString()
  @MinLength(2, { message: 'Give the client a name.' })
  @MaxLength(140)
  @Transform(trim)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(trim)
  industry?: string;

  /**
   * Deliberately loose: "vedantaretail.com" has to pass as readily as a full
   * URL, so this checks the shape of a hostname rather than demanding a scheme.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(trim)
  @Matches(/^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i, {
    message: 'Enter a website like vedantaretail.com or https://vedantaretail.com.',
  })
  website?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ClientContactDto)
  contacts?: ClientContactDto[];
}

export class UpdateClientDto extends CreateClientDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListClientsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(140)
  search?: string;

  @IsOptional()
  @IsIn(['active', 'inactive', 'all'])
  status?: 'active' | 'inactive' | 'all';
}
