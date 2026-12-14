import type { Knex } from 'knex'

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('race_preparation_sessions', table => table.jsonb('program'))
  await knex.schema.alterTable('scheduled_activities', table => {
    table.string('title', 80)
    table.integer('estimated_duration')
  })
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('scheduled_activities', table => table.dropColumns('title', 'estimated_duration'))
  await knex.schema.alterTable('race_preparation_sessions', table => table.dropColumn('program'))
}
