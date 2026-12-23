import type { Knex } from 'knex'

/**
 * Supprime le circuit « workout personnalisé » sans perdre l'historique.
 *
 * `personalized_workouts` porte aussi les séances de force reprises en septembre 2026
 * (20260922085553), et ses clés étrangères sont en CASCADE : effacer ses lignes effacerait
 * les séances liées. Chaque ligne devient donc un workout privé de son auteur, avec le même id,
 * ce qui permet de recopier directement les références des séances et du calendrier.
 *
 * Le down recrée la structure vide, mais ne reconvertit pas les données : elles restent dans
 * `workouts`, où les séances continuent de les trouver.
 */
export async function up(knex: Knex): Promise<void> {
  const converted = await knex.raw(`
    INSERT INTO workouts (
      id, name, description, workout_type, blocks, estimated_duration, intensity, difficulty,
      scaling_options, equipment_required, focus_areas, tags, coach_notes, ai_generated, ai_parameters,
      created_by_user_id, "isActive", "isFeatured", "isPublic", status, is_benchmark, created_at, updated_at
    )
    SELECT
      id,
      left(plan->>'name', 255),
      plan->>'description',
      left(plan->>'workout_type', 255),
      -- La page de détail attend toujours une liste de sections
      CASE WHEN jsonb_typeof(plan->'blocks'->'sections') = 'array' THEN plan->'blocks' ELSE '{"sections": []}'::jsonb END,
      CASE WHEN plan->>'estimated_duration' ~ '^[0-9]{1,5}$' THEN (plan->>'estimated_duration')::integer END,
      left(plan->>'intensity', 255),
      left(plan->>'difficulty', 255),
      nullif(plan->'scaling_options', 'null'::jsonb)::json,
      nullif(plan->'equipment_required', 'null'::jsonb)::json,
      nullif(plan->'focus_areas', 'null'::jsonb)::json,
      coalesce(nullif(plan->'tags', 'null'::jsonb), '[]'::jsonb)::json,
      plan->>'coach_notes',
      coalesce(plan->>'ai_generated', 'false') = 'true',
      params_json::json,
      user_id, true, false, false, 'published', false, created_at, updated_at
    FROM (
      SELECT *, CASE WHEN jsonb_typeof(plan_json) = 'string' THEN (plan_json #>> '{}')::jsonb ELSE plan_json END AS plan
      FROM personalized_workouts
    ) AS source
  `)

  // Une ligne qui aurait les deux références garde celle du catalogue
  for (const table of ['workout_sessions', 'user_workout_schedule']) {
    await knex(table)
      .whereNull('workout_id')
      .whereNotNull('personalized_workout_id')
      .update({ workout_id: knex.ref('personalized_workout_id') })
    await knex.schema.alterTable(table, t => t.dropColumn('personalized_workout_id'))
  }
  await knex.schema.dropTable('personalized_workouts')

  console.warn(`[workouts] ${converted.rowCount} workout(s) personnalisé(s) convertis en workouts privés`)
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.createTable('personalized_workouts', table => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'))
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE')
    table.uuid('base_id').nullable().references('id').inTable('workouts').onDelete('CASCADE')
    table.date('wod_date').notNullable()
    table.jsonb('plan_json').notNullable()
    table.jsonb('params_json').notNullable()
    table.index(['base_id'], 'idx_personalized_base')
    table.timestamps(true, true)
  })
  await knex.schema.alterTable('workout_sessions', table => {
    table.uuid('personalized_workout_id').nullable().references('id').inTable('personalized_workouts').onDelete('CASCADE')
    table.index(['personalized_workout_id'], 'idx_sessions_personalized_workout')
  })
  await knex.schema.alterTable('user_workout_schedule', table => {
    table.uuid('personalized_workout_id').nullable().references('id').inTable('personalized_workouts').onDelete('CASCADE')
  })
}
