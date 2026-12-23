import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { Knex } from 'knex'
import { InjectModel } from 'nest-knexjs'
import { toDateOnly, toParisDate } from '../common/utils/date-only'
import type { CreateRacePreparationDto, RaceReviewDto, RaceStrategyDto, UpdateRacePreparationDto } from './race-preparation.dto'

type RacePreparationRow = Omit<CreateRacePreparationDto, 'competition_date'> & {
  id: string
  user_id: string
  cycle_published: boolean
  strategy: RaceStrategyDto | null
  review: RaceReviewDto | null
  competition_date: Date | string
}

@Injectable()
export class RacePreparationService {
  constructor(@InjectModel() private readonly knex: Knex) {}

  private ownedBy(userId: string) {
    return this.knex<RacePreparationRow>('race_preparations').where('user_id', userId)
  }

  private serialize({ user_id: _userId, competition_date, ...preparation }: RacePreparationRow) {
    return { ...preparation, competition_date: toDateOnly(competition_date) }
  }

  async findAll(userId: string) {
    const rows = await this.ownedBy(userId).orderBy('competition_date', 'desc').orderBy('id')
    return rows.map(row => this.serialize(row))
  }

  async findOne(userId: string, id: string) {
    const row = await this.ownedBy(userId).where('id', id).first()
    if (!row) throw new NotFoundException('Préparation introuvable')
    return this.serialize(row)
  }

  async create(userId: string, dto: CreateRacePreparationDto) {
    if (dto.type !== 'hyrox' && dto.hyrox_format !== undefined) {
      throw new BadRequestException('Le format Solo/Duo est réservé au HYROX')
    }
    this.validateDate(dto.competition_date, toParisDate(new Date()))
    const [row] = await this.knex<RacePreparationRow>('race_preparations')
      .insert({ ...dto, user_id: userId })
      .returning('*')
    return this.serialize(row)
  }

  async update(userId: string, id: string, dto: UpdateRacePreparationDto) {
    const existing = await this.findOne(userId, id)
    const today = toParisDate(new Date())
    const { name, competition_date, objective } = dto
    const updatesLockedFields = competition_date !== undefined || objective !== undefined
    if (updatesLockedFields && existing.competition_date < today) {
      throw new ConflictException('La date et l’objectif ne peuvent plus être modifiés après la compétition')
    }
    if (competition_date !== undefined) this.validateDate(competition_date, today)
    if (name === undefined && competition_date === undefined && objective === undefined) {
      throw new BadRequestException('Aucun champ à modifier')
    }
    const query = this.ownedBy(userId).where('id', id)
    if (updatesLockedFields) query.where('competition_date', '>=', today)
    const [row] = await query.update({ name, competition_date, objective }).returning('*')
    if (!row) throw new ConflictException('La préparation ne peut plus être modifiée')
    return this.serialize(row)
  }

  async saveStrategy(userId: string, id: string, strategy: RaceStrategyDto) {
    const preparation = await this.findOne(userId, id)
    if (preparation.type !== 'hyrox' || (preparation.hyrox_format !== 'duo' && strategy.duoSplit !== undefined)) {
      throw new BadRequestException('La stratégie est réservée au HYROX et la répartition au format duo')
    }
    return this.saveDetails(userId, id, { strategy })
  }

  async saveReview(userId: string, id: string, review: RaceReviewDto) {
    const preparation = await this.findOne(userId, id)
    const valid = preparation.type === 'hyrox'
      ? Number.isInteger(review.timeSeconds) && (review.timeSeconds ?? 0) > 0 && review.result === undefined
      : review.timeSeconds === undefined && Boolean(review.result?.trim())
    if (!valid) throw new BadRequestException('Renseigne un résultat valide pour cette compétition')
    return this.saveDetails(userId, id, { review })
  }

  private async saveDetails(userId: string, id: string, fields: Partial<Pick<RacePreparationRow, 'strategy' | 'review'>>) {
    const [row] = await this.ownedBy(userId).where('id', id).update(fields).returning('*')
    if (!row) throw new NotFoundException('Préparation introuvable')
    return this.serialize(row)
  }

  async remove(userId: string, id: string) {
    const deleted = await this.ownedBy(userId).where({ id, cycle_published: false }).delete()
    if (!deleted) {
      await this.findOne(userId, id)
      throw new ConflictException('Supprime d’abord le programme publié avant de supprimer la préparation')
    }
    return { success: true }
  }

  private validateDate(date: string, today: string) {
    if (date < today) throw new BadRequestException('La date de compétition ne peut pas être passée')
  }
}
