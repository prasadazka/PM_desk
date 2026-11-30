import {
  COST_CATEGORIES,
  INVOICE_STATUSES,
  type CostCategory,
  type InvoiceStatus,
} from '@pm-desk/types';
import { Transform } from 'class-transformer';
import {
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

/** Ten crore in paise — a sanity ceiling, not a business rule. */
const MAX_MINOR = 100_000_000_00;

export class CreateCostDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsOptional()
  @IsIn(COST_CATEGORIES)
  category?: CostCategory;

  @IsString()
  @MinLength(2, { message: 'Say what the cost was for.' })
  @MaxLength(200)
  @Transform(trim)
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  vendor?: string;

  /** Paise. The UI multiplies rupees by 100 before sending. */
  @IsInt({ message: 'Enter the amount as a whole number of paise.' })
  @Min(1, { message: 'A cost has to be more than zero.' })
  @Max(MAX_MINOR)
  amountMinor!: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsDateString({}, { message: 'Enter the date the cost was incurred.' })
  incurredOn!: string;
}

export class UpdateCostDto {
  @IsOptional()
  @IsIn(COST_CATEGORIES)
  category?: CostCategory;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @Transform(trim)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(trim)
  vendor?: string;

  @IsOptional()
  @IsInt({ message: 'Enter the amount as a whole number of paise.' })
  @Min(1, { message: 'A cost has to be more than zero.' })
  @Max(MAX_MINOR)
  amountMinor?: number;

  @IsOptional()
  @IsDateString()
  incurredOn?: string;
}

export class ListCostsQueryDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsIn(COST_CATEGORIES)
  category?: CostCategory;
}

export class CreateInvoiceDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsString()
  @MinLength(2, { message: 'Give the invoice a title.' })
  @MaxLength(200)
  @Transform(trim)
  title!: string;

  @IsInt({ message: 'Enter the amount as a whole number of paise.' })
  @Min(1, { message: 'An invoice has to be more than zero.' })
  @Max(MAX_MINOR)
  amountMinor!: number;

  @IsOptional()
  @IsInt({ message: 'Enter the tax as a whole number of paise.' })
  @Min(0, { message: 'Tax cannot be negative.' })
  @Max(MAX_MINOR)
  taxMinor?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsDateString()
  issuedOn?: string;

  @IsOptional()
  @IsDateString()
  dueOn?: string;

  @IsOptional()
  @IsString()
  milestoneId?: string | null;

  /** Set when the invoice bills maintenance overage on that contract. */
  @IsOptional()
  @IsString()
  contractId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateInvoiceDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @Transform(trim)
  title?: string;

  @IsOptional()
  @IsInt({ message: 'Enter the amount as a whole number of paise.' })
  @Min(1, { message: 'An invoice has to be more than zero.' })
  @Max(MAX_MINOR)
  amountMinor?: number;

  @IsOptional()
  @IsInt({ message: 'Enter the tax as a whole number of paise.' })
  @Min(0, { message: 'Tax cannot be negative.' })
  @Max(MAX_MINOR)
  taxMinor?: number;

  /** DRAFT → RAISED → PAID, or CANCELLED. Transitions are checked server-side. */
  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;

  @IsOptional()
  @IsDateString()
  issuedOn?: string | null;

  @IsOptional()
  @IsDateString()
  dueOn?: string | null;

  @IsOptional()
  @IsDateString()
  paidOn?: string | null;

  @IsOptional()
  @IsString()
  milestoneId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class ListInvoicesQueryDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;

  @IsOptional()
  @IsIn(['open', 'overdue', 'settled', 'all'])
  bucket?: 'open' | 'overdue' | 'settled' | 'all';
}
