import type { Knex } from 'knex'

const hyrox = "(type = 'hyrox' AND hyrox_format IS NOT NULL AND hyrox_format IN ('solo', 'duo'))"

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE race_preparations DROP CONSTRAINT race_preparations_check,
    ADD CONSTRAINT race_preparations_check CHECK (${hyrox} OR
      (type IN ('crossfit', '5k', '10k') AND hyrox_format IS NULL))`)
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE race_preparations DROP CONSTRAINT race_preparations_check,
    ADD CONSTRAINT race_preparations_check CHECK (${hyrox})`)
}
