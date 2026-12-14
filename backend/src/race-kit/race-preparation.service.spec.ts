import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { getConnectionToken } from 'nest-knexjs'
import { RacePreparationService } from './race-preparation.service'

describe('RacePreparationService', () => {
  const record = {
    id: 'race',
    user_id: 'owner',
    name: 'HYROX',
    competition_date: '2027-02-07',
    objective: 'Finir ensemble',
  }
  const query = {
    where: jest.fn().mockReturnThis(),
    first: jest.fn(),
    update: jest.fn().mockReturnThis(),
    returning: jest.fn(),
    delete: jest.fn(),
  }
  let service: RacePreparationService

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [RacePreparationService, { provide: getConnectionToken(), useValue: () => query }],
    }).compile()
    service = module.get(RacePreparationService)
  })

  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers().setSystemTime(new Date('2027-02-07T23:00:00Z'))
    query.first.mockResolvedValue(record)
  })

  afterEach(() => jest.useRealTimers())

  it('enregistre puis corrige le bilan HYROX sans stratégie ni mise à jour des autres champs', async () => {
    const preparation = { ...record, type: 'hyrox', strategy: null }
    query.first.mockResolvedValue(preparation)
    for (const timeSeconds of [4800, 4700]) {
      const review = { timeSeconds, deviations: '', lessons: 'Ralentir au départ' }
      query.returning.mockResolvedValue([{ ...preparation, review }])
      await expect(service.saveReview('owner', 'race', review)).resolves.toMatchObject({ strategy: null, review })
      expect(query.update).toHaveBeenLastCalledWith({ review })
    }
  })

  it('refuse un chrono nul et accepte un résultat générique hors HYROX', async () => {
    const notes = { deviations: '', lessons: 'Mieux gérer les transitions' }
    query.first.mockResolvedValue({ ...record, type: 'hyrox' })
    await expect(service.saveReview('owner', 'race', { ...notes, timeSeconds: 0 })).rejects.toBeInstanceOf(BadRequestException)
    expect(query.update).not.toHaveBeenCalled()

    const review = { ...notes, result: '3 épreuves terminées' }
    query.first.mockResolvedValue({ ...record, type: 'crossfit' })
    query.returning.mockResolvedValue([{ ...record, review }])
    await expect(service.saveReview('owner', 'race', review)).resolves.toMatchObject({ review })
  })

  it('limite la stratégie au HYROX et la répartition au duo sans modifier le bilan', async () => {
    const strategy = { pace: '5:00/km', stations: Array(8).fill(''), transitions: 'Relancer en sortie' }
    query.first.mockResolvedValue({ ...record, type: 'crossfit' })
    await expect(service.saveStrategy('owner', 'race', strategy)).rejects.toBeInstanceOf(BadRequestException)
    query.first.mockResolvedValue({ ...record, type: 'hyrox', hyrox_format: 'solo' })
    await expect(service.saveStrategy('owner', 'race', { ...strategy, duoSplit: '50/50' })).rejects.toBeInstanceOf(BadRequestException)
    const review = { timeSeconds: 4700, deviations: '', lessons: '' }
    query.returning.mockResolvedValue([{ ...record, strategy, review }])
    await expect(service.saveStrategy('owner', 'race', strategy)).resolves.toMatchObject({ strategy, review })
    expect(query.update).toHaveBeenCalledTimes(1)
    expect(query.update).toHaveBeenCalledWith({ strategy })
  })

  it('supprime une préparation non publiée du propriétaire', async () => {
    query.delete.mockResolvedValue(1)

    await expect(service.remove('owner', 'race')).resolves.toEqual({ success: true })
    expect(query.where).toHaveBeenCalledWith('user_id', 'owner')
    expect(query.where).toHaveBeenCalledWith({ id: 'race', cycle_published: false })
  })

  it('refuse de supprimer la fiche tant que son programme est publié', async () => {
    query.delete.mockResolvedValue(0)
    query.first.mockResolvedValue({ ...record, cycle_published: true })

    await expect(service.remove('owner', 'race')).rejects.toBeInstanceOf(ConflictException)
  })

  it('ne révèle pas une préparation inaccessible lors de la suppression', async () => {
    query.delete.mockResolvedValue(0)
    query.first.mockResolvedValue(undefined)

    await expect(service.remove('another-user', 'race')).rejects.toBeInstanceOf(NotFoundException)
  })

  it('corrige seulement le nom après le jour J, heure de Paris', async () => {
    query.returning.mockResolvedValue([{ ...record, name: 'HYROX Paris' }])

    await expect(service.update('owner', 'race', { name: 'HYROX Paris' })).resolves.toMatchObject({
      name: 'HYROX Paris',
      competition_date: record.competition_date,
      objective: record.objective,
    })
    expect(query.where).not.toHaveBeenCalledWith('competition_date', '>=', '2027-02-08')
  })

  it.each([{ objective: 'Nouveau' }, { competition_date: '2027-02-09' }])(
    'refuse une modification mixte après le jour J : %o',
    async fields => {
      await expect(service.update('owner', 'race', { name: 'HYROX Paris', ...fields })).rejects.toBeInstanceOf(
        ConflictException
      )
      expect(query.update).not.toHaveBeenCalled()
    }
  )

  it('autorise encore la modification de l’objectif le jour J', async () => {
    jest.setSystemTime(new Date('2027-02-07T22:59:59Z'))
    query.returning.mockResolvedValue([{ ...record, objective: 'Nouveau' }])

    await expect(service.update('owner', 'race', { objective: 'Nouveau' })).resolves.toMatchObject({
      objective: 'Nouveau',
    })
  })

  it('refuse la correction du nom si la fiche est introuvable pour ce compte', async () => {
    query.first.mockResolvedValue(undefined)

    await expect(service.update('other', 'race', { name: 'HYROX Paris' })).rejects.toBeInstanceOf(NotFoundException)
    expect(query.where).toHaveBeenCalledWith('user_id', 'other')
    expect(query.update).not.toHaveBeenCalled()
  })
})
