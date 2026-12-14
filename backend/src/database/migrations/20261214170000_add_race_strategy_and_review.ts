import type { Knex } from 'knex'

export async function up(knex: Knex) {
  await knex.schema.alterTable('race_preparations', table => {
    table.jsonb('strategy')
    table.jsonb('review')
  })
}

export async function down(knex: Knex) {
  await knex.schema.alterTable('race_preparations', table => {
    table.dropColumns('strategy', 'review')
  })
}
