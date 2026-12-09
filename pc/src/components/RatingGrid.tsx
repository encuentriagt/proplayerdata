import { RATING_ATTRS, type RatingCode } from '../lib/ratings'

/**
 * Evaluación del coach (1–10) de un jugador: Técnico, Táctico, Físico, Psicológico y Socioafectivo.
 * Se usa en la ficha del partido y en la evaluación del entreno. En celular, 3 + 2 columnas.
 */
export function RatingGrid({ label, playerName, value, onRate, disabled, className = '' }: {
  label: string; playerName: string; value: Partial<Record<RatingCode, number | null>> | undefined
  onRate: (code: RatingCode, v: number | null) => void; disabled?: boolean; className?: string
}) {
  return (
    <div role="group" aria-label={label} className={`grid w-full grid-cols-3 gap-1.5 sm:grid-cols-5 ${className}`}>
      {RATING_ATTRS.map((a) => (
        <label key={a.code} className="flex min-w-0 flex-col gap-0.5 text-[11px] font-semibold text-muted">
          <span className="break-words">{a.name}</span>
          <select className="input min-h-10 px-2 text-sm text-ink" aria-label={`${a.name} de ${playerName}`} disabled={disabled}
            value={value?.[a.code] ?? ''} onChange={(e) => onRate(a.code, e.target.value ? Number(e.target.value) : null)}>
            <option value="">—</option>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      ))}
    </div>
  )
}
