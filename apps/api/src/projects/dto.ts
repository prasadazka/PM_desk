import {
  MILESTONE_STATUSES,
  TASK_STATUSES,
  PRIORITIES,
  PROJECT_MEMBER_ROLES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  BILLING_MODELS,
  type BillingModel,
  type MilestoneStatus,
  type Priority,
  type ProjectMemberRole,
  type ProjectStatus,
  type ProjectType,
  type TaskStatus,
} from '@pm-desk/types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ProjectMemberDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsIn(PROJECT_MEMBER_ROLES)
  role?: ProjectMemberRole;
}

export class CreateProjectDto {
  /**
   * Left out to have one generated. Quoted in invoices and tickets, so the
   * shape is fixed rather than free text.
   */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9][A-Z0-9-]{2,19}$/, {
    message: 'A project code is 3–20 characters: capitals, digits and hyphens.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  code?: string;

  @IsString()
  @MinLength(3, { message: 'Give the project a name.' })
  @MaxLength(160)
  @Transform(trim)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsString({ message: 'Choose a client.' })
  clientId!: string;

  @IsString({ message: 'Choose a manager.' })
  managerId!: string;

  @IsOptional()
  @IsString()
  teamId?: string;

  @IsOptional()
  @IsIn(PROJECT_TYPES)
  type?: ProjectType;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatus;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsDateString({}, { message: 'Enter a start date.' })
  startDate!: string;

  @IsDateString({}, { message: 'Enter a planned end date.' })
  plannedEndDate!: string;

  @IsOptional()
  @IsDateString()
  revisedEndDate?: string | null;

  @IsOptional()
  @IsDateString()
  actualEndDate?: string | null;

  @IsOptional()
  @IsInt({ message: 'Progress is a whole number between 0 and 100.' })
  @Min(0, { message: 'Progress cannot be below 0%.' })
  @Max(100, { message: 'Progress cannot be above 100%.' })
  progressOverride?: number | null;

  /** Paise. The UI sends whole rupees multiplied by 100 — never a float. */
  @IsOptional()
  @IsInt({ message: 'Enter the budget as a whole amount.' })
  @Min(0, { message: 'The budget cannot be negative.' })
  budgetAllocatedMinor?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsIn(BILLING_MODELS)
  billingModel?: BillingModel;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tagIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProjectMemberDto)
  members?: ProjectMemberDto[];
}

export class UpdateProjectDto {
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9][A-Z0-9-]{2,19}$/, {
    message: 'A project code is 3–20 characters: capitals, digits and hyphens.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  @Transform(trim)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  managerId?: string;

  @IsOptional()
  @IsString()
  teamId?: string | null;

  @IsOptional()
  @IsIn(PROJECT_TYPES)
  type?: ProjectType;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatus;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: Priority;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  plannedEndDate?: string;

  @IsOptional()
  @IsDateString()
  revisedEndDate?: string | null;

  @IsOptional()
  @IsDateString()
  actualEndDate?: string | null;

  @IsOptional()
  @IsInt({ message: 'Progress is a whole number between 0 and 100.' })
  @Min(0, { message: 'Progress cannot be below 0%.' })
  @Max(100, { message: 'Progress cannot be above 100%.' })
  progressOverride?: number | null;

  @IsOptional()
  @IsInt({ message: 'Enter the budget as a whole amount.' })
  @Min(0, { message: 'The budget cannot be negative.' })
  budgetAllocatedMinor?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsIn(BILLING_MODELS)
  billingModel?: BillingModel;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tagIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProjectMemberDto)
  members?: ProjectMemberDto[];
}

export class ListProjectsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatus;

  @IsOptional()
  @IsIn(['open', 'closed', 'archived', 'all'])
  bucket?: 'open' | 'closed' | 'archived' | 'all';

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  managerId?: string;

  @IsOptional()
  @IsIn(PROJECT_TYPES)
  type?: ProjectType;

  /** Comma-separated tag ids; a project must carry all of them. */
  @IsOptional()
  @IsString()
  tagIds?: string;

  /** `true` narrows to projects the caller manages or is a member of. */
  @IsOptional()
  @IsIn(['true', 'false'])
  mine?: 'true' | 'false';
}

export class CreateMilestoneDto {
  @IsString()
  @MinLength(2, { message: 'Give the milestone a title.' })
  @MaxLength(160)
  @Transform(trim)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  deliverable?: string;

  @IsDateString({}, { message: 'Enter a due date.' })
  dueDate!: string;

  @IsOptional()
  @IsIn(MILESTONE_STATUSES)
  status?: MilestoneStatus;

  @IsOptional()
  @IsString()
  ownerId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateMilestoneDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  @Transform(trim)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  deliverable?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsIn(MILESTONE_STATUSES)
  status?: MilestoneStatus;

  @IsOptional()
  @IsString()
  ownerId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

/**
 * A task carries less than a milestone on purpose: no deliverable text, and a
 * due date that may be left off, because much of this work is simply "before
 * the milestone" and has no date of its own.
 */
export class CreateTaskDto {
  @IsString()
  @MinLength(2, { message: 'Give the task a title.' })
  @MaxLength(160)
  @Transform(trim)
  title!: string;

  @IsOptional()
  @IsDateString({}, { message: 'That due date is not a date.' })
  dueDate?: string | null;

  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @IsOptional()
  @IsString()
  ownerId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Give the task a title.' })
  @MaxLength(160)
  @Transform(trim)
  title?: string;

  @IsOptional()
  @IsDateString({}, { message: 'That due date is not a date.' })
  dueDate?: string | null;

  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @IsOptional()
  @IsString()
  ownerId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}
