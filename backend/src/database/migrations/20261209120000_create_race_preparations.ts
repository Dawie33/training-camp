import type { Knex } from 'knex'

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('race_preparations', table => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'))
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE')
    table.string('name', 120).notNullable()
    table.string('type', 20).notNullable()
    table.date('competition_date').notNullable()
    table.string('objective', 2000).notNullable()
    table.string('hyrox_format', 10)
    table.check("type = 'hyrox' AND hyrox_format IS NOT NULL AND hyrox_format IN ('solo', 'duo')")
    table.index(['user_id', 'competition_date'])
  })
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('race_preparations')
}
