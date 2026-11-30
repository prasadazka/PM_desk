import {
  INTAKE_CHANNELS,
  PRIORITIES,
  TICKET_CATEGORIES,
  TICKET_SOURCES,
  TICKET_STATUSES,
  type IntakeChannel,
  type Priority,
  type TicketCategory,
  type TicketSource,
  type TicketStatus,
} from '@pm-desk/types';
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

export class CreateTicketDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsString()
  @MinLength(3, { message: 'Give the ticket a short summary.' })
  @MaxLength(200)
  @Transform(trim)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  /**
   * The client's own words. Pasted straight out of WhatsApp, kept exactly as
   * sent — no trimming beyond the edges.
   */
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  originalMessage?: string;

  @IsOptional()
  @IsIn(TICKET_SOURCES)
  source?: TicketSource;

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: TicketCategory;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsIn(INTAKE_CHANNELS)
  intakeChannel?: IntakeChannel;

  /** Required when the source is CLIENT: who actually asked. */
  @IsOptional()
  @IsString()
  reportedByContactId?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string | null;

  @IsOptional()
  @IsString()
  milestoneId?: string | null;

  /**
   * When they raised it, which may be hours or days before it was typed in.
   * Defaults to now.
   */
  @IsOptional()
  @IsDateString({}, { message: 'Enter a valid date and time for when it was reported.' })
  reportedAt?: string;

  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @IsOptional()
  @IsInt({ message: 'Enter the time spent in whole minutes.' })
  @Min(0, { message: 'Time spent cannot be negative.' })
  @Max(100_000)
  minutesSpent?: number;
}

export class UpdateTicketDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  @Transform(trim)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: TicketCategory;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsIn(TICKET_STATUSES)
  status?: TicketStatus;

  @IsOptional()
  @IsString()
  assigneeId?: string | null;

  @IsOptional()
  @IsString()
  milestoneId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  resolutionNotes?: string;

  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @IsOptional()
  @IsInt({ message: 'Enter the time spent in whole minutes.' })
  @Min(0, { message: 'Time spent cannot be negative.' })
  @Max(100_000)
  minutesSpent?: number;
}

export class ListTicketsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsIn(TICKET_SOURCES)
  source?: TicketSource;

  @IsOptional()
  @IsIn(TICKET_STATUSES)
  status?: TicketStatus;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: TicketCategory;

  @IsOptional()
  @IsIn(['open', 'closed', 'all'])
  bucket?: 'open' | 'closed' | 'all';

  /** `true` narrows to tickets assigned to the caller. */
  @IsOptional()
  @IsIn(['true', 'false'])
  mine?: 'true' | 'false';

  @IsOptional()
  @IsIn(['true', 'false'])
  unassigned?: 'true' | 'false';
}
