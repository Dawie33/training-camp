import { Transform } from 'class-transformer'
import { IsIn, IsISO8601, IsNotEmpty, IsString, Matches, MaxLength, ValidateIf } from 'class-validator'
import { raceTypes, type RaceType } from './race-types'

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
