import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { es } from 'date-fns/locale'
import { Repeat } from 'lucide-react'
import { capitalize } from '../lib/dates'
import { MAX_SERIES, WEEKDAYS, monthsLater, seriesDates, weekdaysText } from '../lib/recurrence'
import { DatePicker } from './DateTimeFields'

/** `until`: fecha final de la serie ("yyyy-MM-dd"); la elige el coach. */
export interface Recurrence { repeat: boolean; weekdays: number[]; until: string }

const long = (d: string) => capitalize(format(parseISO(d), "EEEE d 'de' MMMM", { locale: es }))
const short = (d: string) => format(parseISO(d), "EEE d MMM", { locale: es })

/** "Se repite": días de la semana y fecha final (la de inicio es la "Fecha de inicio" del formulario), con vista previa. */
export function RecurrenceFields({ value, onChange, startDate }: { value: Recurrence; onChange: (v: Recurrence) => void; startDate: string }) {
  const [showAll, setShowAll] = useState(false)
  const set = (patch: Partial<Recurrence>) => onChange({ ...value, ...patch })
  const until = value.until
  const dates = value.repeat ? seriesDates(startDate, until || null, value.weekdays) : []
  const tooMany = dates.length > MAX_SERIES
  const endBeforeStart = !!startDate && !!until && until < startDate
  const shortcuts = [{ months: 1, label: '1 mes' }, { months: 3, label: '3 meses' }, { months: 6, label: '6 meses' }]

  return (
    <section aria-labelledby="repeat-h" className="rounded-2xl border border-black/10 p-3">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" className="size-5 accent-[var(--org-accent)]" checked={value.repeat}
          onChange={(e) => onChange({
            ...value, repeat: e.target.checked,
            // Por defecto, el día de la semana de la fecha elegida.
            weekdays: e.target.checked && !value.weekdays.length && startDate ? [Number(format(parseISO(startDate), 'i'))] : value.weekdays,
          })} />
        <Repeat className="size-5 text-org-accent" aria-hidden />
        <span id="repeat-h" className="font-bold">Se repite</span>
      </label>

      {value.repeat && (
        <div className="mt-2 space-y-3">
          {!startDate && <p className="text-sm text-amber-900">Elija primero la fecha de inicio.</p>}
          <fieldset>
            <legend className="label">Días</legend>
            <div className="grid max-w-sm grid-cols-7 gap-1">
              {WEEKDAYS.map((w) => {
                const on = value.weekdays.includes(w.iso)
                return (
                  <button key={w.iso} type="button" aria-pressed={on} aria-label={w.name}
                    onClick={() => set({ weekdays: on ? value.weekdays.filter((x) => x !== w.iso) : [...value.weekdays, w.iso].sort() })}
                    className={`aspect-square min-h-10 w-full rounded-full text-sm font-bold ring-1 ${on ? 'bg-org text-on-org ring-org' : 'bg-white ring-black/15 hover:bg-black/5'}`}>
                    {w.short}
                  </button>
                )
              })}
            </div>
          </fieldset>

          <div>
            <DatePicker label="Fecha final" value={until} onChange={(d) => set({ until: d })} />
            {startDate && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Atajos de fecha final">
                <span className="text-sm text-black/60">Atajos:</span>
                {shortcuts.map((m) => {
                  const d = monthsLater(startDate, m.months)
                  return (
                    <button key={m.months} type="button" aria-pressed={until === d} onClick={() => set({ until: d })}
                      className={`min-h-10 rounded-full px-3 text-sm font-semibold ring-1 ${until === d ? 'bg-org text-on-org ring-org' : 'bg-white ring-black/15 hover:bg-black/5'}`}>
                      {m.label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div aria-live="polite" className="rounded-xl bg-black/[0.03] p-3 text-sm">
            {!value.weekdays.length ? 'Elija al menos un día.'
              : !until ? 'Elija la fecha final.'
              : endBeforeStart ? 'La fecha final debe ser igual o posterior a la fecha de inicio.'
              : !dates.length ? 'No hay fechas en ese periodo.'
              : tooMany ? `Son más de ${MAX_SERIES} entrenos. Acorte el periodo o quite días.`
              : (
                <>
                  <p>
                    Se crearán <strong>{dates.length} entrenos</strong>, cada {weekdaysText(value.weekdays)},
                    del {long(dates[0])} al {long(dates[dates.length - 1])}.
                  </p>
                  <button type="button" className="mt-1 font-semibold text-org-accent underline" onClick={() => setShowAll((s) => !s)}>
                    {showAll ? 'Ocultar fechas' : 'Ver fechas'}
                  </button>
                  {showAll && <p className="mt-1 text-black/70">{dates.map(short).join(' · ')}</p>}
                </>
              )}
          </div>
        </div>
      )}
    </section>
  )
}
