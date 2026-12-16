import { ConflictException, NotFoundException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { getConnectionToken } from 'nest-knexjs'
import { GoogleCalendarService } from '../google-calendar/google-calendar.service'
import { ScheduledActivitiesService } from './scheduled-activities.service'

/** Colonne `date` telle que la renvoie le driver pg : un objet Date à minuit, heure locale. */
const pgDate = (year: number, month: number, day: number) => new Date(year, month - 1, day)

/**
 * Builder Knex chaînable : chaque méthode renvoie le builder, et `await builder` résout `rows`
 * (quel que soit le dernier maillon : orderBy, whereIn, select, first…).
 */
function builderResolving(rows: unknown) {
  const builder: any = {}
  for (const method of [
    'select',
    'leftJoin',
    'join',
    'forUpdate',
    'where',
    'whereIn',
    'whereNot',
    'whereNotNull',
    'orderBy',
    'insert',
    'update',
    'returning',
    'delete',
  ]) {
    builder[method] = jest.fn(() => builder)
  }
  builder.first = jest.fn(() => Promise.resolve(Array.isArray(rows) ? rows[0] : rows))
  builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject)
  return builder
}

async function buildService(tables: Record<string, unknown[]>) {
  const builders: Record<string, any> = {}
  const knexMock: any = jest.fn((table: string) => {
    builders[table] = builderResolving(tables[table] ?? [])
    return builders[table]
  })
  knexMock.raw = jest.fn()
  knexMock.transaction = jest.fn(callback => callback(knexMock))

  // Client Google simulé : aucun appel réseau, comportement « non connecté » par défaut
  const google = {
    syncWorkout: jest.fn().mockResolvedValue(null),
    updateEvent: jest.fn().mockResolvedValue(false),
    deleteEvent: jest.fn().mockResolvedValue(false),
  }

  const moduleRef = await Test.createTestingModule({
    providers: [
      ScheduledActivitiesService,
      { provide: getConnectionToken(), useValue: knexMock },
      { provide: GoogleCalendarService, useValue: google },
    ],
  }).compile()

  return { service: moduleRef.get(ScheduledActivitiesService), knexMock, builders, google }
}

/** Laisse s'exécuter la synchronisation Google lancée en arrière-plan par create(). */
const flushBackgroundSync = () => new Promise(resolve => setImmediate(resolve))

const activityRow = {
  id: 'a1',
  user_id: 'user-1',
  scheduled_date: pgDate(2026, 10, 6),
  activity_type: 'wod',
  activity_id: null,
  status: 'scheduled',
}

describe('ScheduledActivitiesService.findUnified', () => {
  it('retourne les liens de programme groupés par source et créneau, sans charger leur contenu', async () => {
    const first = { preparation_id: 'p1', preparation_name: 'Course', link_id: 'l1' }
    const second = { preparation_id: 'p2', preparation_name: 'Hyrox', link_id: 'l2' }
    const attached = { preparation_id: 'p2', preparation_name: 'Hyrox', link_id: 'l3' }
    const { service, builders } = await buildService({
      scheduled_activities: [activityRow, { ...activityRow, id: 'without-program' }],
      user_workout_schedule: [{ ...activityRow, session_type: 'workout' }],
      'race_preparation_sessions as links': [
        { ...first, scheduled_activity_id: 'a1', workout_schedule_id: null },
        { ...second, scheduled_activity_id: 'a1', workout_schedule_id: null },
        { ...attached, scheduled_activity_id: null, workout_schedule_id: 'a1' },
      ],
    })

    const activities = await service.findUnified('user-1', { include_race_programs: 'true' })

    expect(activities.find(activity => activity._source === 'workout_schedule')?.race_programs).toEqual([attached])
    expect(activities.find(activity => activity._source === 'scheduled_activities' && activity.id === 'a1')?.race_programs)
      .toEqual([first, second])
    expect(activities.find(activity => activity.id === 'without-program')).not.toHaveProperty('race_programs')
    const query = builders['race_preparation_sessions as links']
    expect(query.where).toHaveBeenCalledWith('prep.user_id', 'user-1')
    expect(query.whereNotNull).toHaveBeenCalledWith('links.program')
    expect(query.select.mock.calls[0]).not.toContain('links.program')
  })

  it('rejects a move if the slot became completed after the initial read', async () => {
    const skill = { ...activityRow, activity_type: 'skill', activity_id: 'p1' }
    const { service, knexMock, builders } = await buildService({
      scheduled_activities: [{ ...skill, status: 'completed' }],
      skill_programs: [{ id: 'p1' }],
    })
    knexMock.mockImplementationOnce(() => builderResolving([skill]))
    await expect(service.update('a1', 'user-1', { scheduled_date: '2026-10-07' })).rejects.toMatchObject({
      status: 409,
    })
    expect(builders.scheduled_activities.update).not.toHaveBeenCalled()
  })

  it('allows editing notes on a completed skill without moving it', async () => {
    const { service, builders } = await buildService({
      scheduled_activities: [{ ...activityRow, activity_type: 'skill', activity_id: 'p1', status: 'completed' }],
      skill_programs: [{ id: 'p1' }],
    })
    await service.update('a1', 'user-1', { notes: 'Seance historique' })
    expect(builders.scheduled_activities.update).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: 'Seance historique',
        status: 'completed',
      })
    )
  })

  it('creates a completed skill slot when the session was already logged', async () => {
    const { service, knexMock, builders } = await buildService({
      scheduled_activities: [{ ...activityRow, activity_type: 'skill', activity_id: 'p1', status: 'completed' }],
      skill_programs: [{ id: 'p1', skill_name: 'Muscle-up' }],
      skill_progress_logs: [{ id: 'log1' }],
    })
    knexMock.mockImplementationOnce(() => builderResolving([]))
    await expect(
      service.create('user-1', {
        activity_type: 'skill',
        activity_id: 'p1',
        scheduled_date: '2026-10-06',
      })
    ).resolves.toMatchObject({ status: 'completed' })
    expect(knexMock.transaction).toHaveBeenCalledTimes(1)
    expect(builders.skill_progress_logs.where).toHaveBeenCalledWith({
      'skill_program_steps.program_id': 'p1',
      'skill_progress_logs.user_id': 'user-1',
      'skill_progress_logs.session_date': '2026-10-06',
    })
    expect(builders.scheduled_activities.insert).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }))
  })

  it('keeps a linked skill scheduled if no journal exists', async () => {
    const { service, knexMock, builders } = await buildService({
      scheduled_activities: [{ ...activityRow, activity_type: 'skill', activity_id: 'p1' }],
      skill_programs: [{ id: 'p1' }],
    })
    knexMock.mockImplementationOnce(() => builderResolving([]))
    await service.create('user-1', { activity_type: 'skill', activity_id: 'p1', scheduled_date: '2026-10-06' })
    expect(builders.scheduled_activities.insert).toHaveBeenCalledWith(expect.objectContaining({ status: 'scheduled' }))
  })

  it('allows direct completion of a skill without a program', async () => {
    const { service, builders } = await buildService({
      scheduled_activities: [{ ...activityRow, activity_type: 'skill', activity_id: null }],
    })
    await service.update('a1', 'user-1', { status: 'completed' })
    expect(builders.scheduled_activities.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }))
  })

  it.each([{ scheduled_date: '2026-10-07' }, { activity_id: 'p2' }])(
    'rejects changing the date or program of a completed skill: %j',
    async patch => {
      const { service, builders } = await buildService({
        scheduled_activities: [{ ...activityRow, activity_type: 'skill', activity_id: 'p1', status: 'completed' }],
        skill_programs: [{ id: 'p2' }],
      })
      await expect(service.update('a1', 'user-1', patch)).rejects.toMatchObject({ status: 409 })
      expect(builders.scheduled_activities.update).not.toHaveBeenCalled()
    }
  )

  it("renvoie le bon jour pour une colonne date, sans le décalage d'un jour de toISOString()", async () => {
    const { service } = await buildService({ scheduled_activities: [activityRow] })

    const [activity] = await service.findUnified('user-1', { module: 'wod' })

    expect(activity).toEqual(
      expect.objectContaining({ scheduled_date: '2026-10-06', title: 'WOD', _source: 'scheduled_activities' })
    )
  })

  it('fait de même pour les séances CrossFit', async () => {
    const { service } = await buildService({
      user_workout_schedule: [
        {
          id: 's1',
          user_id: 'user-1',
          scheduled_date: pgDate(2026, 10, 6),
          session_type: 'workout',
          workout_name: 'Fran',
        },
      ],
    })

    const [activity] = await service.findUnified('user-1', { module: 'crossfit' })

    expect(activity).toEqual(
      expect.objectContaining({ scheduled_date: '2026-10-06', title: 'Fran', module: 'crossfit' })
    )
  })

  it('enrichit une activité skill avec le programme lié (nom, étape en cours, progression)', async () => {
    const { service } = await buildService({
      scheduled_activities: [{ ...activityRow, activity_type: 'skill', activity_id: 'p1' }],
      skill_programs: [{ id: 'p1', skill_name: 'Muscle-up', skill_category: 'gymnastics' }],
      skill_program_steps: [
        { program_id: 'p1', title: 'Transition au sol', status: 'completed' },
        { program_id: 'p1', title: 'Kip swing', status: 'in_progress' },
      ],
    })

    const [activity] = await service.findUnified('user-1', { module: 'skill' })

    expect(activity).toEqual(
      expect.objectContaining({
        title: 'Muscle-up',
        skill_program_id: 'p1',
        skill_step_title: 'Kip swing',
        skill_progress: 50,
      })
    )
  })
})

describe('ScheduledActivitiesService.update', () => {
  it('ne cherche pas de conflit quand la date envoyée est celle déjà enregistrée', async () => {
    const { service, knexMock } = await buildService({ scheduled_activities: [activityRow] })

    await service.update('a1', 'user-1', { scheduled_date: '2026-10-06', notes: 'Au box' })

    // Lecture initiale, lecture verrouillée et écriture : aucune requête de conflit.
    expect(knexMock).toHaveBeenCalledTimes(3)
  })

  it('cherche un conflit quand la date change', async () => {
    const { service, knexMock } = await buildService({ scheduled_activities: [activityRow] })

    await expect(service.update('a1', 'user-1', { scheduled_date: '2026-10-07' })).rejects.toThrow('déjà planifiée')
    expect(knexMock).toHaveBeenCalledTimes(4)
  })

  it('déplace une séance du cycle sans créer de créneau ni interdire les séances du même type le même jour', async () => {
    const race = { ...activityRow, from_race_cycle: true, title: 'Intervalles' }
    const moved = { ...race, scheduled_date: pgDate(2026, 10, 8) }
    const { service, knexMock, builders } = await buildService({ scheduled_activities: [moved] })
    knexMock.mockImplementationOnce(() => builderResolving([race])).mockImplementationOnce(() => builderResolving([race]))

    await expect(service.update('a1', 'user-1', { scheduled_date: '2026-10-08' })).resolves.toMatchObject({
      id: 'a1', scheduled_date: '2026-10-08', title: 'Intervalles', from_race_cycle: true,
    })
    expect(knexMock.mock.calls.filter(([table]: [string]) => table === 'scheduled_activities')).toHaveLength(3)
    expect(builders.scheduled_activities.update).toHaveBeenCalledWith(
      expect.objectContaining({ scheduled_date: '2026-10-08' })
    )
  })

  it.each(['scheduled', 'completed'])('refuse de déplacer une séance %s hors de son calendrier autorisé', async status => {
    const { service, builders } = await buildService({
      scheduled_activities: [{ ...activityRow, status, from_race_cycle: true }],
      'race_preparation_sessions as links': [{ id: 'prep' }],
    })

    await expect(service.update('a1', 'user-1', { scheduled_date: '2026-10-08' })).rejects.toThrow(
      status === 'completed' ? 'séance terminée' : 'avant le jour de la compétition'
    )
    expect(builders.scheduled_activities.update).not.toHaveBeenCalled()
  })

  it.each([true, false])('déplace un créneau Skill vers une date avec journal : %s', async logged => {
    const skill = { ...activityRow, activity_type: 'skill', activity_id: 'p1' }
    const status = logged ? 'completed' : 'scheduled'
    const { service, knexMock, builders } = await buildService({
      scheduled_activities: [{ ...skill, scheduled_date: pgDate(2026, 10, 7), status }],
      skill_programs: [{ id: 'p1', skill_name: 'Muscle-up' }],
      skill_progress_logs: logged ? [{ id: 'log1' }] : [],
    })
    knexMock
      .mockImplementationOnce(() => builderResolving([skill]))
      .mockImplementationOnce(() => builderResolving([{ id: 'p1' }]))
      .mockImplementationOnce(() => builderResolving([skill]))
      .mockImplementationOnce(() => builderResolving([]))
      .mockImplementationOnce(() => builderResolving([]))

    await expect(service.update('a1', 'user-1', { scheduled_date: '2026-10-07' })).resolves.toMatchObject({
      scheduled_date: '2026-10-07',
      status,
    })
    expect(builders.skill_progress_logs.where).toHaveBeenCalledWith({
      'skill_program_steps.program_id': 'p1',
      'skill_progress_logs.user_id': 'user-1',
      'skill_progress_logs.session_date': '2026-10-07',
    })
    expect(builders.scheduled_activities.update).toHaveBeenCalledWith(expect.objectContaining({ status }))
  })
})

describe("ScheduledActivitiesService — programmes de skill d'un autre utilisateur", () => {
  const skillActivity = { ...activityRow, activity_type: 'skill', activity_id: 'mon-programme' }

  it("refuse un PATCH qui relie l'activité au programme d'un autre (404), sans rien modifier", async () => {
    // skill_programs vide : le programme visé n'appartient pas à l'utilisateur
    const { service, knexMock } = await buildService({ scheduled_activities: [skillActivity], skill_programs: [] })

    await expect(service.update('a1', 'user-1', { activity_id: 'programme-d-un-autre' })).rejects.toThrow(
      NotFoundException
    )
    // 1 lecture de l'activité + 1 vérification du programme : la mise à jour n'a jamais lieu
    expect(knexMock).toHaveBeenCalledTimes(2)
    expect(knexMock).toHaveBeenNthCalledWith(2, 'skill_programs')
  })

  it("ne revérifie pas le programme quand l'activity_id ne change pas", async () => {
    const { service, builders } = await buildService({ scheduled_activities: [skillActivity], skill_programs: [] })

    await service.update('a1', 'user-1', { activity_id: 'mon-programme', notes: 'Au box' })

    // skill_programs n'est lu que pour enrichir la réponse (await direct), jamais pour la vérification (.first())
    expect(builders.skill_programs.first).not.toHaveBeenCalled()
  })

  it("refuse de créer une activité skill sur le programme d'un autre (404)", async () => {
    const { service } = await buildService({ scheduled_activities: [], skill_programs: [] })

    await expect(
      service.create('user-1', {
        activity_type: 'skill',
        scheduled_date: '2026-10-06',
        activity_id: 'programme-d-un-autre',
      })
    ).rejects.toThrow(NotFoundException)
  })

  it("n'enrichit qu'avec les programmes de l'utilisateur connecté", async () => {
    const { service, builders } = await buildService({
      scheduled_activities: [skillActivity],
      skill_programs: [{ id: 'mon-programme', skill_name: 'Muscle-up', skill_category: 'gymnastics' }],
    })

    await service.findUnified('user-1', { module: 'skill' })

    expect(builders.skill_programs.where).toHaveBeenCalledWith('user_id', 'user-1')
  })
})

describe('ScheduledActivitiesService — index unique par jour (requêtes simultanées)', () => {
  const duplicate = Object.assign(new Error('duplicate key'), {
    code: '23505',
    constraint: 'scheduled_activities_user_date_type_unique',
  })

  it("traduit en 409 un doublon refusé par l'index, au lieu d'une erreur 500", async () => {
    // Le contrôle préalable ne voit rien (double clic) mais l'insertion est refusée par l'index
    const { service, knexMock } = await buildService({ scheduled_activities: [] })
    knexMock
      .mockImplementationOnce(() => builderResolving([]))
      .mockImplementationOnce(() => {
        const builder = builderResolving([])
        builder.then = (_resolve: unknown, reject: (e: unknown) => unknown) => Promise.reject(duplicate).catch(reject)
        return builder
      })

    await expect(service.create('user-1', { activity_type: 'wod', scheduled_date: '2026-10-06' })).rejects.toThrow(
      ConflictException
    )
  })

  it('laisse remonter les autres erreurs de base de données', async () => {
    const { service, knexMock } = await buildService({ scheduled_activities: [] })
    knexMock
      .mockImplementationOnce(() => builderResolving([]))
      .mockImplementationOnce(() => {
        const builder = builderResolving([])
        builder.then = (_resolve: unknown, reject: (e: unknown) => unknown) =>
          Promise.reject(new Error('connexion perdue')).catch(reject)
        return builder
      })

    await expect(service.create('user-1', { activity_type: 'wod', scheduled_date: '2026-10-06' })).rejects.toThrow(
      'connexion perdue'
    )
  })
})

describe('ScheduledActivitiesService — synchronisation Google Agenda', () => {
  const syncedRow = { ...activityRow, google_event_id: 'evt-1' }

  describe('create', () => {
    it("titre l'événement d'une skill avec le nom du programme et enregistre son id", async () => {
      const skillRow = { ...activityRow, activity_type: 'skill', activity_id: 'p1' }
      const { service, knexMock, builders, google } = await buildService({
        scheduled_activities: [skillRow],
        skill_programs: [{ id: 'p1', skill_name: 'Muscle-up', skill_category: 'gymnastics' }],
      })
      // 1re requête : aucune activité déjà planifiée ce jour-là
      knexMock.mockImplementationOnce(() => builderResolving([]))
      google.syncWorkout.mockResolvedValue('evt-1')

      await service.create('user-1', { activity_type: 'skill', scheduled_date: '2026-10-06', activity_id: 'p1' })
      await flushBackgroundSync()

      expect(google.syncWorkout).toHaveBeenCalledWith('user-1', { name: 'Muscle-up', scheduledDate: '2026-10-06' })
      expect(builders.scheduled_activities.update).toHaveBeenCalledWith({ google_event_id: 'evt-1' })
    })

    it("n'enregistre rien quand l'agenda n'est pas connecté", async () => {
      const { service, knexMock } = await buildService({ scheduled_activities: [activityRow] })
      knexMock.mockImplementationOnce(() => builderResolving([]))

      await service.create('user-1', { activity_type: 'wod', scheduled_date: '2026-10-06' })
      await flushBackgroundSync()

      // 1 contrôle de doublon + 1 insertion : aucune écriture de google_event_id
      expect(knexMock).toHaveBeenCalledTimes(2)
    })

    it("crée l'activité même si Google échoue", async () => {
      const { service, knexMock, google } = await buildService({ scheduled_activities: [activityRow] })
      knexMock.mockImplementationOnce(() => builderResolving([]))
      google.syncWorkout.mockRejectedValue(new Error('Service Unavailable'))

      await expect(service.create('user-1', { activity_type: 'wod', scheduled_date: '2026-10-06' })).resolves.toEqual(
        expect.objectContaining({ id: 'a1', title: 'WOD' })
      )
      await flushBackgroundSync()
    })
  })

  describe('update', () => {
    it('requires a skill progress log rather than completing a slot directly', async () => {
      const { service, knexMock } = await buildService({
        scheduled_activities: [{ ...activityRow, activity_type: 'skill', activity_id: 'p1' }],
      })
      await expect(service.update('a1', 'user-1', { status: 'completed' })).rejects.toMatchObject({ status: 400 })
      expect(knexMock).toHaveBeenCalledTimes(1)
    })
    /** Lecture de l'activité, puis contrôle de conflit vide, puis mise à jour qui renvoie `updated`. */
    async function buildMove(updated: Record<string, unknown>) {
      const built = await buildService({ scheduled_activities: [updated] })
      built.knexMock
        .mockImplementationOnce(() => builderResolving([syncedRow]))
        .mockImplementationOnce(() => builderResolving([syncedRow]))
        .mockImplementationOnce(() => builderResolving([]))
        .mockImplementationOnce(() => builderResolving([]))
      return built
    }

    it("déplace l'événement Google quand la date change", async () => {
      const { service, google } = await buildMove({ ...syncedRow, scheduled_date: pgDate(2026, 10, 8) })

      await service.update('a1', 'user-1', { scheduled_date: '2026-10-08' })

      expect(google.updateEvent).toHaveBeenCalledWith('user-1', 'evt-1', { name: 'WOD', scheduledDate: '2026-10-08' })
    })

    it('ne touche pas Google quand la date ne change pas', async () => {
      const { service, google } = await buildService({ scheduled_activities: [syncedRow] })

      await service.update('a1', 'user-1', { notes: 'Au box' })

      expect(google.updateEvent).not.toHaveBeenCalled()
    })

    it("ne touche pas Google quand l'activité n'a pas d'événement (agenda non connecté)", async () => {
      const { service, knexMock, google } = await buildService({ scheduled_activities: [activityRow] })
      knexMock
        .mockImplementationOnce(() => builderResolving([activityRow]))
        .mockImplementationOnce(() => builderResolving([activityRow]))
        .mockImplementationOnce(() => builderResolving([]))
        .mockImplementationOnce(() => builderResolving([]))

      await service.update('a1', 'user-1', { scheduled_date: '2026-10-08' })

      expect(google.updateEvent).not.toHaveBeenCalled()
    })

    it("déplace l'activité même si Google échoue", async () => {
      const { service, google } = await buildMove({ ...syncedRow, scheduled_date: pgDate(2026, 10, 8) })
      google.updateEvent.mockRejectedValue(new Error('Service Unavailable'))

      await expect(service.update('a1', 'user-1', { scheduled_date: '2026-10-08' })).resolves.toEqual(
        expect.objectContaining({ scheduled_date: '2026-10-08' })
      )
    })
  })

  describe('delete', () => {
    it("supprime l'événement Google de l'activité supprimée", async () => {
      const { service, builders, google } = await buildService({ scheduled_activities: [{ google_event_id: 'evt-1' }] })

      await expect(service.delete('a1', 'user-1')).resolves.toEqual({ success: true })

      expect(builders.scheduled_activities.delete).toHaveBeenCalledWith(['google_event_id'])
      expect(google.deleteEvent).toHaveBeenCalledWith('user-1', 'evt-1')
    })

    it("ne contacte pas Google quand l'activité n'avait pas d'événement", async () => {
      const { service, google } = await buildService({ scheduled_activities: [{ google_event_id: null }] })

      await service.delete('a1', 'user-1')

      expect(google.deleteEvent).not.toHaveBeenCalled()
    })

    it("supprime l'activité même si Google échoue", async () => {
      const { service, google } = await buildService({ scheduled_activities: [{ google_event_id: 'evt-1' }] })
      google.deleteEvent.mockRejectedValue(new Error('Service Unavailable'))

      await expect(service.delete('a1', 'user-1')).resolves.toEqual({ success: true })
    })

    it("renvoie 404 sans contacter Google quand l'activité n'existe pas", async () => {
      const { service, google } = await buildService({ scheduled_activities: [] })

      await expect(service.delete('a1', 'user-1')).rejects.toThrow(NotFoundException)
      expect(google.deleteEvent).not.toHaveBeenCalled()
    })
  })
})
