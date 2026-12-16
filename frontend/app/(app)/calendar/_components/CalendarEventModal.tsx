import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { RaceProgramReference } from '@/services/activities'
import { CalendarDays, Check, ExternalLink, FileDown, SkipForward, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CalendarRaceProgram } from './CalendarRaceProgram'
import { statusColors } from './calendar-event-styles'

export function CustomEventModal({ calendarEvent }: { calendarEvent: Record<string, unknown> }) {
  const status = (calendarEvent.status as string) || 'scheduled'
  const module = (calendarEvent.module as string) || 'crossfit'
  const colors = statusColors[status] || statusColors.scheduled
  const onComplete = calendarEvent._onComplete as (() => void) | undefined
  const onSkip = calendarEvent._onSkip as (() => void) | undefined
  const onDelete = calendarEvent._onDelete as (() => void) | undefined
  const onPrint = calendarEvent._onPrint as (() => void) | undefined
  const onMove = calendarEvent._onMove as ((date: string) => Promise<void>) | undefined
  const [moveOpen, setMoveOpen] = useState(false)
  const [moving, setMoving] = useState(false)
  const [date, setDate] = useState(String(calendarEvent.scheduled_date))
  const dateInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (moveOpen) dateInput.current?.focus()
  }, [moveOpen])
  const isSkill = module === 'skill'
  // Un jour de repos ne se logge pas et ne se « saute » pas : on peut seulement le supprimer
  const isRestDay = calendarEvent.session_type === 'rest'
  const skillStepTitle = calendarEvent.skill_step_title as string | undefined
  const skillProgress = calendarEvent.skill_progress as number | undefined
  const skillProgramId = calendarEvent.skill_program_id as string | undefined
  const racePrograms = calendarEvent.race_programs as RaceProgramReference[] | undefined

  // Thème Clay (calendrier en style Clay éditorial)
  const clay = true
  const c = {
    root: 'bg-card rounded-md',
    title: 'text-foreground',
    label: 'text-muted-foreground',
    value: 'text-foreground',
    border: 'border-border',
    pill: `${colors.bg} ${colors.text}`,
    complete: 'bg-emerald-600/10 text-emerald-700 border border-emerald-600/30 hover:bg-emerald-600/20',
    skip: 'bg-muted text-muted-foreground border border-border hover:bg-muted/70',
    delete: 'bg-red-600/10 text-red-700 border border-red-600/30 hover:bg-red-600/20 ml-auto',
  }

  return (
    <div className={`p-4 min-w-[280px] ${c.root}`}>
      {/* Header */}
      <div className="flex items-start gap-3 mb-4">
        <div className={`w-3 h-3 rounded-full mt-1 flex-shrink-0 ${colors.dot}`} />
        <div className="flex-1 min-w-0">
          <h3 className={`text-base font-semibold truncate ${clay ? 'font-display' : ''} ${c.title}`}>
            {calendarEvent.title as string}
          </h3>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className={`text-xs px-2 py-0.5 rounded-full capitalize ${c.pill}`}>
              {status === 'scheduled' ? 'Programmé' : status === 'completed' ? 'Complété' : status === 'skipped' ? 'Sauté' : 'Replanifié'}
            </span>
          </div>
        </div>
      </div>

      {/* Details */}
      <div className="space-y-2 mb-4">
        {typeof calendarEvent.notes === 'string' && calendarEvent.notes && (
          <p className="whitespace-pre-wrap text-sm">{calendarEvent.notes}</p>
        )}
        {!!calendarEvent.workout_type && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Type:</span>
            <span className="text-foreground capitalize">{(calendarEvent.workout_type as string).replace(/_/g, ' ')}</span>
          </div>
        )}
        {!!calendarEvent.difficulty && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Difficulté:</span>
            <span className="text-foreground capitalize">{calendarEvent.difficulty as string}</span>
          </div>
        )}
        {!!calendarEvent.duration && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Durée:</span>
            <span className="text-foreground">{calendarEvent.duration as number} min</span>
          </div>
        )}
        {onMove && moveOpen && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={async event => {
            event.preventDefault()
            setMoving(true)
            try {
              await onMove(date)
            } finally {
              setMoving(false)
            }
          }}>
            <label className="grid gap-1 text-sm">
              Nouvelle date
              <Input ref={dateInput} type="date" required value={date} onChange={event => setDate(event.target.value)} />
            </label>
            <Button size="sm" type="submit" disabled={moving || !date || date === calendarEvent.scheduled_date}>
              {moving ? 'Déplacement…' : 'Enregistrer la date'}
            </Button>
          </form>
        )}
        {/* Détails spécifiques Skill */}
        {isSkill && skillStepTitle && (
          <div className="flex items-start gap-2 text-sm">
            <span className={`shrink-0 ${c.label}`}>Étape en cours:</span>
            <span className={c.value}>{skillStepTitle}</span>
          </div>
        )}
        {isSkill && typeof skillProgress === 'number' && (
          <div className="flex items-center gap-2 text-sm">
            <span className={c.label}>Progression:</span>
            <span className={clay ? 'text-primary font-medium' : 'text-foreground'}>{skillProgress}%</span>
          </div>
        )}
      </div>

      {!!racePrograms?.length && (
        <div className="mb-4 space-y-3">
          {racePrograms.map(reference => (
            <CalendarRaceProgram key={reference.link_id} reference={reference} showPreparationName={racePrograms.length > 1} />
          ))}
        </div>
      )}

      {/* Actions */}
      <div className={`flex flex-wrap gap-2 pt-3 border-t ${c.border}`}>
        {onMove && (
          <Button size="sm" type="button" variant="outline" aria-expanded={moveOpen} onClick={() => setMoveOpen(!moveOpen)}>
            <CalendarDays className="mr-1 size-3.5" />
            Déplacer
          </Button>
        )}
        {status === 'scheduled' && !isRestDay && (
          <>
            {isSkill && skillProgramId && (
              <Button
                size="sm"
                asChild
                className={c.complete}
              >
                <a href={`/skills/${skillProgramId}?logDate=${encodeURIComponent(String(calendarEvent.scheduled_date))}`}>
                  <Check className="w-3.5 h-3.5 mr-1" />
                  Logger la séance
                </a>
              </Button>
            )}
            {isSkill && !calendarEvent.activity_id && onComplete && (
              <Button size="sm" onClick={onComplete} className={c.complete}>
                <Check className="w-3.5 h-3.5 mr-1" />
                Terminer
              </Button>
            )}
            {onSkip && (
              <Button
                size="sm"
                onClick={onSkip}
                className={c.skip}
              >
                <SkipForward className="w-3.5 h-3.5 mr-1" />
                Sauté
              </Button>
            )}
            {!isSkill && (
              <Button
                size="sm"
                asChild
                className={c.complete}
              >
                <a
                  href={`/crossfit/log-workout?${calendarEvent._source === 'scheduled_activities' ? 'scheduledActivityId' : 'scheduleId'}=${calendarEvent.id as string}${
                    calendarEvent.workout_id ? `&workoutId=${calendarEvent.workout_id as string}` : ''
                  }${
                    calendarEvent.personalized_workout_id ? `&personalizedWorkoutId=${calendarEvent.personalized_workout_id as string}` : ''
                  }`}
                >
                  <Check className="w-3.5 h-3.5 mr-1" />
                  Logger le workout
                </a>
              </Button>
            )}
          </>
        )}
        {isSkill && (
          <Button
            size="sm"
            asChild
            className="bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20"
          >
            <a href={skillProgramId ? `/skills/${skillProgramId}` : '/skills'}>
              <ExternalLink className="w-3.5 h-3.5 mr-1" />
              Voir dans Progressions
            </a>
          </Button>
        )}
        {!!(calendarEvent.workout_id || calendarEvent.personalized_workout_id) && (
          <Button
            size="sm"
            asChild
          >
            <a href={calendarEvent.workout_id ? `/workout/${calendarEvent.workout_id as string}` : `/personalized-workout/${calendarEvent.personalized_workout_id as string}`}>
              <ExternalLink className="w-3.5 h-3.5 mr-1" />
              Voir
            </a>
          </Button>
        )}
        {!!calendarEvent.workout_id && onPrint && (
          <Button
            size="sm"
            variant="outline"
            onClick={onPrint}
            className="border-border text-muted-foreground hover:text-foreground"
          >
            <FileDown className="w-3.5 h-3.5 mr-1" />
            PDF
          </Button>
        )}
        {onDelete && (
          <Button
            size="sm"
            onClick={onDelete}
            className={c.delete}
          >
            <Trash2 className="w-3.5 h-3.5 mr-1" />
            Supprimer
          </Button>
        )}
      </div>
    </div>
  )
}
