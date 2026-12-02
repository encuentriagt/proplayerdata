import { useEffect, useMemo, useState } from 'react'
import { BellRing } from 'lucide-react'
import { CALLUP, GUARDIAN_RESPONSE } from '../../lib/labels'
import { usePcMutation, useRoster } from '../../lib/queries'
import type { CallupStatus, EventDetail, RosterEntry } from '../../lib/types'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PlayerArrival } from '../../components/PlayerArrival'
import { Alert, Avatar, Empty, ErrorAlert, Spinner } from '../../components/ui'

interface SaveResult { count: number; called?: number; newly_called: number[]; newly_not_called?: number[]; corrected?: number }

/**
 * Convocado / No convocado (v1.24).
 * Partidos: se envía toda la plantilla activa (sin registro = No convocado). Con el partido publicado y por jugarse,
 * pasar a alguien de un lado al otro es una rectificación y se avisa a sus padres.
 * Entrenos: solo los convocados (no hay aviso de no convocado ni rectificación).
 */
export function CallupsTab({ event }: { event: EventDetail }) {
  const roster = useRoster(event.team_id)
  const isMatch = event.type === 'match'
  const initial = useMemo(() => {
    const m: Record<number, CallupStatus> = {}
    event.callups.forEach((c) => { m[c.player_id] = c.status })
    return m
  }, [event.callups])
  const [sel, setSel] = useState<Record<number, CallupStatus>>(initial)
  const [result, setResult] = useState<SaveResult | null>(null)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => setSel(initial), [initial])

  const active = (roster.data ?? []).filter((p) => p.active)
  const statusOf = (m: Record<number, CallupStatus>, id: number): CallupStatus => m[id] ?? 'not_called'

  const save = usePcMutation<void, SaveResult>({
    method: 'PUT', path: `events/${event.id}/callups`, idempotent: true,
    body: () => ({
      players: isMatch
        ? active.map((p) => ({ player_id: p.id, status: statusOf(sel, p.id) }))
        : active.filter((p) => sel[p.id] === 'called').map((p) => ({ player_id: p.id, status: 'called' as const })),
    }),
    invalidate: [['event', event.id]],
    onSuccess: (r) => { setResult(r); setConfirm(false) },
  })

  if (roster.isLoading) return <Spinner />
  if (roster.isError) return <ErrorAlert error={roster.error} />
  if (!active.length) return <Empty>El equipo no tiene jugadores activos.</Empty>

  const closed = event.status !== 'scheduled'
  const published = !event.is_draft
  const future = !event.starts_at || new Date(event.starts_at).getTime() > Date.now()
  // Rectificación: partido publicado y por jugarse.
  const rectifies = isMatch && published && future
  const responses = new Map(event.callups.map((c) => [c.player_id, c.guardian_response]))
  const callupOf = new Map(event.callups.map((c) => [c.player_id, c]))
  const changed = active.filter((p) => statusOf(sel, p.id) !== statusOf(initial, p.id))
  const dirty = changed.length > 0
  const nowCalled = changed.filter((p) => statusOf(sel, p.id) === 'called')
  const nowNotCalled = changed.filter((p) => statusOf(sel, p.id) === 'not_called')
  const called = active.filter((p) => sel[p.id] === 'called').length
  const notCalled = active.length - called

  const setAll = (c: CallupStatus) => { setResult(null); setSel(Object.fromEntries(active.map((p) => [p.id, c]))) }
  const pick = (id: number, c: CallupStatus) => { setResult(null); setSel((s) => ({ ...s, [id]: c })) }
  // Se confirma antes de enviar una rectificación (cambio de un lado al otro en un partido publicado y por jugarse).
  const willNotify = rectifies && dirty
  const submit = () => (willNotify ? (save.reset(), setConfirm(true)) : save.mutate())

  return (
    <div className="space-y-3">
      {closed && <Alert tone="info">Solo se puede convocar a actividades programadas.</Alert>}
      {result && <Alert tone="success">{savedMessage(result, published)}</Alert>}
      <ErrorAlert error={save.error} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-black/70"><strong>{called}</strong> convocados · <strong>{notCalled}</strong> no convocados</p>
        {!closed && (
          <div className="flex gap-2">
            <button className="btn-ghost text-sm" onClick={() => setAll('called')}>Convocar a todos</button>
            <button className="btn-ghost text-sm" onClick={() => setAll('not_called')}>Ninguno convocado</button>
          </div>
        )}
      </div>

      <ul className="card divide-y divide-black/5">
        {active.map((p) => {
          const c = statusOf(sel, p.id)
          const resp = responses.get(p.id)
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 p-3">
              <Avatar name={p.full_name} url={p.photo_url} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.jersey_number !== null && <span className="text-black/50">#{p.jersey_number} </span>}{p.full_name}</p>
                <p className="text-xs text-black/60">
                  {p.position?.name ?? 'Sin posición'}
                  {resp && initial[p.id] === 'called' && c === 'called' && <span className={`chip ml-2 ${GUARDIAN_RESPONSE[resp].cls}`}>{GUARDIAN_RESPONSE[resp].label}</span>}
                  {/* Cómo va y cómo regresa (lo que eligió el padre al confirmar): mismos íconos que en Asistencia */}
                  {initial[p.id] === 'called' && c === 'called' && (() => {
                    const cu = callupOf.get(p.id)
                    return cu && <span className="ml-1 align-middle"><PlayerArrival name={p.full_name}
                      to={{ mode: cu.transport_to, other: cu.transport_to_other }} from={{ mode: cu.transport_from, other: cu.transport_from_other }} /></span>
                  })()}
                  {rectifies && c !== statusOf(initial, p.id) && <span className="ml-2 font-semibold text-warn-ink">Rectificación</span>}
                </p>
              </div>
              <div className="grid w-full grid-cols-2 gap-1 sm:w-auto" role="group" aria-label={`Convocatoria de ${p.full_name}`}>
                {(['called', 'not_called'] as CallupStatus[]).map((s) => (
                  <button key={s} type="button" disabled={closed} aria-pressed={c === s} onClick={() => pick(p.id, s)}
                    className={`min-h-11 rounded-xl px-3 text-sm font-semibold ring-1 ${c === s ? (s === 'called' ? 'bg-org text-on-org ring-org' : 'bg-[#e6e4e3] text-ink ring-black/20') : 'bg-white text-muted ring-black/15'}`}>
                    {CALLUP[s]}
                  </button>
                ))}
              </div>
            </li>
          )
        })}
      </ul>

      {!closed && (
        <div className="sticky bottom-0 -mx-4 bg-ppd-bg/95 px-4 py-3 backdrop-blur">
          <button className="btn-primary w-full sm:w-auto" disabled={!dirty || save.isPending} onClick={submit}>
            {save.isPending ? 'Guardando…' : 'Guarde la convocatoria'}
          </button>
          <p className="mt-1 text-xs text-black/60">
            {!published ? (isMatch ? 'En borrador no se avisa a nadie: al publicar se avisa a convocados y no convocados.' : 'En borrador no se avisa a nadie.')
              : rectifies ? 'Si cambia a alguien de convocado a no convocado (o al revés), sus padres reciben una rectificación.'
              : 'Al guardar se avisa a los padres de los nuevos convocados.'}
          </p>
        </div>
      )}

      <ConfirmDialog open={confirm} title="¿Enviar la rectificación?" confirmLabel="Guardar y avisar" busy={save.isPending}
        onConfirm={() => save.mutate()} onCancel={() => setConfirm(false)}>
        <div className="flex gap-2 rounded-[10px] bg-warn-bg p-3 text-warn-ink">
          <BellRing className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="space-y-1">
            {nowCalled.length > 0 && <p>Rectificación a los padres de {names(nowCalled)}: <strong>ahora sí {nowCalled.length === 1 ? 'está convocado(a)' : 'están convocados'}</strong>.</p>}
            {nowNotCalled.length > 0 && <p>Rectificación a los padres de {names(nowNotCalled)}: <strong>ya no {nowNotCalled.length === 1 ? 'está convocado(a)' : 'están convocados'}</strong>.</p>}
          </div>
        </div>
        <ErrorAlert error={save.error} />
      </ConfirmDialog>
    </div>
  )
}

function savedMessage(r: SaveResult, published: boolean): string {
  if (!published) return 'Convocatoria guardada. Se avisará al publicar el partido.'
  if (r.corrected) return `Convocatoria guardada. Se avisó la rectificación a ${r.corrected} ${r.corrected === 1 ? 'padre' : 'padres'}.`
  if (r.newly_called?.length) return `Convocatoria guardada. Se avisó a los padres de ${r.newly_called.length} jugador${r.newly_called.length === 1 ? '' : 'es'}.`
  return 'Convocatoria guardada.'
}

/** "Ana", "Ana y Luis", "Ana, Luis y Sofía" */
function names(ps: RosterEntry[]): string {
  const n = ps.map((p) => p.first_name)
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} y ${n.at(-1)}`
}
