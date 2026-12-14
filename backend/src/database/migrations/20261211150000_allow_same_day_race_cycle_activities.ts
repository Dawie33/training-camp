import type { Knex } from 'knex'

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('scheduled_activities', table => {
    table.boolean('from_race_cycle').notNullable().defaultTo(false)
  })
  await knex.raw('DROP INDEX scheduled_activities_user_date_type_unique')
  await knex.raw(`
    CREATE UNIQUE INDEX scheduled_activities_user_date_type_unique
    ON scheduled_activities (user_id, scheduled_date, activity_type)
    WHERE NOT from_race_cycle
  `)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('LOCK TABLE scheduled_activities IN ACCESS EXCLUSIVE MODE')
  const duplicate = await knex('scheduled_activities')
    .select('user_id')
    .groupBy('user_id', 'scheduled_date', 'activity_type')
    .havingRaw('count(*) > 1')
    .first()
  if (duplicate) {
    throw new Error(
      'Rollback RaceKit impossible : plusieurs activités du même type existent le même jour pour un utilisateur. ' +
        'Conservez les données et déployez un correctif en avant.'
    )
  }
  await knex.raw('DROP INDEX scheduled_activities_user_date_type_unique')
  await knex.raw(`
    CREATE UNIQUE INDEX scheduled_activities_user_date_type_unique
    ON scheduled_activities (user_id, scheduled_date, activity_type)
  `)
  await knex.schema.alterTable('scheduled_activities', table => table.dropColumn('from_race_cycle'))
}
