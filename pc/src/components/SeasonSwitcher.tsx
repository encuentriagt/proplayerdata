import { useEffect, useRef, useState } from 'react'
import { CalendarRange, Check, ChevronDown } from 'lucide-react'
import { useSport } from '../lib/sport'
import { seasonStatus, seasonTitle } from '../lib/seasons'
import type { Season } from '../lib/types'

/**
 * Temporada que se está viendo: la actual (con la marca «Actual») y las pasadas en las que el miembro tiene equipos.
 * Al elegir una pasada, partidos, entrenos, calendario y equipos muestran los de esa temporada.
 */
export function SeasonSwitcher({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  const { seasons, season, selectSeason } = useSport()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])

  if (!season) return null
  const lg = size === 'lg'
  const many = seasons.length > 1
  const face = (
    <>
      <CalendarRange className={lg ? 'size-5' : 'size-4'} aria-hidden />
      <span className={`font-semibold ${lg ? 'text-base' : 'text-sm'}`}>{seasonTitle(season)}</span>
      <SeasonTag s={season} />
      {many && <ChevronDown className="size-4 text-muted" aria-hidden />}
    </>
  )
  const box = `inline-flex shrink-0 items-center gap-2 rounded-full border bg-surface text-ink ${season.is_current ? 'border-line' : 'border-ppd-star'} ${lg ? 'min-h-12 px-4' : 'min-h-9 px-3'}`
  const label = `Temporada: ${season.name} (${tagText(season).toLowerCase()})`

  if (!many) return <div className={box} aria-label={label}>{face}</div>

  return (
    <div ref={ref} className="relative">
      <button type="button" className={`${box} hover:ring-org/50`} aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${label}. Cambiar temporada`} onClick={() => setOpen((o) => !o)}>
        {face}
      </button>
      {open && (
        <ul role="listbox" aria-label="Elegir temporada" className="absolute right-0 z-30 mt-2 max-h-80 w-max min-w-56 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl bg-white py-1 shadow-lg ring-1 ring-black/10">
          {seasons.map((s) => (
            <li key={s.id} role="option" aria-selected={s.id === season.id}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 px-4 text-left hover:bg-black/5"
                onClick={() => { selectSeason(s.id); setOpen(false) }}>
                <span className="flex-1 font-semibold">{seasonTitle(s)}</span>
                <SeasonTag s={s} />
                {s.id === season.id ? <Check className="size-5 text-org-accent" aria-hidden /> : <span className="size-5" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Actual (la marcada en Administración) · si no: En curso / Próxima / Pasada según sus fechas. */
function tagText(s: Season): string {
  if (s.is_current) return 'Actual'
  const st = seasonStatus(s)
  return st === 'in_progress' ? 'En curso' : st === 'upcoming' ? 'Próxima' : 'Pasada'
}

function SeasonTag({ s }: { s: Season }) {
  const t = tagText(s)
  if (t === 'Actual') return <span className="chip bg-ok-bg px-2 py-0.5 text-[11px] text-ok"><span className="mr-1 inline-block size-1.5 rounded-full bg-ok align-middle" aria-hidden />Actual</span>
  return <span className={`chip px-2 py-0.5 text-[11px] ${t === 'Pasada' ? 'bg-warn-bg text-warn-ink' : 'bg-info-bg text-info-ink'}`}>{t}</span>
}
