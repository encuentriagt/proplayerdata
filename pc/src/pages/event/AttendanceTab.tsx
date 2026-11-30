import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { fmt } from '../../lib/dates'
import { useOrg } from '../../lib/org'
import { ATTENDANCE, ATTENDANCE_ORDER } from '../../lib/labels'
import { usePcMutation, useRoster } from '../../lib/queries'
import type { AttendanceStatus, EventDetail } from '../../lib/types'
import { BellRing, Check, CheckCheck, X } from 'lucide-react'
import { Alert, Empty, ErrorAlert, Spinner } from '../../components/ui'
import { ConfirmDialog } from '../../components/ConfirmDialog'

export function AttendanceTab({ event }: { event: EventDetail }) {
  const roster = useRoster(event.team_id)
  const initial = useMemo(() => Object.fromEntries(event.attendance.map((a) => [a.player_id, a.status])) as Record<number, AttendanceStatus>, [event.attendance])
  // Sin clave = sin marcar. Se puede quitar una marca tocando de nuevo el botón elegido.
  const [sel, setSel] = useState<Partial<Record<number, AttendanceStatus>>>(initial)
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
        ...Object.entries(sel).filter(([, s]) => s).map(([id, status]) => ({ player_id: Number(id), status })),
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
  const unsaved = Object.keys(sel).length !== Object.keys(initial).length || Object.entries(sel).some(([id, s]) => initial[Number(id)] !== s)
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
  const dirty = players.some((p) => sel[p.id] !== initial[p.id])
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
      <button className="btn min-h-10 w-full border border-ink bg-transparent text-ink hover:bg-black/5" onClick={allPresent}>
        <Check className="size-4" aria-hidden /> Todos asisten
      </button>

      <ul className="space-y-2">
        {players.map((p) => (
          <li key={p.id} className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
            <span className="num w-7 shrink-0 text-center text-2xl">{p.jersey_number ?? '–'}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{p.full_name}</p>
              <p className="truncate text-xs text-muted">{p.position?.name ?? 'Sin posición'}</p>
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
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">A = asiste · NA = no asiste (con aviso) · L = lesión · NJ = no justificado · LT = llegó tarde</p>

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
