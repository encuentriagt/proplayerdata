import { useEffect, useMemo, useState } from 'react'
import { fmt } from '../../lib/dates'
import { useEvaluation, usePcMutation } from '../../lib/queries'
import type { Evaluation, EvaluationCode } from '../../lib/types'
import { SportIcon } from '../../components/SportIcon'
import { Alert, Empty, ErrorAlert, Spinner, fieldError } from '../../components/ui'

export interface SportOption { id: number; code: string; name: string }

/** Evaluación del coach por deporte: radar 0–100 con Actitud, Velocidad, Técnica, Físico y Táctica. */
export function EvaluationTab({ playerId, playerName, sports }: { playerId: number; playerName: string; sports: SportOption[] }) {
  const [sportId, setSportId] = useState<number | undefined>(sports[0]?.id)
  useEffect(() => { if (!sports.some((s) => s.id === sportId)) setSportId(sports[0]?.id) }, [sports, sportId])
  const ev = useEvaluation(playerId, sportId)

  if (!sports.length) return <Empty>El jugador no está en ningún equipo: agréguelo a un equipo para evaluarlo.</Empty>

  return (
    <div className="space-y-4">
      {sports.length > 1 && (
        <div role="tablist" aria-label="Deporte de la evaluación" className="flex flex-wrap gap-2">
          {sports.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={s.id === sportId} onClick={() => setSportId(s.id)}
              className={`chip min-h-10 gap-2 px-4 text-sm ${s.id === sportId ? 'bg-org text-on-org' : 'bg-surface text-ink ring-1 ring-line'}`}>
              <SportIcon code={s.code} className="size-4" /> {s.name}
            </button>
          ))}
        </div>
      )}
      {ev.isLoading ? <Spinner /> : ev.isError ? <ErrorAlert error={ev.error} /> : ev.data && (
        <EvaluationEditor key={sportId} playerId={playerId} playerName={playerName} data={ev.data} />
      )}
    </div>
  )
}

function EvaluationEditor({ playerId, playerName, data }: { playerId: number; playerName: string; data: Evaluation }) {
  const saved = useMemo(() => Object.fromEntries((data.attributes ?? []).map((a) => [a.code, a.value])) as Partial<Record<EvaluationCode, number>>, [data])
  // Sin evaluación previa se empieza en 50 (al medio).
  const [values, setValues] = useState<Record<EvaluationCode, number>>(
    () => Object.fromEntries(data.catalog.map((c) => [c.code, saved[c.code] ?? 50])) as Record<EvaluationCode, number>,
  )
  const [done, setDone] = useState(false)
  const dirty = data.catalog.some((c) => values[c.code] !== saved[c.code])

  const save = usePcMutation<void>({
    method: 'PUT', path: `players/${playerId}/evaluation`, idempotent: true,
    body: () => ({ sport_id: data.sport_id, attributes: values }),
    invalidate: [['evaluation', playerId, data.sport_id]],
    onSuccess: () => setDone(true),
  })

  const set = (code: EvaluationCode, v: number) => { setDone(false); setValues((s) => ({ ...s, [code]: Math.max(0, Math.min(100, Math.round(v))) })) }
  const axes = data.catalog.map((c) => ({ label: c.name, value: data.can_edit || data.attributes ? values[c.code] : 0 }))

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="card flex flex-col items-center p-5" aria-labelledby="radar-h">
        <h3 id="radar-h" className="sr-only">Radar de {playerName}</h3>
        {!data.attributes && !data.can_edit ? (
          <p className="py-16 text-center text-muted">Aún no tiene evaluación en este deporte.</p>
        ) : (
          <Radar axes={axes} name={playerName} />
        )}
        <p className="mt-2 text-xs text-muted">
          {data.updated_at ? `Actualizada el ${fmt(data.updated_at, "d 'de' MMMM yyyy, HH:mm")}` : 'Aún sin guardar'}
          {' · Los padres la ven en la App.'}
        </p>
      </section>

      <section className="card space-y-4 p-5" aria-labelledby="eval-h">
        <h3 id="eval-h" className="title text-2xl">Evaluación del coach</h3>
        {done && <Alert tone="success">Evaluación guardada.</Alert>}
        <ErrorAlert error={save.error} />
        {!data.can_edit && <Alert tone="info">Solo el coach o el director de un equipo del jugador en este deporte puede cambiarla.</Alert>}
        {data.catalog.map((c) => {
          const id = `eval-${c.code}`
          const err = fieldError(save.error, `attributes.${c.code}`)
          return (
            <div key={c.code}>
              <div className="mb-1 flex items-center justify-between gap-3">
                <label htmlFor={id} className="font-semibold">{c.name}</label>
                {data.can_edit ? (
                  <input type="number" inputMode="numeric" min={0} max={100} value={values[c.code]} aria-label={`${c.name} (número)`}
                    onChange={(e) => set(c.code, Number(e.target.value) || 0)}
                    className="num w-16 rounded-[10px] border border-line bg-surface py-1 text-center text-2xl" />
                ) : <span className="num text-2xl">{saved[c.code] ?? '–'}</span>}
              </div>
              <input id={id} type="range" min={0} max={100} step={1} value={values[c.code]} disabled={!data.can_edit}
                onChange={(e) => set(c.code, Number(e.target.value))}
                className="w-full accent-[var(--org-primary)] disabled:opacity-60" aria-describedby={err ? `${id}-err` : undefined} />
              {err && <p id={`${id}-err`} className="text-sm text-err">{err}</p>}
            </div>
          )
        })}
        {data.can_edit && (
          <button className="btn-primary w-full sm:w-auto" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Guardando…' : 'Guardar evaluación'}
          </button>
        )}
      </section>
    </div>
  )
}

/** Radar de 5 ejes (0–100) en SVG puro. */
export function Radar({ axes, name, size = 300 }: { axes: { label: string; value: number }[]; name: string; size?: number }) {
  const c = size / 2
  const r = size / 2 - 34
  const n = axes.length
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return [c + Math.cos(a) * r * (v / 100), c + Math.sin(a) * r * (v / 100)] as const
  }
  const poly = (v: (i: number) => number) => axes.map((_, i) => pt(i, v(i)).join(',')).join(' ')
  return (
    <svg viewBox={`-80 -12 ${size + 160} ${size + 24}`} className="w-full max-w-[420px]" role="img"
      aria-label={`Radar de ${name}: ${axes.map((a) => `${a.label} ${a.value}`).join(', ')}`}>
      {[25, 50, 75, 100].map((g) => <polygon key={g} points={poly(() => g)} fill="none" stroke="var(--color-line)" strokeWidth={1} />)}
      {axes.map((_, i) => { const [x, y] = pt(i, 100); return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="var(--color-line)" strokeWidth={1} /> })}
      <polygon points={poly((i) => axes[i].value)} fill="var(--org-primary)" fillOpacity={0.22} stroke="var(--org-primary)" strokeWidth={2.5} strokeLinejoin="round" />
      {axes.map((a, i) => { const [x, y] = pt(i, a.value); return <circle key={i} cx={x} cy={y} r={4} fill="var(--org-primary)" /> })}
      {axes.map((a, i) => {
        const [x, y] = pt(i, 116)
        return (
          <text key={a.label} x={x} y={y} textAnchor={Math.abs(x - c) < 4 ? 'middle' : x > c ? 'start' : 'end'} dominantBaseline="middle"
            className="fill-ink text-[13px] font-semibold">
            {a.label} <tspan className="fill-muted font-display italic">{a.value}</tspan>
          </text>
        )
      })}
    </svg>
  )
}
