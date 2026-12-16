'use client'

import { toLocalDateString } from '@/lib/date-only'
import { activitiesApi, UnifiedActivity, UnifiedActivityQueryParams } from '@/services/activities'
import { ApiError } from '@/services/apiClient'
import { scheduleApi, CreateScheduleDto } from '@/services/schedule'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

function getApiErrorMessage(error: ApiError): unknown {
  try {
    const body: unknown = JSON.parse(error.message)
    if (body && typeof body === 'object' && 'message' in body) return body.message
  } catch (parseError) {
    if (!(parseError instanceof SyntaxError)) throw parseError
  }
}

export function useWorkoutSchedule(params?: UnifiedActivityQueryParams) {
  const [schedules, setSchedules] = useState<UnifiedActivity[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const mountedRef = useRef(true)
  const pendingMoves = useRef(new Set<string>())

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Dépendances primitives : un nouvel objet `params` à chaque rendu ne relance pas le fetch
  const { start_date, end_date, status, module: activityModule, include_race_programs } = params ?? {}

  const fetchSchedules = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const filters = { start_date, end_date, status, module: activityModule }
      const data = await activitiesApi.getUnified({ ...filters, include_race_programs }).catch((error: unknown) => {
        if (include_race_programs === undefined || !(error instanceof ApiError) || error.status !== 400) throw error
        const messages = getApiErrorMessage(error)
        if (!Array.isArray(messages) || !messages.includes('property include_race_programs should not exist')) throw error
        return activitiesApi.getUnified(filters)
      })
      if (!mountedRef.current) return
      setSchedules(data)
    } catch (err) {
      if (!mountedRef.current) return
      setError(err as Error)
      console.error('Error fetching activities:', err)
      setSchedules([])
      toast.error('Impossible de charger le calendrier', { id: 'calendar-load-error' })
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [start_date, end_date, status, activityModule, include_race_programs])

  useEffect(() => {
    fetchSchedules()
  }, [fetchSchedules])

  // --- CrossFit CRUD (user_workout_schedule) ---

  const createSchedule = async (data: CreateScheduleDto) => {
    try {
      const newSchedule = await scheduleApi.create(data)
      await fetchSchedules()
      toast.success('Workout planifié avec succès')
      return newSchedule
    } catch (err) {
      const error = err as { message?: string }
      toast.error(error.message || 'Erreur lors de la planification')
      throw err
    }
  }

  const moveSchedule = useCallback(async (id: string, source: UnifiedActivity['_source'], date: string) => {
    const key = `${source}:${id}`
    if (pendingMoves.current.has(key)) return false
    pendingMoves.current.add(key)
    try {
      const api = source === 'scheduled_activities' ? activitiesApi : scheduleApi
      const updated = await api.update(id, { scheduled_date: date })
      if (mountedRef.current) {
        setSchedules(previous => previous.map(activity =>
          activity.id === id && activity._source === source
            ? { ...activity, scheduled_date: date, status: updated.status }
            : activity
        ))
        toast.success('Séance déplacée')
      }
      return true
    } catch (err) {
      if (mountedRef.current) {
        const message = err instanceof ApiError && err.status === 409 ? getApiErrorMessage(err) : undefined
        toast.error(typeof message === 'string' ? message : 'Impossible de déplacer la séance')
      }
      return false
    } finally {
      pendingMoves.current.delete(key)
    }
  }, [])

  const deleteSchedule = async (id: string) => {
    try {
      const activity = schedules.find((s) => s.id === id)
      if (activity?._source === 'scheduled_activities') {
        await activitiesApi.delete(id)
      } else {
        await scheduleApi.delete(id)
      }
      setSchedules((prev) => prev.filter((s) => s.id !== id))
      toast.success('Planification supprimée')
    } catch (err) {
      toast.error('Erreur lors de la suppression')
      throw err
    }
  }

  const markAsCompleted = async (id: string, sessionId?: string) => {
    try {
      const activity = schedules.find((s) => s.id === id)
      if (activity?._source === 'scheduled_activities') {
        const updated = await activitiesApi.markAsCompleted(id)
        setSchedules((prev) => prev.map((s) => (s.id === id ? { ...updated, race_programs: s.race_programs } : s)))
      } else {
        await scheduleApi.markAsCompleted(id, sessionId)
        await fetchSchedules()
      }
      toast.success('Activité marquée comme complétée')
    } catch (err) {
      toast.error('Erreur lors de la mise à jour')
      throw err
    }
  }

  const markAsSkipped = async (id: string) => {
    try {
      const activity = schedules.find((s) => s.id === id)
      if (activity?._source === 'scheduled_activities') {
        const updated = await activitiesApi.markAsSkipped(id)
        setSchedules((prev) => prev.map((s) => (s.id === id ? { ...updated, race_programs: s.race_programs } : s)))
      } else {
        await scheduleApi.markAsSkipped(id)
        await fetchSchedules()
      }
      toast.success('Activité marquée comme sautée')
    } catch (err) {
      toast.error('Erreur lors de la mise à jour')
      throw err
    }
  }

  const getScheduleForDate = (date: Date): UnifiedActivity | null => {
    const dateStr = toLocalDateString(date)
    return schedules.find((s) => s.scheduled_date === dateStr) || null
  }

  return {
    schedules,
    loading,
    error,
    count: schedules.length,
    refetch: fetchSchedules,
    createSchedule,
    moveSchedule,
    deleteSchedule,
    markAsCompleted,
    markAsSkipped,
    getScheduleForDate,
  }
}
