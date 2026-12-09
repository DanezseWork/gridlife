import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  ValidateIf,
} from 'class-validator';

export const TASK_STATUSES = ['todo', 'doing', 'done', 'dropped'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_KINDS = ['task', 'decision', 'waiting'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const TASK_AREAS = [
  'church',
  'career',
  'money',
  'relationship',
  'personal',
] as const;
export type TaskArea = (typeof TASK_AREAS)[number];

export class CreateTaskDto {
  @ApiProperty({ example: 'Buy groceries' })
  @IsString()
  title: string;

  @ApiPropertyOptional({ example: 'Milk, eggs, bread' })
  @IsOptional()
  @IsString()
  details?: string;

  @ApiProperty({
    description: 'Task due date (YYYY-MM-DD)',
    example: '2026-06-18',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;

  @ApiPropertyOptional({
    enum: TASK_KINDS,
    default: 'task',
  })
  @IsOptional()
  @IsString()
  @IsIn(TASK_KINDS)
  kind?: TaskKind;

  @ApiPropertyOptional({
    enum: TASK_AREAS,
    nullable: true,
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @IsIn(TASK_AREAS)
  area?: TaskArea | null;
}

export class UpdateTaskDto {
  @ApiPropertyOptional({ example: 'Buy groceries and fruit' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({ example: 'Updated details' })
  @IsOptional()
  @IsString()
  details?: string;

  @ApiPropertyOptional({
    enum: TASK_STATUSES,
  })
  @IsOptional()
  @IsString()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @ApiPropertyOptional({
    enum: TASK_KINDS,
  })
  @IsOptional()
  @IsString()
  @IsIn(TASK_KINDS)
  kind?: TaskKind;

  @ApiPropertyOptional({
    enum: TASK_AREAS,
    nullable: true,
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @IsIn(TASK_AREAS)
  area?: TaskArea | null;

  @ApiPropertyOptional({
    description: 'One-line reason saved to details when dropping a task',
  })
  @IsOptional()
  @IsString()
  dropReason?: string;
}

export class CreateSubtaskDto {
  @ApiProperty({ example: 'Pick up milk' })
  @IsString()
  title: string;
}

export class UpdateSubtaskDto {
  @ApiProperty({ example: 'Pick up oat milk' })
  @IsString()
  title: string;
}

export class TaskDateQueryDto {
  @ApiProperty({
    description: 'Date to list tasks for (YYYY-MM-DD)',
    example: '2026-06-18',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;
}

export class TaskCalendarQueryDto {
  @ApiProperty({
    description: 'Month to summarize (YYYY-MM)',
    example: '2026-06',
    pattern: '^\\d{4}-\\d{2}$',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  month: string;
}

export class CreateHabitTaskDto {
  @ApiProperty({ description: 'Habit to add to the day' })
  @IsUUID('4')
  habitId: string;

  @ApiProperty({
    description: 'Task date (YYYY-MM-DD)',
    example: '2026-06-18',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;
}

export class ReorderTasksDto {
  @ApiProperty({
    description: 'Date of the task list being reordered (YYYY-MM-DD)',
    example: '2026-06-18',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;

  @ApiProperty({
    description: 'Task ids in desired display order',
    type: [String],
    example: ['uuid-1', 'uuid-2'],
  })
  @IsArray()
  @IsUUID('4', { each: true })
  taskIds: string[];
}
