import type { Knex } from 'knex'

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('race_preparations', table => {
    table.boolean('cycle_published').notNullable().defaultTo(false)
  })
  await knex.raw(`
    UPDATE race_preparations p SET cycle_published = true
    WHERE EXISTS (
      SELECT 1 FROM race_preparation_sessions r
      LEFT JOIN scheduled_activities a ON a.id = r.scheduled_activity_id
      WHERE r.preparation_id = p.id AND (r.program IS NOT NULL OR a.from_race_cycle)
    )
  `)
  await knex.schema.alterTable('workout_sessions', table => {
    table.uuid('scheduled_activity_id').unique().references('scheduled_activities.id').onDelete('SET NULL')
  })
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('workout_sessions', table => table.dropColumn('scheduled_activity_id'))
  await knex.schema.alterTable('race_preparations', table => table.dropColumn('cycle_published'))
}
