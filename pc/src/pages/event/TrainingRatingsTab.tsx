import { useEffect, useMemo, useState } from 'react'
import { Star } from 'lucide-react'
import { ratingsFromEvent, ratingsPayload, sameRatings, type RatingCode, type RatingsState } from '../../lib/ratings'
import { usePcMutation } from '../../lib/queries'
import { useEventRoster } from '../../lib/openTraining'
import type { EventDetail } from '../../lib/types'
import { Alert, Empty, ErrorAlert, Spinner } from '../../components/ui'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { RatingGrid } from '../../components/RatingGrid'

/**
 * Paso 3 del entreno: evaluación del coach (1–10) a cada jugador que asistió. Sin marcador ni estadísticas.
 * Misma API que en partidos (`PUT events/{id}/player-ratings`); los padres la ven en la App.
 */
export function TrainingRatingsTab({ event }: { event: EventDetail }) {
  const roster = useEventRoster(event)
  const initial = useMemo(() => ratingsFromEvent(event.player_ratings), [event.player_ratings])
  const [ratings, setRatings] = useState<RatingsState>(initial)
  useEffect(() => setRatings(initial), [initial])
  const [confirm, setConfirm] = useState(false)
  const [ok, setOk] = useState<null | 'first' | 'correction'>(null)

  const attended = useMemo(() => new Set(event.attendance.filter((a) => a.status === 'present' || a.status === 'late').map((a) => a.player_id)), [event.attendance])
  const started = !!event.starts_at && new Date(event.starts_at) <= new Date()
  const sent = (event.player_ratings?.length ?? 0) > 0
  const dirty = !sameRatings(ratings, initial)

  const save = usePcMutation<void, { count: number }>({
    method: 'PUT', path: `events/${event.id}/player-ratings`, idempotent: true,
    body: () => ratingsPayload(ratings, attended),
    invalidate: [['event', event.id]],
    onSuccess: () => { setOk(sent ? 'correction' : 'first'); setConfirm(false) },
  })

  if (roster.isLoading) return <Spinner />
  if (roster.isError) return <ErrorAlert error={roster.error} />
  const players = (roster.data ?? []).filter((p) => attended.has(p.id))
  if (!players.length) return <Empty>Nadie asistió a este entreno: no hay a quién evaluar.</Empty>

  const rated = players.filter((p) => Object.values(ratings[p.id] ?? {}).some((v) => typeof v === 'number')).length
  const rate = (id: number, code: RatingCode, v: number | null) => { setOk(null); setRatings((m) => ({ ...m, [id]: { ...m[id], [code]: v } })) }

  return (
    <div className="space-y-4">
      <section aria-labelledby="eval-h" className="card p-4">
        <h2 id="eval-h" className="title mb-1 flex items-center gap-2 text-xl"><Star className="size-5" aria-hidden /> Evaluación del entreno</h2>
        <p className="mb-3 text-sm text-muted">
          Evalúe de 1 a 10 a cada jugador que asistió: Técnico, Táctico, Físico, Psicológico y Socioafectivo.
          Sus padres la ven en la App. <span className="font-semibold text-ink">{rated} de {players.length} evaluados.</span>
        </p>
        {!started && <div className="mb-3"><Alert tone="info">Se evalúa cuando empiece el entreno.</Alert></div>}
        <ul className="divide-y divide-line">
          {players.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
              <span className="num w-7 shrink-0 text-center text-lg">{p.jersey_number ?? '–'}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{p.full_name}</span>
              <RatingGrid label={`Evaluación del entreno de ${p.full_name}`} playerName={p.full_name} value={ratings[p.id]}
                onRate={(code, v) => rate(p.id, code, v)} disabled={!started} className="sm:pl-10" />
            </li>
          ))}
        </ul>
      </section>

      {ok && <Alert tone="success">{ok === 'correction' ? 'Corrección enviada. Los padres de los jugadores con cambios reciben «Se actualizó la evaluación».' : 'Evaluación guardada. Sus padres ya la pueden ver en la App.'}</Alert>}
      <ErrorAlert error={save.error} />

      <div className="sticky bottom-0 -mx-4 bg-paper/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl justify-end">
          <button className="btn-primary w-full sm:w-auto" disabled={save.isPending || !started || !dirty} onClick={() => setConfirm(true)}>
            {save.isPending ? 'Guardando…' : sent ? 'Enviar corrección' : 'Guardar y enviar evaluación'}
          </button>
        </div>
        {sent && !dirty && <p className="mx-auto mt-1.5 max-w-6xl text-center text-xs text-muted sm:text-right">Evaluación enviada. Si cambia algo, se habilita «Enviar corrección».</p>}
      </div>

      <ConfirmDialog open={confirm} title={sent ? '¿Enviar la corrección?' : '¿Enviar la evaluación?'} confirmLabel={sent ? 'Enviar corrección' : 'Enviar'}
        busy={save.isPending} onConfirm={() => save.mutate()} onCancel={() => setConfirm(false)}>
        {sent
          ? 'Solo se avisa a los padres de los jugadores cuya evaluación cambió.'
          : `Se avisará a los padres de los ${rated} jugadores evaluados que ya pueden ver la evaluación en la App.`}
        <div className="mt-2"><ErrorAlert error={save.error} /></div>
      </ConfirmDialog>
    </div>
  )
}
