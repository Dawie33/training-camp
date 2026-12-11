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
  await knex.raw('DROP INDEX scheduled_activities_user_date_type_unique')
  await knex.raw(`
    CREATE UNIQUE INDEX scheduled_activities_user_date_type_unique
    ON scheduled_activities (user_id, scheduled_date, activity_type)
  `)
  await knex.schema.alterTable('scheduled_activities', table => table.dropColumn('from_race_cycle'))
}
