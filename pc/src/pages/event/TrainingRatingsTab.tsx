import { useEffect, useMemo, useState } from 'react'
import { Star } from 'lucide-react'
import { ratingsFromEvent, ratingsPayload, sameRatings, type RatingCode, type RatingsState } from '../../lib/ratings'
import { ApiError } from '../../lib/api'
import { usePcMutation } from '../../lib/queries'
import { useEventRoster } from '../../lib/openTraining'
import type { EventDetail } from '../../lib/types'
import { Alert, Empty, ErrorAlert, Spinner } from '../../components/ui'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { RatingGrid } from '../../components/RatingGrid'

/**
 * Paso 2 del entreno, «Ficha del entreno»: evaluación del coach (1–10) de cómo se comportó cada convocado.
 * Sin asistencia, marcador ni estadísticas: quien no vino se deja sin evaluar.
 * Misma API que en partidos (`PUT events/{id}/player-ratings`); de aquí saldrá el reporte semanal y mensual.
 */
export function TrainingRatingsTab({ event }: { event: EventDetail }) {
  const roster = useEventRoster(event)
  const initial = useMemo(() => ratingsFromEvent(event.player_ratings), [event.player_ratings])
  const [ratings, setRatings] = useState<RatingsState>(initial)
  useEffect(() => setRatings(initial), [initial])
  const [confirm, setConfirm] = useState(false)
  const [ok, setOk] = useState<null | 'first' | 'correction'>(null)

  const called = useMemo(() => new Set(event.callups.filter((c) => c.status === 'called').map((c) => c.player_id)), [event.callups])
  // La API aún no acepta evaluación en entrenos si no manda `player_ratings` (pedido al backend).
  const apiReady = Array.isArray(event.player_ratings)
  // API v1.42: se guarda con el entreno publicado, no cancelado y ya iniciado (si no, 422 not_started).
  const started = !!event.starts_at && new Date(event.starts_at) <= new Date() && !event.is_draft && event.status !== 'cancelled'
  const sent = (event.player_ratings?.length ?? 0) > 0
  const dirty = !sameRatings(ratings, initial)

  const save = usePcMutation<void, { count: number }>({
    method: 'PUT', path: `events/${event.id}/player-ratings`, idempotent: true,
    body: () => ratingsPayload(ratings, called),
    invalidate: [['event', event.id]],
    onSuccess: () => { setOk(sent ? 'correction' : 'first'); setConfirm(false) },
  })

  if (roster.isLoading) return <Spinner />
  if (roster.isError) return <ErrorAlert error={roster.error} />
  const players = (roster.data ?? []).filter((p) => called.has(p.id))
  if (!players.length) return <Empty>No hay convocados: convoque primero a los jugadores.</Empty>

  // 422 player_not_called: alguien dejó de estar convocado mientras se llenaba la ficha.
  const notCalledIds = save.error instanceof ApiError && save.error.code === 'player_not_called' && Array.isArray(save.error.extra.player_ids) ? (save.error.extra.player_ids as number[]) : null
  const nameOf = (id: number) => roster.data?.find((p) => p.id === id)?.full_name ?? event.callups.find((c) => c.player_id === id)?.player_name ?? `Jugador ${id}`
  const notCalledText = notCalledIds && (
    <Alert tone="error">Ya no están convocados: {notCalledIds.map(nameOf).join(', ')}. Recargue la página o vuelva a convocarlos y guarde de nuevo.</Alert>
  )
  const rated = players.filter((p) => Object.values(ratings[p.id] ?? {}).some((v) => typeof v === 'number')).length
  const rate = (id: number, code: RatingCode, v: number | null) => { setOk(null); setRatings((m) => ({ ...m, [id]: { ...m[id], [code]: v } })) }

  return (
    <div className="space-y-4">
      <section aria-labelledby="eval-h" className="card p-4">
        <h2 id="eval-h" className="title mb-1 flex items-center gap-2 text-xl"><Star className="size-5" aria-hidden /> Ficha del entreno</h2>
        <p className="mb-3 text-sm text-muted">
          Evalúe de 1 a 10 cómo se comportó cada convocado en el entreno: Técnico, Táctico, Físico, Psicológico y Socioafectivo.
          Si alguien no vino, déjelo sin evaluar. Sus padres la ven en la App. <span className="font-semibold text-ink">{rated} de {players.length} evaluados.</span>
        </p>
        {!apiReady && <div className="mb-3"><Alert tone="info">La ficha del entreno se podrá guardar en cuanto el sistema la habilite.</Alert></div>}
        {apiReady && !started && <div className="mb-3"><Alert tone="info">{event.is_draft ? 'Publique el entreno para poder evaluarlo.' : 'Se evalúa cuando empiece el entreno.'}</Alert></div>}
        <ul className="divide-y divide-line">
          {players.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
              <span className="num w-7 shrink-0 text-center text-lg">{p.jersey_number ?? '–'}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{p.full_name}</span>
              <RatingGrid label={`Evaluación del entreno de ${p.full_name}`} playerName={p.full_name} value={ratings[p.id]}
                onRate={(code, v) => rate(p.id, code, v)} disabled={!started || !apiReady} className="sm:pl-10" />
            </li>
          ))}
        </ul>
      </section>

      {ok && <Alert tone="success">{ok === 'correction' ? 'Corrección enviada. Los padres de los jugadores con cambios reciben «Se actualizó la evaluación».' : 'Ficha guardada. Sus padres ya pueden ver la evaluación en la App.'}</Alert>}
      {notCalledText ?? <ErrorAlert error={save.error} />}

      <div className="sticky bottom-0 -mx-4 bg-paper/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl justify-end">
          <button className="btn-primary w-full sm:w-auto" disabled={save.isPending || !started || !apiReady || !dirty} onClick={() => setConfirm(true)}>
            {save.isPending ? 'Guardando…' : sent ? 'Enviar corrección' : 'Guardar y enviar ficha'}
          </button>
        </div>
        {sent && !dirty && <p className="mx-auto mt-1.5 max-w-6xl text-center text-xs text-muted sm:text-right">Evaluación enviada. Si cambia algo, se habilita «Enviar corrección».</p>}
      </div>

      <ConfirmDialog open={confirm} title={sent ? '¿Enviar la corrección?' : '¿Enviar la evaluación?'} confirmLabel={sent ? 'Enviar corrección' : 'Enviar'}
        busy={save.isPending} onConfirm={() => save.mutate()} onCancel={() => setConfirm(false)}>
        {sent
          ? 'Solo se avisa a los padres de los jugadores cuya evaluación cambió.'
          : `Se avisará a los padres de los ${rated} jugadores evaluados que ya pueden ver la evaluación en la App.`}
        <div className="mt-2">{notCalledText ?? <ErrorAlert error={save.error} />}</div>
      </ConfirmDialog>
    </div>
  )
}
