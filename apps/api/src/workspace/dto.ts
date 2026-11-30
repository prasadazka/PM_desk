import { LINK_KINDS, type LinkKind } from '@pm-desk/types';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateNoteDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsString()
  @MinLength(1, { message: 'Write something first.' })
  @MaxLength(8000)
  @Transform(trim)
  body!: string;

  /** Set to reply to an existing note. Replies cannot have replies. */
  @IsOptional()
  @IsString()
  parentId?: string;
}

export class UpdateNoteDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'A note cannot be emptied — remove it instead.' })
  @MaxLength(8000)
  @Transform(trim)
  body?: string;

  @IsOptional()
  @IsBoolean()
  pinned?: boolean;
}

export class CreateLinkDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsOptional()
  @IsIn(LINK_KINDS)
  kind?: LinkKind;

  @IsString()
  @MinLength(2, { message: 'Give the link a label.' })
  @MaxLength(80)
  @Transform(trim)
  label!: string;

  @IsString({ message: 'Enter the address.' })
  @MaxLength(2000)
  @Transform(trim)
  url!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  isSensitive?: boolean;
}

export class UpdateLinkDto {
  @IsOptional()
  @IsIn(LINK_KINDS)
  kind?: LinkKind;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Transform(trim)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(trim)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  isSensitive?: boolean;
}

export class UploadFileDto {
  @IsString({ message: 'Choose a project.' })
  projectId!: string;

  @IsOptional()
  @IsString()
  ticketId?: string;

  @IsOptional()
  @IsString()
  milestoneId?: string;

  @IsOptional()
  @IsString()
  noteId?: string;
}
