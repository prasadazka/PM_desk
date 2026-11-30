import { ROLES, type Role } from '@pm-desk/types';
import { Transform } from 'class-transformer';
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
} from 'class-validator';

/**
 * Deliberately permissive: Indian mobiles, landlines with STD codes, country
 * prefixes and extensions all have to pass. It rejects prose, not formats.
 */
const PHONE_PATTERN = /^\+?[0-9][0-9\s\-().]{5,31}$/;
const PHONE_MESSAGE =
  'Enter a phone number using digits, and optionally + ( ) - or spaces.';

export class CreateUserDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(180)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  email!: string;

  @IsString()
  @MinLength(2, { message: 'Enter the full name.' })
  @MaxLength(120)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsIn(ROLES, { message: `Role must be one of: ${ROLES.join(', ')}.` })
  role!: Role;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(PHONE_PATTERN, { message: PHONE_MESSAGE })
  phone?: string;

  /** Team ids to add the new user to straight away. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  teamIds?: string[];
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsIn(ROLES, { message: `Role must be one of: ${ROLES.join(', ')}.` })
  role?: Role;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(PHONE_PATTERN, { message: PHONE_MESSAGE })
  phone?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  teamIds?: string[];
}

export class SetActiveDto {
  @IsBoolean()
  isActive!: boolean;
}

export class ListUsersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsIn(ROLES)
  role?: Role;

  @IsOptional()
  @IsString()
  teamId?: string;

  @IsOptional()
  @IsIn(['active', 'inactive', 'all'])
  status?: 'active' | 'inactive' | 'all';
}
