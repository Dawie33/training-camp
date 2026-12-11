import type { Knex } from 'knex'

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('race_preparation_sessions', table => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'))
    table.uuid('preparation_id').notNullable().references('id').inTable('race_preparations').onDelete('CASCADE')
    table.uuid('scheduled_activity_id').references('id').inTable('scheduled_activities').onDelete('CASCADE')
    table.uuid('workout_schedule_id').references('id').inTable('user_workout_schedule').onDelete('CASCADE')
    table.check('num_nonnulls(scheduled_activity_id, workout_schedule_id) = 1')
    table.unique(['preparation_id', 'scheduled_activity_id'])
    table.unique(['preparation_id', 'workout_schedule_id'])
  })
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('race_preparation_sessions')
}
