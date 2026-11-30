import { CHECK_KINDS, type CheckKind } from '@pm-desk/types';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateContractDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsString()
  @MinLength(2, { message: 'Give the contract a label.' })
  @MaxLength(80)
  @Transform(trim)
  label!: string;

  @IsDateString({}, { message: 'Enter the date the contract starts.' })
  periodStart!: string;

  @IsDateString({}, { message: 'Enter the date the contract ends.' })
  periodEnd!: string;

  /** Minutes, to match how tickets record time. The UI sends hours × 60. */
  @IsOptional()
  @IsInt({ message: 'Enter the bundled time in whole minutes.' })
  @Min(0, { message: 'Bundled time cannot be negative.' })
  @Max(1_000_000)
  bundledMinutes?: number;

  @IsOptional()
  @IsInt({ message: 'Enter the overage rate as a whole amount.' })
  @Min(0, { message: 'The overage rate cannot be negative.' })
  overageRateMinor?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsInt()
  @Min(0, { message: 'Renewal notice cannot be negative.' })
  @Max(365)
  renewalNoticeDays?: number;

  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateContractDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Transform(trim)
  label?: string;

  @IsOptional()
  @IsDateString()
  periodStart?: string;

  @IsOptional()
  @IsDateString()
  periodEnd?: string;

  @IsOptional()
  @IsInt({ message: 'Enter the bundled time in whole minutes.' })
  @Min(0, { message: 'Bundled time cannot be negative.' })
  @Max(1_000_000)
  bundledMinutes?: number;

  @IsOptional()
  @IsInt({ message: 'Enter the overage rate as a whole amount.' })
  @Min(0, { message: 'The overage rate cannot be negative.' })
  overageRateMinor?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  renewalNoticeDays?: number;

  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class ListContractsQueryDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsIn(['live', 'expired', 'all'])
  bucket?: 'live' | 'expired' | 'all';
}

export class CreateCheckDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsOptional()
  @IsIn(CHECK_KINDS)
  kind?: CheckKind;

  @IsString()
  @MinLength(2, { message: 'Say what needs checking.' })
  @MaxLength(120)
  @Transform(trim)
  label!: string;

  @IsDateString({}, { message: 'Enter when it is next due.' })
  dueAt!: string;

  /** Null or absent for a one-off, such as a certificate expiry. */
  @IsOptional()
  @IsInt({ message: 'Enter how often it repeats, in whole days.' })
  @Min(1, { message: 'A repeating check has to repeat at least daily.' })
  @Max(3650)
  intervalDays?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateCheckDto {
  @IsOptional()
  @IsIn(CHECK_KINDS)
  kind?: CheckKind;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Transform(trim)
  label?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsInt({ message: 'Enter how often it repeats, in whole days.' })
  @Min(1)
  @Max(3650)
  intervalDays?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CompleteCheckDto {
  /** Overrides the rolled-forward date when the next one is not on the usual cycle. */
  @IsOptional()
  @IsDateString()
  nextDueAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
