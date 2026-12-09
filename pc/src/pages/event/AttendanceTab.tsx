import { useEffect, useMemo, useState } from 'react'
import { ATTENDANCE, ATTENDANCE_ORDER } from '../../lib/labels'
import { usePcMutation } from '../../lib/queries'
import { useEventRoster } from '../../lib/openTraining'
import type { AttendanceStatus, EventDetail } from '../../lib/types'
import { Check, X } from 'lucide-react'
import { Alert, Empty, ErrorAlert, Spinner } from '../../components/ui'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ArrivalLegend, PlayerArrival } from '../../components/PlayerArrival'

export function AttendanceTab({ event }: { event: EventDetail }) {
  const roster = useEventRoster(event)
  const initial = useMemo(() => Object.fromEntries(event.attendance.map((a) => [a.player_id, a.status])) as Record<number, AttendanceStatus>, [event.attendance])
  // Sin clave = sin marcar. Se puede quitar una marca tocando de nuevo el botón elegido.
  const [sel, setSel] = useState<Partial<Record<number, AttendanceStatus>>>(initial)
  // Titular (true) / Suplente (false) solo en partidos y con Asiste o Llegó tarde (v1.23).
  const isMatch = event.type === 'match'
  const initialStarter = useMemo(() => Object.fromEntries(event.attendance.filter((a) => typeof a.is_starter === 'boolean').map((a) => [a.player_id, a.is_starter])) as Record<number, boolean>, [event.attendance])
  const [starter, setStarter] = useState<Partial<Record<number, boolean>>>(initialStarter)
  useEffect(() => setStarter(initialStarter), [initialStarter])
  const canStart = (s?: AttendanceStatus) => isMatch && (s === 'present' || s === 'late')
  const [ok, setOk] = useState<false | 'first' | 'correction'>(false)
  // Lesiones avisadas en el último guardado (el aviso urgente sale siempre, aun en borradores y entrenos)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => setSel(initial), [initial])

  const save = usePcMutation<void, { count: number }>({
    method: 'PUT', path: `events/${event.id}/attendance`, idempotent: true,
    // Marcados + los que tenían registro guardado y se desmarcaron (status: null = quitar el registro).
    body: () => ({
      records: [
        ...Object.entries(sel).filter(([, s]) => s).map(([id, status]) => ({
          player_id: Number(id), status,
          // Solo si se marcó o se quitó una marca guardada (sin enviarlo, la API conserva lo que había)
          ...(canStart(status) && (starter[Number(id)] !== undefined || initialStarter[Number(id)] !== undefined) ? { is_starter: starter[Number(id)] ?? null } : {}),
        })),
        ...Object.keys(initial).filter((id) => !sel[Number(id)]).map((id) => ({ player_id: Number(id), status: null })),
      ],
    }),
    invalidate: [['event', event.id]],
    onSuccess: () => {
      setOk(rectifies ? 'correction' : 'first'); setRectified(changedNames); setConfirm(false)
    },
  })
  // Ya se avisó antes (partido publicado con asistencia guardada): cambiar algo es una rectificación.
  const rectifies = !event.is_draft && event.attendance.length > 0
  const [rectified, setRectified] = useState<string[]>([])

  const starterChanged = (id: number) => canStart(sel[id]) && (starter[id] ?? null) !== (initialStarter[id] ?? null)
  // «Lesión» en Asistencia = no asiste porque está lesionado (ausencia justificada): aviso normal, no urgente.

  if (roster.isLoading) return <Spinner />
  if (roster.isError) return <ErrorAlert error={roster.error} />

  // Se listan los convocados si hay convocatoria; si no, la plantilla activa (más quien ya tenga registro).
  const callupOf = new Map(event.callups.map((c) => [c.player_id, c]))
  const calledIds = new Set(event.callups.filter((c) => c.status === 'called').map((c) => c.player_id))
  const players = (roster.data ?? []).filter((p) => (calledIds.size ? calledIds.has(p.id) : p.active) || initial[p.id])
  if (!players.length) return <Empty>No hay jugadores para tomar asistencia.</Empty>

  // Tocar la opción elegida la quita (vuelven los 4 botones).
  const set = (id: number, s: AttendanceStatus) => {
    setOk(false)
    setSel((m) => {
      const next = { ...m }
      if (next[id] === s) delete next[id]
      else next[id] = s
      return next
    })
  }
  const allPresent = () => { setOk(false); setSel(Object.fromEntries(players.map((p) => [p.id, 'present']))) }
  const dirty = players.some((p) => sel[p.id] !== initial[p.id] || starterChanged(p.id))
  // Jugadores con cambios (estado o Titular/Suplente): solo a sus padres les llega el aviso.
  const changedPlayers = players.filter((p) => sel[p.id] !== initial[p.id] || starterChanged(p.id))
  const changedNames = changedPlayers.map((p) => p.first_name)
  const toggleStarter = (id: number, v: boolean) => { setOk(false); setStarter((m) => ({ ...m, [id]: m[id] === v ? undefined : v })) }
  const starters = players.filter((p) => canStart(sel[p.id]) && starter[p.id] === true).length
  const bench = players.filter((p) => canStart(sel[p.id]) && starter[p.id] === false).length
  const missing = players.filter((p) => !sel[p.id]).length
  const counts = ATTENDANCE_ORDER.map((s) => [s, Object.values(sel).filter((v) => v === s).length] as const)
  const hasChanges = Object.keys(sel).length > 0 || Object.keys(initial).length > 0
  // Para pasar a la ficha (paso 3): todos marcados y, en partidos, quien llegó con Titular o Suplente.
  const noRole = isMatch ? players.filter((p) => canStart(sel[p.id]) && starter[p.id] !== true && starter[p.id] !== false) : []
  const unmarked = players.filter((p) => !sel[p.id])
  const pendingForSheet = isMatch && (noRole.length > 0 || unmarked.length > 0)

  return (
    <div className="space-y-3">
      {ok && (
        <Alert tone="success">
          {event.is_draft
            ? 'Asistencia guardada. Los padres la verán en la App cuando publique el partido.'
            : ok === 'correction'
              ? `Rectificación enviada solo a los padres de ${listNames(rectified)}.`
              : `Asistencia guardada y publicada. Se avisó a los padres${isMatch && (starters || bench) ? ' su asistencia y si va de titular o suplente' : ''}.`}
        </Alert>
      )}
      <ErrorAlert error={save.error} />
      {/* Resumen en etiquetas de color (diseño) */}
      <p className="flex flex-wrap items-center gap-1.5 text-sm">
        {counts.map(([st, n]) => <span key={st} className={`chip px-2.5 py-1 text-[13px] ${ATTENDANCE[st].soft}`}><strong>{n}</strong> {ATTENDANCE[st].label}</span>)}
        <span className="ml-1 font-semibold text-muted">Sin marcar {missing}</span>
      </p>
      {isMatch && (
        <p className="text-sm"><strong>{starters}</strong> titulares · <strong>{bench}</strong> suplentes
          <span className="text-muted"> · marque Titular o Suplente a quien llegó (Asiste o Llegó tarde)</span></p>
      )}
      <button className="btn min-h-10 w-full border border-ink bg-transparent text-ink hover:bg-black/5" onClick={allPresent}>
        <Check className="size-4" aria-hidden /> Todos asisten
      </button>

      {pendingForSheet && (
        <Alert tone="warning">
          Para guardar la asistencia falta
          {unmarked.length > 0 && ' marcar la asistencia de todos los convocados'}
          {unmarked.length > 0 && noRole.length > 0 && ' y'}
          {noRole.length > 0 && ' elegir Titular o Suplente de quien llegó (resaltado abajo)'}.
        </Alert>
      )}

      <ul className="space-y-2">
        {players.map((p) => (
          <li key={p.id} className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
            <span className="num w-7 shrink-0 text-center text-2xl">{p.jersey_number ?? '–'}</span>
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold">{p.full_name}</span>
                {(() => { const c = callupOf.get(p.id); return c && <PlayerArrival name={p.full_name} response={c.guardian_response} to={{ mode: c.transport_to, other: c.transport_to_other }} from={{ mode: c.transport_from, other: c.transport_from_other }} /> })()}
              </p>
              <p className="truncate text-xs text-muted">{p.position?.name ?? 'Sin posición'}</p>
              {canStart(sel[p.id]) && <LineupState changed={starterChanged(p.id)} />}
            </div>
            <div className="grid w-full grid-cols-5 gap-1 sm:flex sm:w-auto" role="group" aria-label={`Asistencia de ${p.full_name}`}>
              {(() => {
                const chosen = sel[p.id]
                // Elegido: un solo botón con el nombre completo y una ×; al tocarlo se quita la marca.
                if (chosen) {
                  return (
                    <button type="button" aria-pressed="true" aria-label={`${ATTENDANCE[chosen].label} (tocar para quitar)`}
                      onClick={() => set(p.id, chosen)}
                      className={`col-span-5 flex min-h-11 w-full items-center sm:w-[14.75rem] justify-between rounded-[10px] px-3.5 text-sm font-bold ${ATTENDANCE[chosen].cls}`}>
                      {ATTENDANCE[chosen].label}
                      <X className="size-4" aria-hidden />
                    </button>
                  )
                }
                return ATTENDANCE_ORDER.map((st) => (
                  <button key={st} type="button" aria-pressed="false" title={ATTENDANCE[st].label} aria-label={ATTENDANCE[st].label}
                    onClick={() => set(p.id, st)}
                    className={`h-11 rounded-[10px] border-[1.5px] sm:w-11 bg-surface text-sm font-bold hover:bg-black/5 ${ATTENDANCE[st].outline}`}>
                    {ATTENDANCE[st].short}
                  </button>
                ))
              })()}
            </div>
            {canStart(sel[p.id]) && (
              <div role="group" aria-label={`Titular o suplente: ${p.full_name}`} className={`grid w-full grid-cols-2 gap-1 rounded-[10px] bg-[#e4e2e1] p-0.5 sm:ml-auto sm:w-[14.75rem] ${noRole.includes(p) ? 'ring-2 ring-ppd-star' : ''}`}>
                {([[true, 'Titular'], [false, 'Suplente']] as const).map(([v, t]) => (
                  <button key={t} type="button" aria-pressed={starter[p.id] === v} onClick={() => toggleStarter(p.id, v)}
                    className={`min-h-9 rounded-[8px] px-3 text-sm font-semibold ${starter[p.id] === v ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>
                    {t}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <ArrivalLegend transport={event.callups.some((c) => c.transport_to || c.transport_from)} />
      <p className="text-xs text-muted">A = asiste · NA = no asiste (con aviso) · L = lesión · NJ = no justificado · LT = llegó tarde</p>

      <div className="sticky bottom-0 -mx-4 bg-paper/95 px-4 py-3 backdrop-blur">
        {/* Partidos: no se avanza sin la asistencia de todos y Titular/Suplente de quien llegó (pedido del dueño). */}
        <button className="btn-primary min-h-12 w-full sm:w-auto" disabled={!dirty || save.isPending || !hasChanges || pendingForSheet} onClick={() => (event.is_draft ? save.mutate() : (save.reset(), setConfirm(true)))}>
          {save.isPending ? 'Enviando…' : rectifies && dirty ? 'Enviar rectificación' : 'Guardar y publicar asistencia'}
        </button>
        {pendingForSheet
          ? <p className="mt-1 text-xs text-warn-ink">Se habilita cuando todos los convocados tengan asistencia y quien llegó tenga Titular o Suplente.</p>
          : missing > 0 && <p className="mt-1 text-xs text-black/60">Faltan {missing} por marcar (se guardan solo los marcados).</p>}
      </div>

      <ConfirmDialog open={confirm} title={rectifies ? '¿Enviar la rectificación?' : '¿Enviar la asistencia?'} confirmLabel="Enviar" busy={save.isPending}
        onConfirm={() => save.mutate()} onCancel={() => setConfirm(false)}>
        {rectifies && (
          <>Solo se avisará a los padres de quien cambió: <strong>{changedPlayers.map((p) => `${p.first_name} (${[sel[p.id] ? ATTENDANCE[sel[p.id]!].label : 'sin marca', canStart(sel[p.id]) && starter[p.id] !== undefined ? (starter[p.id] ? 'Titular' : 'Suplente') : null].filter(Boolean).join(' · ')})`).join(', ')}</strong>.</>
        )}
        {!event.is_draft && !rectifies && <>Se enviará un aviso a la App de los padres o encargados de cada jugador marcado ({Object.values(sel).filter(Boolean).length} jugador{Object.values(sel).filter(Boolean).length === 1 ? '' : 'es'}) con su asistencia{isMatch && (starters || bench) ? ' y si va de titular o suplente' : ''}.</>}
        <ErrorAlert error={save.error} />
      </ConfirmDialog>
    </div>
  )
}

/** "Ana", "Ana y Luis", "Ana, Luis y Sofía" */
function listNames(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`
}


/** Bajo el nombre: Titular / Suplente cambiado y aún sin guardar. */
function LineupState({ changed }: { changed: boolean }) {
  return changed ? <p className="mt-0.5 text-xs font-semibold text-warn-ink">Sin guardar</p> : null
}

