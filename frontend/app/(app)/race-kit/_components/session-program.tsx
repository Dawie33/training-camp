import type { ReactNode } from 'react'
import type { RaceSessionDetails } from '@/services/race-preparations'

export function SessionProgram({ details, children }: { details: RaceSessionDetails; children?: ReactNode }) {
  return (
    <div className="space-y-5 break-words border-t pt-4 text-sm leading-relaxed">
      <p className="text-muted-foreground">{details.intention}</p>
      <dl className="space-y-3 rounded-lg bg-muted/50 p-3">
        <div><dt className="font-semibold">Effort cible</dt><dd>{details.effort}</dd></div>
        <div><dt className="font-semibold">Récupération</dt><dd>{details.recovery}</dd></div>
      </dl>
      <div>
        <p className="mb-2 font-semibold">Déroulé</p>
        <ol className="space-y-3">
          {details.blocks.map((block, index) => {
            const parts = /^([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ ’'-]{0,30})\s*:\s*([\s\S]+)$/.exec(block)
            return (
              <li key={index} className="flex items-start gap-3">
                <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 font-medium text-primary">{index + 1}</span>
                <div className="min-w-0">
                  {parts && <p className="font-semibold">{parts[1]}</p>}
                  <p className="whitespace-pre-line">{parts ? parts[2] : block}</p>
                </div>
              </li>
            )
          })}
        </ol>
      </div>
      {!!details.movementTips?.length && (
        <div>
          <p className="font-semibold">Conseils par mouvement</p>
          <dl className="mt-2 space-y-3 border-l-2 border-primary/20 pl-3">
            {details.movementTips.map(({ movement, tip }, index) => (
              <div key={index}><dt className="font-medium">{movement}</dt><dd>{tip}</dd></div>
            ))}
          </dl>
        </div>
      )}
      <dl className="space-y-3 border-t pt-4">
        <div><dt className="font-semibold">Variante</dt><dd>{details.alternative}</dd></div>
        <div><dt className="font-semibold">À noter</dt><dd>{details.tracking}</dd></div>
      </dl>
      {children}
    </div>
  )
}
