import { ConflictException } from '@nestjs/common'
import type { Knex } from 'knex'
import { toDateOnly } from '../common/utils/date-only'

// Le créneau doit être verrouillé dans trx avant la lecture : attachSlot prend un FOR SHARE sur la même ligne.
export async function assertBeforeLinkedCompetitions(
  trx: Knex.Transaction,
  userId: string,
  linkColumn: 'scheduled_activity_id' | 'workout_schedule_id',
  activityId: string,
  date: string
) {
  const competition = await trx('race_preparation_sessions as links')
    .join('race_preparations as prep', 'prep.id', 'links.preparation_id')
    .where(`links.${linkColumn}`, activityId)
    .where({ 'prep.user_id': userId, 'prep.cycle_published': true })
    .where('prep.competition_date', '<=', toDateOnly(date))
    .first('prep.id')

  if (competition) {
    throw new ConflictException('La séance doit rester avant le jour de la compétition')
  }
}
