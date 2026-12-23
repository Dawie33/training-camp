'use client'

import { FormEvent } from 'react'
import { WorkoutList } from './WorkoutList'
import { WorkoutFilterPanel } from '../WorkoutFilterPanel'
import { useWorkoutLibrary } from './useWorkoutLibrary'

type LibraryHook = ReturnType<typeof useWorkoutLibrary>

interface CrossfitTabProps {
  library: LibraryHook
  selectedWorkoutId: string
  onSelectWorkout: (id: string) => void
  notes: string
  onNotesChange: (value: string) => void
  submitting: boolean
  onSubmit: (e: FormEvent) => void
  onCancel: () => void
}

export function CrossfitTab({
  library,
  selectedWorkoutId,
  onSelectWorkout,
  notes,
  onNotesChange,
  submitting,
  onSubmit,
  onCancel,
}: CrossfitTabProps) {
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 flex-1 overflow-hidden min-h-0">
      <WorkoutFilterPanel
        searchQuery={library.searchQuery}
        onSearchChange={library.setSearchQuery}
        selectedType={library.selectedType}
        onTypeChange={library.setSelectedType}
        selectedDifficulty={library.selectedDifficulty}
        onDifficultyChange={library.setSelectedDifficulty}
        showFilters={library.showFilters}
        onToggleFilters={() => library.setShowFilters(f => !f)}
        totalCount={library.totalCount}
      />
      <WorkoutList
        workouts={library.workouts}
        selectedId={selectedWorkoutId}
        onSelect={onSelectWorkout}
        loading={library.loading}
        hasMore={library.hasMore}
        onLoadMore={library.loadMore}
      />

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Notes (optionnel)</label>
        <textarea
          placeholder="Ajouter des notes..."
          value={notes}
          onChange={e => onNotesChange(e.target.value)}
          rows={2}
          className="w-full px-3 py-2 bg-card border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
        />
      </div>
      <div className="flex justify-end gap-2 pt-1 border-t border-border">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="px-4 py-2 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={!selectedWorkoutId || submitting}
          className={`px-5 py-2 rounded-md text-sm font-semibold transition-all ${!selectedWorkoutId || submitting ? 'bg-muted text-muted-foreground cursor-not-allowed' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`}
        >
          {submitting ? 'Planification...' : 'Planifier'}
        </button>
      </div>
    </form>
  )
}
