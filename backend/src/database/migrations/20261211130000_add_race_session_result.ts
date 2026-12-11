import type { Knex } from 'knex'

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('race_preparation_sessions', table => {
    table.string('actual', 1000)
    table.string('feeling', 1000)
  })
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('race_preparation_sessions', table => table.dropColumns('actual', 'feeling'))
}
