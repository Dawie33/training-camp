import { Type } from 'class-transformer'
import { IsEnum, IsIn, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator'

/**
 * Données de création d'une planification de workout sur le calendrier.
 */
export class CreateScheduleDto {
  @IsOptional()
  @IsUUID()
  workout_id?: string

  @IsNotEmpty()
  @IsISO8601({ strict: true })
  scheduled_date!: string // Format YYYY-MM-DD

  @IsOptional()
  @IsEnum(['workout', 'box_session', 'rest'])
  session_type?: 'workout' | 'box_session' | 'rest'

  @IsOptional()
  @IsEnum(['home', 'box'])
  location?: 'home' | 'box'

  @IsOptional()
  @IsString()
  notes?: string
}

/**
 * Champs modifiables d'une planification existante (statut, date, notes, etc.).
 */
export class UpdateScheduleDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  scheduled_date?: string

  @IsOptional()
  @IsEnum(['scheduled', 'completed', 'skipped', 'rescheduled'])
  status?: 'scheduled' | 'completed' | 'skipped' | 'rescheduled'

  @IsOptional()
  @IsUUID()
  completed_session_id?: string

  @IsOptional()
  @IsEnum(['home', 'box'])
  location?: 'home' | 'box'

  @IsOptional()
  @IsString()
  notes?: string
}

export class CompleteScheduleDto {
  @IsOptional()
  @IsUUID()
  session_id?: string
}

/**
 * Filtres et pagination pour la recherche de planifications.
 */
export class ScheduleQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  offset?: number

  @IsOptional()
  @IsISO8601({ strict: true })
  start_date?: string

  @IsOptional()
  @IsISO8601({ strict: true })
  end_date?: string

  @IsOptional()
  @IsIn(['scheduled', 'completed', 'skipped', 'rescheduled'])
  status?: string

  @IsOptional()
  @IsUUID()
  workout_id?: string

  @IsOptional()
  @IsEnum(['workout', 'box_session', 'rest'])
  session_type?: 'workout' | 'box_session' | 'rest'
}
