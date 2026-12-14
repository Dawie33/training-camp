import { Transform } from 'class-transformer'
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsISO8601, IsNotEmpty, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator'
import { raceTypes, type RaceType } from './race-types'
import { SCHEDULED_ACTIVITY_NOTES_MAX_LENGTH } from '../scheduled-activities/dto/scheduled-activity.dto'

export class RecordRaceSessionDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  actual: string

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  feeling: string
}

export class AttachRaceSessionDto {
  @IsIn(['scheduled_activities', 'workout_schedule'])
  source: 'scheduled_activities' | 'workout_schedule'

  @IsUUID()
  id: string
}

export class CreateRaceSessionDto {
  @IsIn(['run', 'stations', 'brick', 'simulation'])
  kind: 'run' | 'stations' | 'brick' | 'simulation'

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  scheduled_date: string

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(SCHEDULED_ACTIVITY_NOTES_MAX_LENGTH - 'Enchaînement : '.length)
  instructions: string
}

export class RacePreparationFieldsDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  competition_date: string

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  objective: string
}

export class CreateRacePreparationDto extends RacePreparationFieldsDto {
  @IsIn(raceTypes)
  type: RaceType

  @ValidateIf((dto: CreateRacePreparationDto, value) => dto.type === 'hyrox' || value !== undefined)
  @IsIn(['solo', 'duo'])
  hyrox_format?: 'solo' | 'duo'
}

export class UpdateRacePreparationDto {
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string

  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  competition_date?: string

  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  objective?: string
}

export class RaceStrategyDto {
  @IsString()
  @MaxLength(120)
  pace: string

  @IsArray()
  @ArrayMinSize(8)
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  stations: string[]

  @IsString()
  @MaxLength(2000)
  transitions: string

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(2000)
  duoSplit?: string
}

export class RaceReviewDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(86400)
  timeSeconds?: number

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  result?: string

  @IsString()
  @MaxLength(2000)
  deviations: string

  @IsString()
  @MaxLength(2000)
  lessons: string
}
