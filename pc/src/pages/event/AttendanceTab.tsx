import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { fmt } from '../../lib/dates'
import { useOrg } from '../../lib/org'
import { ATTENDANCE, ATTENDANCE_ORDER } from '../../lib/labels'
import { usePcMutation, useRoster } from '../../lib/queries'
import type { AttendanceStatus, EventDetail } from '../../lib/types'
import { BellRing, Check, CheckCheck, Megaphone, X } from 'lucide-react'
import { Alert, Empty, ErrorAlert, Spinner } from '../../components/ui'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ArrivalLegend, PlayerArrival } from '../../components/PlayerArrival'

export function AttendanceTab({ event }: { event: EventDetail }) {
  const roster = useRoster(event.team_id)
  const initial = useMemo(() => Object.fromEntries(event.attendance.map((a) => [a.player_id, a.status])) as Record<number, AttendanceStatus>, [event.attendance])
  // Sin clave = sin marcar. Se puede quitar una marca tocando de nuevo el botón elegido.
  const [sel, setSel] = useState<Partial<Record<number, AttendanceStatus>>>(initial)
  // Titular (true) / Suplente (false) solo en partidos y con Asiste o Llegó tarde (v1.23).
  const isMatch = event.type === 'match'
  const initialStarter = useMemo(() => Object.fromEntries(event.attendance.filter((a) => typeof a.is_starter === 'boolean').map((a) => [a.player_id, a.is_starter])) as Record<number, boolean>, [event.attendance])
  const [starter, setStarter] = useState<Partial<Record<number, boolean>>>(initialStarter)
  useEffect(() => setStarter(initialStarter), [initialStarter])
  const canStart = (s?: AttendanceStatus) => isMatch && (s === 'present' || s === 'late')
  const [ok, setOk] = useState(false)
  // Lesiones avisadas en el último guardado (el aviso urgente sale siempre, aun en borradores y entrenos)
  const [injuryNotified, setInjuryNotified] = useState<string[]>([])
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
    onSuccess: () => { setInjuryNotified(newInjured.map((p) => p.first_name)); setOk(true); setConfirm(false) },
  })

  // Mientras haya lesiones sin «Enterado», se revisa cada 20 s (solo si no hay cambios sin guardar).
  const { slug } = useOrg()
  const qc = useQueryClient()
  const pendingAck = event.attendance.some((a) => a.status === 'injured' && !a.injury_acked_at)
  const starterChanged = (id: number) => canStart(sel[id]) && (starter[id] ?? null) !== (initialStarter[id] ?? null)
  const unsaved = Object.keys(sel).length !== Object.keys(initial).length || Object.entries(sel).some(([id, s]) => initial[Number(id)] !== s)
    || Object.keys(sel).some((id) => starterChanged(Number(id)))
  useEffect(() => {
    if (!pendingAck || unsaved) return
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: [slug, 'event', event.id] }), 20_000)
    return () => clearInterval(t)
  }, [pendingAck, unsaved, qc, slug, event.id])

  // Jugadores que quedan con Lesión y antes no la tenían: a sus padres les llega un aviso urgente al guardar.
  const newInjured = (roster.data ?? []).filter((p) => sel[p.id] === 'injured' && initial[p.id] !== 'injured')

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
  const toggleStarter = (id: number, v: boolean) => { setOk(false); setStarter((m) => ({ ...m, [id]: m[id] === v ? undefined : v })) }
  const starters = players.filter((p) => canStart(sel[p.id]) && starter[p.id] === true).length
  const bench = players.filter((p) => canStart(sel[p.id]) && starter[p.id] === false).length
  const missing = players.filter((p) => !sel[p.id]).length
  const counts = ATTENDANCE_ORDER.map((s) => [s, Object.values(sel).filter((v) => v === s).length] as const)
  const hasChanges = Object.keys(sel).length > 0 || Object.keys(initial).length > 0

  return (
    <div className="space-y-3">
      {ok && (
        <Alert tone="success">
          {event.is_draft
            ? 'Asistencia guardada. Los padres la verán en la App cuando publique el partido.'
            : 'Asistencia guardada y publicada. Los padres ya la ven en la App.'}
          {injuryNotified.length > 0 && ` Se envió el aviso urgente de lesión a los padres de ${listNames(injuryNotified)}.`}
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

      <ul className="space-y-2">
        {players.map((p) => (
          <li key={p.id} className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
            <span className="num w-7 shrink-0 text-center text-2xl">{p.jersey_number ?? '–'}</span>
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold">{p.full_name}</span>
                {(() => { const c = callupOf.get(p.id); return c && <PlayerArrival response={c.guardian_response} arrival={c.arrival_mode} departure={c.departure_mode} /> })()}
              </p>
              <p className="truncate text-xs text-muted">{p.position?.name ?? 'Sin posición'}</p>
              {canStart(sel[p.id]) && <LineupState a={event.attendance.find((a) => a.player_id === p.id)} changed={starterChanged(p.id)} />}
              {initial[p.id] === 'injured' && sel[p.id] === 'injured' && <InjuryAck at={event.attendance.find((a) => a.player_id === p.id)?.injury_acked_at ?? null} />}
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
              <div role="group" aria-label={`Titular o suplente: ${p.full_name}`} className="grid w-full grid-cols-2 gap-1 rounded-[10px] bg-[#e4e2e1] p-0.5 sm:ml-auto sm:w-[14.75rem]">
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
      <ArrivalLegend transport={event.callups.some((c) => c.arrival_mode || c.departure_mode)} />
      <p className="text-xs text-muted">A = asiste · NA = no asiste (con aviso) · L = lesión · NJ = no justificado · LT = llegó tarde</p>

      {isMatch && <LineupNotify event={event} dirty={dirty} />}

      <div className="sticky bottom-0 -mx-4 bg-paper/95 px-4 py-3 backdrop-blur">
        <button className="btn-primary min-h-12 w-full sm:w-auto" disabled={!dirty || save.isPending || !hasChanges} onClick={() => (event.is_draft && !newInjured.length ? save.mutate() : (save.reset(), setConfirm(true)))}>
          {save.isPending ? 'Publicando…' : 'Guardar y publicar asistencia'}
        </button>
        {missing > 0 && <p className="mt-1 text-xs text-black/60">Faltan {missing} por marcar (se guardan solo los marcados).</p>}
      </div>

      <ConfirmDialog open={confirm} title="¿Enviar la asistencia?" confirmLabel="Enviar" busy={save.isPending}
        onConfirm={() => save.mutate()} onCancel={() => setConfirm(false)}>
        {!event.is_draft && <>Se enviará un aviso a la App de los padres o encargados de cada jugador marcado ({Object.values(sel).filter(Boolean).length} jugador{Object.values(sel).filter(Boolean).length === 1 ? '' : 'es'}) con su asistencia.</>}
        {newInjured.length > 0 && (
          <div className="mt-3 flex gap-2 rounded-[10px] bg-warn-bg p-3 text-warn-ink">
            <BellRing className="mt-0.5 size-5 shrink-0" aria-hidden />
            <p><strong>Lesión:</strong> los padres de {listNames(newInjured.map((p) => p.first_name))} recibirán un <strong>aviso urgente</strong> ahora mismo{event.is_draft ? ', aunque la actividad siga en borrador' : ''}. La App se lo repetirá hasta que toquen «Enterado».</p>
          </div>
        )}
        <ErrorAlert error={save.error} />
      </ConfirmDialog>
    </div>
  )
}

/** "Ana", "Ana y Luis", "Ana, Luis y Sofía" */
function listNames(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`
}

/** Junto a una lesión ya guardada: si un padre ya confirmó el aviso urgente. */
function InjuryAck({ at }: { at: string | null }) {
  return at ? (
    <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-ok">
      <CheckCheck className="size-3.5" aria-hidden /> Padre enterado · {fmt(at, "d 'de' MMM, HH:mm")}
    </p>
  ) : (
    <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-warn-ink">
      <BellRing className="size-3.5" aria-hidden /> Aviso de lesión enviado · esperando «Enterado»
    </p>
  )
}

/** Bajo el nombre: si su titular/suplente ya se avisó a los padres. */
function LineupState({ a, changed }: { a?: EventDetail['attendance'][number]; changed: boolean }) {
  if (changed) return <p className="mt-0.5 text-xs font-semibold text-warn-ink">Sin guardar</p>
  if (typeof a?.is_starter !== 'boolean') return null
  if (a.lineup_pending) return <p className="mt-0.5 text-xs font-semibold text-warn-ink">{a.is_starter ? 'Titular' : 'Suplente'} · por avisar</p>
  return a.lineup_notified_at
    ? <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-ok"><CheckCheck className="size-3.5" aria-hidden /> {a.is_starter ? 'Titular' : 'Suplente'} · avisado {fmt(a.lineup_notified_at, 'HH:mm')}</p>
    : null
}

/** «Avisar alineación»: a cada padre, si su hijo empieza de titular o en la banca. Repetirlo avisa solo a quien cambió. */
function LineupNotify({ event, dirty }: { event: EventDetail; dirty: boolean }) {
  const [sent, setSent] = useState<{ notified: number; unchanged: number } | null>(null)
  const notify = usePcMutation<void, { notified: number; unchanged: number; notified_at: string }>({
    method: 'POST', path: `events/${event.id}/lineup-notify`, idempotent: true, body: () => ({}),
    invalidate: [['event', event.id]],
    onSuccess: (r) => setSent(r),
  })
  const pending = event.attendance.filter((a) => a.lineup_pending).length
  const marked = event.attendance.filter((a) => typeof a.is_starter === 'boolean').length
  const last = event.attendance.map((a) => a.lineup_notified_at).filter((x): x is string => !!x).sort().at(-1)
  const allowed = !event.is_draft && event.status !== 'cancelled' && !event.result_published_at

  return (
    <section aria-labelledby="lineup-h" className="card space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="lineup-h" className="title text-xl">Alineación</h2>
          <p className="text-sm text-muted">
            {!allowed ? (event.is_draft ? 'Publique el partido para avisar la alineación.' : 'Ya no se puede avisar la alineación de este partido.')
              : dirty ? 'Guarde la asistencia antes de avisar.'
              : !marked ? 'Marque Titular o Suplente y guarde para poder avisar.'
              : pending ? `${pending} ${pending === 1 ? 'cambio' : 'cambios'} por avisar.`
              : 'Todo avisado.'}
            {last && ` Último aviso: ${fmt(last, "d 'de' MMM, HH:mm")}.`}
          </p>
        </div>
        <button className="btn-primary" disabled={!allowed || dirty || !pending || notify.isPending} onClick={() => { setSent(null); notify.mutate() }}>
          <Megaphone className="size-5" aria-hidden /> {notify.isPending ? 'Avisando…' : 'Avisar alineación'}
        </button>
      </div>
      {sent && (
        <Alert tone="success">
          {sent.notified ? `Se avisó a los padres de ${sent.notified} ${sent.notified === 1 ? 'jugador' : 'jugadores'} si su hijo empieza de titular o en la banca.` : 'No había cambios por avisar.'}
        </Alert>
      )}
      <ErrorAlert error={notify.error} />
    </section>
  )
}
