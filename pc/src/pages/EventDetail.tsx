import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CalendarX, Check, ChevronDown, FileDown, Flag, Lock, MapPin, Pencil, SlidersHorizontal, ThumbsDown, Trophy, Trash2 } from 'lucide-react'
import { capitalize, fmt } from '../lib/dates'
import { CHIP, EVENT_STATUS, EVENT_TYPE, EVENT_TYPE_COLOR, HOME_AWAY, eventTitle, forfeitText, penaltiesText, scoreLabel } from '../lib/labels'
import { isPendingSheet } from '../components/EventCard'
import { useOrg } from '../lib/org'
import { useEvent, usePcMutation } from '../lib/queries'
import { audienceLabel, useEventRoster } from '../lib/openTraining'
import { buildMatchReport } from '../lib/eventReport'
import { usePrintDocument } from '../lib/usePrintDocument'
import { STEP_LABEL, missingStep, stepDone } from '../lib/eventSteps'
import { EventReportPrint, eventReportFileName } from './event/EventReportPrint'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { SlideToConfirm } from '../components/SlideToConfirm'
import { clearDraft } from '../lib/matchSheet'
import { Alert, ErrorAlert, Spinner } from '../components/ui'
import { CallupsTab } from './event/CallupsTab'
import { AttendanceTab } from './event/AttendanceTab'
import { MatchSheetTab } from './event/MatchSheetTab'
import { TrainingRatingsTab } from './event/TrainingRatingsTab'

type Tab = 'convocatoria' | 'asistencia' | 'ficha' | 'evaluacion'

export function EventDetailPage() {
  const { id } = useParams()
  const eventId = Number(id)
  const { slug, branding, role, can } = useOrg()
  // Borrar: solo el admin; el coach (y el director) solo cancelan.
  const canDelete = can.delete_events ?? role === 'org_admin'
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const ev = useEvent(eventId)
  const [confirm, setConfirm] = useState<null | 'cancel' | 'delete'>(null)
  const saved = (useLocation().state as { saved?: 'published' | 'draft'; called?: number } | null) ?? null
  const [confirmPublish, setConfirmPublish] = useState(false)
  // Aviso «llene primero el paso anterior» (paso bloqueado)
  const [lockPopup, setLockPopup] = useState<Tab | null>(null)
  // Informe (PDF) del partido o del entreno: se monta solo al imprimir.
  const roster = useEventRoster(ev.data)
  const report = usePrintDocument((now) => (ev.data ? eventReportFileName(ev.data, now) : 'informe'))

  const cancel = usePcMutation({
    method: 'PATCH', path: `events/${eventId}`, body: () => ({ status: 'cancelled' }),
    invalidate: [['events'], ['event', eventId]], onSuccess: () => setConfirm(null),
  })
  // Entreno de una serie (v1.43): cancelar solo este, de aquí en adelante o todos los futuros. Un solo aviso a los padres.
  const [cancelScope, setCancelScope] = useState<'one' | 'from' | 'all'>('one')
  const [seriesCancelled, setSeriesCancelled] = useState<number | null>(null)
  const cancelSeries = usePcMutation<'from' | 'all', { count: number }>({
    method: 'POST', path: () => `events/series/${ev.data?.series_id}/cancel`, idempotent: true,
    body: (scope) => (scope === 'from' ? { from_event_id: eventId } : {}),
    invalidate: [['events'], ['event', eventId]],
    onSuccess: (r) => { setConfirm(null); setSeriesCancelled(r.count) },
  })
  const publish = usePcMutation({
    method: 'POST', path: `events/${eventId}/publish`, idempotent: true, body: () => ({}),
    invalidate: [['events'], ['event', eventId]], onSuccess: () => setConfirmPublish(false),
  })
  // Ganar / perder por default (no se presentó un equipo): publica el resultado 3–0 o 0–3 sin alineación ni estadísticas.
  // `forfeit` lo guarda la API cuando lo soporte (hoy lo ignora); el marcador ya queda publicado.
  const [forfeit, setForfeit] = useState<null | 'win' | 'loss'>(null)
  const forfeitSave = usePcMutation<'win' | 'loss'>({
    method: 'PUT', path: `events/${eventId}/match-sheet`, idempotent: true,
    body: (f) => ({ score_us: f === 'win' ? 3 : 0, score_them: f === 'win' ? 0 : 3, publish: true, lineup: [], actions: [], shootout: null, forfeit: f }),
    invalidate: [['events'], ['event', eventId]],
    onSuccess: () => { clearDraft(slug, eventId); setForfeit(null) },
  })
  const remove = usePcMutation({
    method: 'DELETE', path: `events/${eventId}`, invalidate: [['events']],
    onSuccess: () => navigate(`/${slug}/calendario`, { replace: true }),
  })

  if (ev.isLoading) return <Spinner />
  if (ev.isError || !ev.data) return <ErrorAlert error={ev.error} />
  const e = ev.data

  // Entreno (pedido del dueño): sin asistencia; 1 Convocatoria → 2 Ficha del entreno (solo la evaluación del coach).
  // Partido: 1 Convocatoria → 2 Asistencia → 3 Ficha del partido. Otras actividades: Convocatoria y Asistencia.
  const isTraining = e.type === 'training'
  const inSeries = isTraining && !!e.series_id && !e.is_draft
  const tabs: { key: Tab; label: string }[] = isTraining
    ? [{ key: 'convocatoria', label: 'Convocatoria' }, { key: 'evaluacion', label: STEP_LABEL.evaluacion }]
    : [
        { key: 'convocatoria', label: 'Convocatoria' },
        { key: 'asistencia', label: 'Asistencia' },
        ...(e.type === 'match' ? [{ key: 'ficha' as Tab, label: 'Ficha del partido' }] : []),
      ]
  const stepNumber = (t: Tab) => tabs.findIndex((x) => x.key === t) + 1
  const isPast = !!e.starts_at && new Date(e.starts_at) < new Date()
  // Publicar un borrador: fecha, rival (partido) y al menos un convocado. Se completa con "Editar".
  const publishMissing = [
    !e.starts_at && 'fecha y hora',
    !!e.starts_at && e.time_pending && 'hora',
    e.type === 'match' && !e.opponent_name && 'rival',
    e.type === 'match' && !e.callups.some((c) => c.status === 'called') && 'al menos un convocado',
  ].filter(Boolean) as string[]
  const canPublish = publishMissing.length === 0
  // Informe: solo partidos publicados; se habilita al finalizar el partido (resultado publicado).
  // Los entrenos no llevan informe por entreno: tendrán un reporte semanal (pendiente).
  const showReport = !e.is_draft && e.status !== 'cancelled' && e.type === 'match'
  const reportReady = !!e.result_published_at
  const canReport = showReport && reportReady && !!roster.data
  // Ganar / perder por default: partidos publicados sin resultado todavía.
  const canForfeit = e.type === 'match' && !e.is_draft && e.status === 'scheduled' && !e.result_published_at
  // Pasos (ver `tabs`). Se puede ver un paso, pero no editarlo sin el anterior.
  const lockOf = (t: Tab) => missingStep(e, t)
  const wanted: Tab = !isPast ? 'convocatoria' : e.type === 'match' ? 'ficha' : isTraining ? 'evaluacion' : 'asistencia'
  const defaultTab: Tab = lockOf(wanted) ?? wanted
  const requested = params.get('tab') as Tab | null
  const tab: Tab = requested && tabs.some((t) => t.key === requested) ? requested : defaultTab
  const locked = lockOf(tab)
  const goTo = (t: Tab) => { setParams({ tab: t }, { replace: true }); if (lockOf(t)) setLockPopup(t) }

  return (
    <>
      {report.printAt && canReport && (
        <div className="hidden print:block">
          <EventReportPrint branding={branding} event={e} report={buildMatchReport(e, roster.data!)} generatedAt={report.printAt} />
        </div>
      )}
      <div className="print:hidden">
      {saved && !(saved.saved === 'draft' && !e.is_draft) && (
        <div className="mb-4">
          {saved.saved === 'published' ? (
            <Alert tone="success">
              Partido publicado.{' '}
              {saved.called ? `Se avisó en la App a los padres de ${saved.called} convocado${saved.called === 1 ? '' : 's'}.` : 'Aún no tiene convocados: puede convocar desde la pestaña Convocatoria.'}
            </Alert>
          ) : (
            <Alert tone="info">Borrador guardado. No se avisó a nadie y los padres no lo ven en la App.</Alert>
          )}
        </div>
      )}
      {seriesCancelled !== null && (
        <div className="mb-4"><Alert tone="success">{seriesCancelled === 1 ? 'Se canceló 1 entreno' : `Se cancelaron ${seriesCancelled} entrenos`} de la serie. Los padres recibieron un solo aviso.</Alert></div>
      )}
      {e.is_draft && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-stone-200 p-3">
          <span className="chip bg-stone-600 text-white">No publicado</span>
          <p className="flex-1 text-sm">Es un borrador: los padres no lo ven en la App y no se ha avisado a nadie.</p>
          {canPublish ? (
            <button className="btn-primary" onClick={() => { publish.reset(); setConfirmPublish(true) }}>Publicar</button>
          ) : (
            <span className="flex flex-col items-end gap-1">
              <button className="btn-primary" disabled title="Para publicar, convoque al menos a un jugador">Publicar</button>
              <span className="text-xs text-amber-900">Para publicar falta: {publishMissing.join(', ')}.</span>
            </span>
          )}
        </div>
      )}
      <div className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`chip ${EVENT_TYPE_COLOR[e.type]}`}>{e.type === 'training' ? 'Entreno' : EVENT_TYPE[e.type]}</span>
          {e.team_name && <Link to={`/${slug}/equipos/${e.team_id}`} className="chip bg-org-soft text-org-accent hover:brightness-95">{e.team_name}</Link>}
          {!e.team_name && audienceLabel(e) && <span className="chip bg-org-soft text-org-accent">{audienceLabel(e)}</span>}
          {e.is_draft ? <span className={`chip ${CHIP.draft}`}>No publicado</span>
            : e.status === 'cancelled' ? <span className={`chip ${CHIP.cancelled}`}>Cancelado</span>
            : isPendingSheet(e) ? <span className={`chip ${CHIP.pendingSheet}`}>Ficha pendiente</span>
            : <span className={`chip ${e.status === 'finished' ? CHIP.ok : CHIP.neutral}`}>{EVENT_STATUS[e.status]}</span>}
        </div>
        {e.status === 'scheduled' && (
          <OptionsMenu label={e.type === 'match' ? 'Opciones del partido' : e.type === 'training' ? 'Opciones del entreno' : 'Opciones de la actividad'}>
            {(close) => (
              <>
                <Link role="menuitem" to={`/${slug}/eventos/${e.id}/editar`} className={MENU_ITEM}><Pencil className="size-4" aria-hidden /> Editar</Link>
                <button role="menuitem" className={MENU_ITEM} onClick={() => { close(); cancel.reset(); cancelSeries.reset(); setCancelScope('one'); setConfirm('cancel') }}><CalendarX className="size-4" aria-hidden /> {e.type === 'training' ? 'Cancelar entreno' : e.type === 'match' ? 'Cancelar partido' : 'Cancelar actividad'}</button>
                {canForfeit && (
                  <>
                    <div className="my-1 border-t border-line" role="separator" />
                    <button role="menuitem" className={MENU_ITEM} onClick={() => { close(); forfeitSave.reset(); setForfeit('win') }}><Trophy className="size-4" aria-hidden /> Ganar por default</button>
                    <button role="menuitem" className={`${MENU_ITEM} text-red-700`} onClick={() => { close(); forfeitSave.reset(); setForfeit('loss') }}><ThumbsDown className="size-4" aria-hidden /> Perder por default</button>
                  </>
                )}
                {canDelete && e.is_draft && (
                  <>
                    <div className="my-1 border-t border-line" role="separator" />
                    <button role="menuitem" className={`${MENU_ITEM} text-red-700`} onClick={() => { close(); setConfirm('delete') }}><Trash2 className="size-4" aria-hidden /> Borrar</button>
                  </>
                )}
                {canDelete && !e.is_draft && !e.result_published_at && (
                  <p className="max-w-64 px-3 pb-1 pt-2 text-xs text-black/60">Para borrarlo, primero cancélelo (se avisará a los padres).</p>
                )}
              </>
            )}
          </OptionsMenu>
        )}
        </div>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={`title text-[36px] sm:text-[48px] ${e.status === 'cancelled' ? 'line-through opacity-60' : ''}`}>{eventTitle(e)}</h1>
            <p className="mt-1.5 text-muted">
              {e.starts_at
                ? e.time_pending
                  ? `${capitalize(fmt(e.starts_at, "EEEE d 'de' MMMM"))} · Hora por definir`
                  : capitalize(fmt(e.starts_at, "EEEE d 'de' MMMM, HH:mm"))
                : 'Sin fecha todavía'}
              {e.ends_at && ` – ${fmt(e.ends_at, 'HH:mm')}`}
              {e.home_away && e.type === 'match' && ` · ${HOME_AWAY[e.home_away]}`}
            </p>
            {e.location && <p className="flex items-center gap-1 text-muted"><MapPin className="size-4" aria-hidden />{e.location}</p>}
          </div>
          {e.status === 'finished' && e.score_us !== null && (
            <div className="text-right" role="img" aria-label={scoreLabel(e)}>
              <p className="font-display text-5xl font-extrabold italic">{e.score_us}–{e.score_them}</p>
              {e.shootout && <p className="mt-1 text-sm font-semibold text-muted">{penaltiesText(e)}</p>}
              {e.forfeit && <p className="mt-1 text-sm font-semibold text-muted">{forfeitText(e)}</p>}
            </div>
          )}
        </div>
        {e.notes && <p className="mt-2 whitespace-pre-line text-sm text-black/70">{e.notes}</p>}

        {showReport && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <button className="btn-secondary" disabled={!canReport} onClick={report.print}>
              <FileDown className="size-4" aria-hidden /> Descargar informe {e.type === 'match' ? 'del partido' : 'del entreno'}
            </button>
            {!reportReady && <span className="text-sm text-muted">Disponible al finalizar el partido.</span>}
          </div>
        )}

        {/* Borrar: un borrador se borra directo; uno publicado primero se cancela (avisa a los padres) y luego se borra.
            Con resultado publicado no se borra (event_has_result). */}
        {canDelete && !e.result_published_at && e.status === 'cancelled' && (
          <div className="mt-3">
            <button className="btn-ghost text-red-700" onClick={() => setConfirm('delete')}><Trash2 className="size-4" aria-hidden /> Borrar</button>
          </div>
        )}
      </div>

      {e.status !== 'cancelled' && (
        <>
          {/* Pestañas subrayadas (diseño) */}
          <div role="tablist" aria-label="Secciones del evento" className="sticky top-[60px] z-10 -mx-4 mb-5 flex gap-6 overflow-x-auto border-b border-line bg-paper px-4 lg:top-0">
            {tabs.map((t) => {
              const n = stepNumber(t.key)
              const done = stepDone(e, t.key)
              const lock = lockOf(t.key)
              return (
                <button key={t.key} role="tab" aria-selected={tab === t.key} aria-controls={`panel-${t.key}`}
                  aria-label={`Paso ${n}: ${t.label}${done ? ' (listo)' : ''}${lock ? ' (bloqueado)' : ''}`}
                  onClick={() => goTo(t.key)}
                  className={`-mb-px inline-flex min-h-12 shrink-0 items-center gap-2 border-b-[3px] px-0.5 ${tab === t.key ? 'border-org-accent font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
                  <span aria-hidden className={`grid size-6 place-items-center rounded-full text-xs font-bold ${done ? 'bg-ok text-white' : tab === t.key ? 'bg-org text-on-org' : 'bg-black/10 text-ink'}`}>
                    {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
                  </span>
                  {t.label}
                  {lock && <Lock className="size-3.5 text-muted" aria-hidden />}
                </button>
              )
            })}
          </div>
          <div role="tabpanel" id={`panel-${tab}`}>
            {locked && (
              <div className="mb-4">
                <Alert tone="warning">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span>Solo lectura: primero llene el paso {stepNumber(locked)} ({STEP_LABEL[locked]}).</span>
                    <button className="btn-secondary min-h-10 text-sm" onClick={() => goTo(locked)}>Ir a {STEP_LABEL[locked]}</button>
                  </span>
                </Alert>
              </div>
            )}
            {/* Paso bloqueado: se ve, pero no se puede editar; tocarlo abre el aviso */}
            <div className="relative">
              <div inert={!!locked} className={locked ? 'opacity-60' : undefined} data-testid="paso-contenido">
                {tab === 'convocatoria' && <CallupsTab event={e} />}
                {tab === 'asistencia' && <AttendanceTab event={e} />}
                {tab === 'ficha' && (e.is_draft
                  ? <Alert tone="info">Publique el partido para poder llenar la ficha.</Alert>
                  : <MatchSheetTab event={e} />)}
                {tab === 'evaluacion' && <TrainingRatingsTab event={e} />}
              </div>
              {locked && <button type="button" className="absolute inset-0 z-10 cursor-not-allowed" aria-label={`Paso bloqueado: primero llene ${STEP_LABEL[locked]}`} onClick={() => setLockPopup(tab)} />}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog open={!!lockPopup && !!lockOf(lockPopup)} title={lockPopup && lockOf(lockPopup) ? `Primero llene el paso ${stepNumber(lockOf(lockPopup)!)}: ${STEP_LABEL[lockOf(lockPopup)!]}` : ''}
        confirmLabel={lockPopup && lockOf(lockPopup) ? `Ir a ${STEP_LABEL[lockOf(lockPopup)!]}` : 'Ir'} cancelLabel="Solo ver"
        onConfirm={() => { const need = lockPopup && lockOf(lockPopup); setLockPopup(null); if (need) setParams({ tab: need }, { replace: true }) }}
        onCancel={() => setLockPopup(null)}>
        {lockPopup && lockOf(lockPopup) === 'convocatoria'
          ? 'Para llenar este paso, primero guarde la convocatoria (al menos un convocado). Puede ver este paso, pero no editarlo.'
          : 'Para llenar la ficha del partido, primero guarde la asistencia de todos los convocados, con Titular o Suplente para quien llegó. Puede ver la ficha, pero no editarla.'}
      </ConfirmDialog>
      <ConfirmDialog open={confirmPublish} title="¿Publicar este partido?" confirmLabel="Publicar" busy={publish.isPending}
        onConfirm={() => publish.mutate()} onCancel={() => setConfirmPublish(false)}>
        Aparecerá en la App y se avisará a los padres de los {e.callups.filter((c) => c.status === 'called').length} convocados{e.type === 'match' && e.callups.some((c) => c.status === 'not_called') ? ` y de los ${e.callups.filter((c) => c.status === 'not_called').length} no convocados` : ''}.
        <ErrorAlert error={publish.error} />
      </ConfirmDialog>
      <ForfeitDialog kind={forfeit} opponent={e.opponent_name} busy={forfeitSave.isPending} error={forfeitSave.error}
        onConfirm={() => forfeit && forfeitSave.mutate(forfeit)} onCancel={() => setForfeit(null)} />
      <ConfirmDialog open={confirm === 'cancel'} title={e.type === 'training' ? '¿Cancelar este entreno?' : e.type === 'match' ? '¿Cancelar este partido?' : '¿Cancelar esta actividad?'} confirmLabel="Sí, cancelar" danger
        busy={cancel.isPending || cancelSeries.isPending} onConfirm={() => (inSeries && cancelScope !== 'one' ? cancelSeries.mutate(cancelScope) : cancel.mutate())} onCancel={() => setConfirm(null)}>
        {inSeries && (
          <fieldset className="mb-3 space-y-1.5">
            <legend className="sr-only">Qué entrenos cancelar</legend>
            {([['one', 'Solo este entreno'], ['from', 'Este y los siguientes de la serie'], ['all', 'Toda la serie (los que faltan)']] as const).map(([k, label]) => (
              <label key={k} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 ring-1 ${cancelScope === k ? 'bg-org-soft ring-org' : 'ring-black/15'}`}>
                <input type="radio" name="cancel-scope" className="size-4 accent-[var(--org-accent)]" checked={cancelScope === k} onChange={() => setCancelScope(k)} />
                <span className="font-semibold text-ink">{label}</span>
              </label>
            ))}
          </fieldset>
        )}
        {e.is_draft ? 'Es un borrador: no se avisará a nadie.' : inSeries && cancelScope !== 'one' ? 'Los padres de los convocados recibirán un solo aviso por todos los entrenos cancelados.' : 'Se avisará a los padres de los jugadores convocados.'}
        <ErrorAlert error={cancel.error ?? cancelSeries.error} />
      </ConfirmDialog>
      <ConfirmDialog open={confirm === 'delete'} title="¿Borrar esta actividad?" confirmLabel="Borrar" danger
        busy={remove.isPending} onConfirm={() => remove.mutate()} onCancel={() => setConfirm(null)}>
        {e.status === 'cancelled' ? 'Ya se avisó a los padres que se canceló. ' : ''}Esta acción no se puede deshacer.
        <ErrorAlert error={remove.error} />
      </ConfirmDialog>
      </div>
    </>
  )
}

const MENU_ITEM = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[15px] font-semibold hover:bg-black/5 focus-visible:bg-black/5 focus-visible:outline-none'

/** Menú desplegable a la derecha («Opciones del partido»): se cierra al tocar fuera, con Escape o al elegir. */
function OptionsMenu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (ev: PointerEvent) => { if (!ref.current?.contains(ev.target as Node)) setOpen(false) }
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button className="btn-secondary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <SlidersHorizontal className="size-4" aria-hidden /> {label} <ChevronDown className={`size-4 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={label} className="absolute right-0 top-full z-30 mt-1.5 min-w-60 rounded-xl border border-line bg-white p-1.5 shadow-lg">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

/** Aviso de ganar / perder por default: se confirma deslizando (no con un toque). */
function ForfeitDialog({ kind, opponent, busy, error, onConfirm, onCancel }: {
  kind: null | 'win' | 'loss'; opponent: string | null; busy: boolean; error: unknown; onConfirm: () => void; onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (kind && !d.open) d.showModal?.()
    if (!kind && d.open) d.close()
  }, [kind])
  const win = kind === 'win'
  return (
    <dialog ref={ref} onCancel={(ev) => { ev.preventDefault(); if (!busy) onCancel() }} aria-labelledby="forfeit-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl p-0 backdrop:bg-black/50">
      {kind && (
        <div className="space-y-4 p-5">
          <h2 id="forfeit-title" className="flex items-center gap-2 text-lg font-bold">
            <Flag className="size-5" aria-hidden /> {win ? 'Ganar por default' : 'Perder por default'}
          </h2>
          <Alert tone="warning" title={`Se ${win ? 'ganará' : 'perderá'} por default. Confirme para continuar.`}>
            Se publica el resultado {win ? '3–0' : '0–3'}{opponent ? ` contra ${opponent}` : ''}, sin alineación ni estadísticas, y se avisa a los padres. Después solo se puede corregir desde la ficha.
          </Alert>
          <ErrorAlert error={error} />
          {/* key: al reabrir, el deslizador vuelve al inicio */}
          <SlideToConfirm key={`${kind}-${!!error}`} danger={!win} disabled={busy} label={busy ? 'Publicando…' : 'Deslice para confirmar'} onConfirm={onConfirm} />
          <div className="flex justify-end">
            <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancelar</button>
          </div>
        </div>
      )}
    </dialog>
  )
}
