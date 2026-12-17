'use client'

import type { Workouts } from '@/domain/entities/workout'
import { workoutsService } from '@/services'
import type { UnifiedActivity } from '@/services/activities'
import { activitiesApi } from '@/services/activities'
import { googleCalendarApi } from '@/services/google-calendar'
import { scheduleApi } from '@/services/schedule'
import { createViewDay, createViewMonthGrid, createViewWeek } from '@schedule-x/calendar'
import { createDragAndDropPlugin } from '@schedule-x/drag-and-drop'
import { createEventsServicePlugin } from '@schedule-x/events-service'
import { useCalendarApp } from '@schedule-x/react'
import { format } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CustomEventContent } from '../_components/CalendarEventContent'
import { useWorkoutSchedule } from './useWorkoutSchedule'

const MODULE_COLORS: Record<string, string> = {
  crossfit: '',
  wod: '',
  conditioning: 'conditioning',
  skill: 'skill',
}

function parseCalendarDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  try {
    return Temporal.PlainDate.from(value)
  } catch (error) {
    if (error instanceof RangeError) return undefined
    throw error
  }
}

export function useCalendarPage(initialDate: string | null) {
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedDate, setSelectedDate] = useState<Date>(new Date())
  const [dateActionOpen, setDateActionOpen] = useState(false)
  const [parseBoxWodOpen, setParseBoxWodOpen] = useState(false)
  const [parseBoxWodMode, setParseBoxWodMode] = useState<'instagram' | 'search'>('instagram')
  const [weeklyPlannerOpen, setWeeklyPlannerOpen] = useState(false)
  const [scheduleSkillOpen, setScheduleSkillOpen] = useState(false)
  const [googleAvailable, setGoogleAvailable] = useState(false)
  const [googleConnected, setGoogleConnected] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [printWorkoutData, setPrintWorkoutData] = useState<Workouts | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<Record<string, unknown> | null>(null)
  const [eventsService] = useState(() => createEventsServicePlugin())

  const { schedules, loading, createSchedule, refetch, moveSchedule, deleteSchedule, markAsCompleted, markAsSkipped } =
    useWorkoutSchedule({ include_race_programs: true })

  // Google Calendar status + OAuth callback
  useEffect(() => {
    googleCalendarApi
      .getStatus()
      .then(({ available, connected }) => {
        setGoogleAvailable(available)
        setGoogleConnected(connected)
      })
      .catch(() => { })

    const url = new URL(window.location.href)
    const params = url.searchParams
    const googleConnected = params.get('google_connected')
    if (googleConnected === 'true') {
      setGoogleConnected(true)
      toast.success('Google Calendar connecté !')
    } else if (googleConnected === 'false') {
      // Refus chez Google, lien expiré ou erreur : le backend redirige ici dans tous les cas
      toast.error('La connexion à Google Calendar a été annulée ou a échoué. Réessayez.')
    }
    if (params.has('google_connected')) {
      params.delete('google_connected')
      window.history.replaceState({}, '', url)
    }
  }, [])

  const handleGoogleConnect = async () => {
    setGoogleLoading(true)
    try {
      const url = await googleCalendarApi.getAuthUrl()
      window.location.href = url
    } catch {
      toast.error('Erreur lors de la connexion à Google Calendar')
      setGoogleLoading(false)
    }
  }

  const handleGoogleDisconnect = async () => {
    setGoogleLoading(true)
    try {
      await googleCalendarApi.disconnect()
      setGoogleConnected(false)
      toast.success('Google Calendar déconnecté')
    } catch {
      toast.error('Erreur lors de la déconnexion')
    } finally {
      setGoogleLoading(false)
    }
  }

  const mapSchedulesToEvents = useCallback((scheduleList: UnifiedActivity[]) => {
    return scheduleList.map((schedule) => {
      const date = Temporal.PlainDate.from(schedule.scheduled_date)

      return {
        id: schedule.id,
        title: schedule.title,
        notes: schedule.notes,
        start: date,
        end: date,
        status: schedule.status,
        scheduled_date: schedule.scheduled_date,
        module: schedule.module,
        moduleColor: MODULE_COLORS[schedule.module] || '',
        location: schedule.location,
        session_type: schedule.session_type,
        workout_type: schedule.workout_type,
        difficulty: schedule.difficulty,
        duration: schedule.estimated_duration,
        workout_id: schedule.workout_id,
        personalized_workout_id: schedule.personalized_workout_id,
        activity_type: schedule.activity_type,
        activity_id: schedule.activity_id,
        session_data: schedule.session_data,
        _source: schedule._source,
        race_programs: schedule.race_programs,
        ...(schedule.status === 'completed' && { _options: { disableDND: true } }),
        skill_program_id: schedule.skill_program_id,
        skill_step_title: schedule.skill_step_title,
        skill_progress: schedule.skill_progress,
        _onMove: schedule.status !== 'completed' ? async (date: string) => {
          if (date === schedule.scheduled_date) return
          if (await moveSchedule(schedule.id, schedule._source, date)) setSelectedEvent(null)
        } : undefined,
        _onComplete: () => { markAsCompleted(schedule.id); setSelectedEvent(null) },
        _onSkip: () => { markAsSkipped(schedule.id); setSelectedEvent(null) },
        _onDelete: () => {
          if (confirm('Voulez-vous vraiment supprimer cette planification ?')) {
            deleteSchedule(schedule.id)
            setSelectedEvent(null)
          }
        },
        _onPrint: schedule.workout_id ? () => {
          setSelectedEvent(null)
          workoutsService.getById(schedule.workout_id!).then((w) => {
            setPrintWorkoutData(w)
            setTimeout(() => window.print(), 100)
          }).catch(() => toast.error('Impossible de charger le workout'))
        } : undefined,
      }
    })
  }, [markAsCompleted, markAsSkipped, deleteSchedule, moveSchedule])

  const calendar = useCalendarApp({
    locale: 'fr-FR',
    isDark: false,
    selectedDate: parseCalendarDate(initialDate),
    defaultView: createViewMonthGrid().name,
    views: [createViewDay(), createViewWeek(), createViewMonthGrid()],
    events: [],
    plugins: [eventsService, createDragAndDropPlugin()],
    callbacks: {
      onEventClick: (calendarEvent: Record<string, unknown>) => {
        setSelectedEvent(calendarEvent)
      },
      onClickDate: (date: Temporal.PlainDate) => {
        const d = new Date(date.year, date.month - 1, date.day)
        setSelectedDate(d)
        setDateActionOpen(true)
      },
      onClickDateTime: (dateTime: Temporal.ZonedDateTime) => {
        const d = new Date(dateTime.year, dateTime.month - 1, dateTime.day)
        setSelectedDate(d)
        setDateActionOpen(true)
      },
      onBeforeEventUpdateAsync: (previous, next) => {
        const source = previous._source
        if (source !== 'scheduled_activities' && source !== 'workout_schedule') {
          toast.error('Impossible de déplacer ce créneau')
          return Promise.resolve(false)
        }
        const date = 'toPlainDate' in next.start ? next.start.toPlainDate().toString() : next.start.toString()
        if (previous.status === 'completed' || previous.scheduled_date === date) return Promise.resolve(false)
        return moveSchedule(String(previous.id), source, date)
      },
    },
  })

  // Sync schedules → calendar events
  useEffect(() => {
    if (!loading) {
      eventsService.set(mapSchedulesToEvents(schedules))
    }
  }, [schedules, loading, mapSchedulesToEvents, eventsService])

  const handleScheduleWorkout = async (
    payload: { workout_id?: string; personalized_workout_id?: string },
    notes?: string,
    location?: 'home' | 'box'
  ) => {
    await createSchedule({
      ...payload,
      scheduled_date: format(selectedDate, 'yyyy-MM-dd'),
      notes,
      location,
    })
  }

  const handleMarkBoxDay = async () => {
    const date = format(selectedDate, 'yyyy-MM-dd')
    try {
      const schedule = await scheduleApi.createBoxSession(date)
      // Ajouter manuellement dans la liste locale
      refetch()
      toast.success(`Jour Box marqué pour le ${format(selectedDate, 'dd/MM/yyyy')}`)
      return schedule
    } catch {
      toast.error('Impossible de marquer ce jour box (déjà occupé ?)')
    }
  }

  const handleMarkRestDay = async () => {
    try {
      await scheduleApi.createRestDay(format(selectedDate, 'yyyy-MM-dd'))
      refetch()
      toast.success(`Repos marqué pour le ${format(selectedDate, 'dd/MM/yyyy')}`)
    } catch {
      toast.error('Impossible de marquer ce jour de repos (déjà occupé ?)')
    }
  }

  const handleScheduleSkill = async (skillProgramId: string, notes?: string, location?: 'home' | 'box') => {
    try {
      await activitiesApi.create({
        activity_type: 'skill',
        activity_id: skillProgramId,
        scheduled_date: format(selectedDate, 'yyyy-MM-dd'),
        notes,
        location,
      })
      await refetch()
      toast.success(`Skill planifié pour le ${format(selectedDate, 'dd/MM/yyyy')}`)
    } catch (err) {
      const error = err as { message?: string }
      toast.error(error.message || 'Impossible de planifier ce skill (jour déjà occupé ?)')
      throw err
    }
  }

  const customComponents = useMemo(() => ({
    monthGridEvent: CustomEventContent,
    dateGridEvent: CustomEventContent,
    timeGridEvent: CustomEventContent,
  }), [])

  return {
    // Modal state
    modalOpen, setModalOpen,
    selectedDate, setSelectedDate,
    dateActionOpen, setDateActionOpen,
    parseBoxWodOpen, setParseBoxWodOpen, parseBoxWodMode, setParseBoxWodMode,
    weeklyPlannerOpen, setWeeklyPlannerOpen,
    scheduleSkillOpen, setScheduleSkillOpen,
    // Google
    googleAvailable, googleConnected, googleLoading,
    handleGoogleConnect, handleGoogleDisconnect,
    // Print
    printWorkoutData,
    // Calendar
    loading,
    calendar, customComponents,
    selectedEvent, setSelectedEvent,
    // Actions
    handleScheduleWorkout,
    handleMarkBoxDay,
    handleMarkRestDay,
    handleScheduleSkill,
    refetch,
  }
}
