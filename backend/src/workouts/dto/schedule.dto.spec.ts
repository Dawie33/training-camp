import 'reflect-metadata'
import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import { CreateScheduleDto, ScheduleQueryDto } from './schedule.dto'

const invalidFields = (dto: new () => object, value: object) =>
  validateSync(plainToInstance(dto, value)).map(error => error.property)

describe('ScheduleQueryDto', () => {
  it.each([
    ['limit', 'abc'],
    ['limit', '101'],
    ['offset', '-1'],
    ['start_date', '2026-02-31'],
    ['end_date', 'demain'],
  ])('refuse %s=%s', (field, value) => {
    expect(invalidFields(ScheduleQueryDto, { [field]: value })).toEqual([field])
  })

  it('accepte une requête sans filtre et convertit la pagination', () => {
    expect(invalidFields(ScheduleQueryDto, {})).toEqual([])
    expect(plainToInstance(ScheduleQueryDto, { limit: '10', offset: '0' })).toEqual({ limit: 10, offset: 0 })
  })
})

describe('CreateScheduleDto', () => {
  it('refuse un jour qui n’existe pas', () => {
    expect(invalidFields(CreateScheduleDto, { scheduled_date: '2026-02-31' })).toEqual(['scheduled_date'])
    expect(invalidFields(CreateScheduleDto, { scheduled_date: '2026-12-23' })).toEqual([])
  })
})
