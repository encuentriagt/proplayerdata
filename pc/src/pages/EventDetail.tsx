import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CalendarX, FileDown, MapPin, Pencil, Trash2 } from 'lucide-react'
import { capitalize, fmt } from '../lib/dates'
import { CHIP, EVENT_STATUS, EVENT_TYPE, EVENT_TYPE_COLOR, HOME_AWAY, eventTitle, penaltiesText, scoreLabel } from '../lib/labels'
import { isPendingSheet } from '../components/EventCard'
import { useOrg } from '../lib/org'
import { useEvent, usePcMutation, useRoster } from '../lib/queries'
import { buildMatchReport } from '../lib/eventReport'
import { usePrintDocument } from '../lib/usePrintDocument'
import { EventReportPrint, eventReportFileName } from './event/EventReportPrint'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Alert, ErrorAlert, Spinner } from '../components/ui'
import { CallupsTab } from './event/CallupsTab'
import { AttendanceTab } from './event/AttendanceTab'
import { MatchSheetTab } from './event/MatchSheetTab'

type Tab = 'convocatoria' | 'asistencia' | 'ficha'

export function EventDetailPage() {
  const { id } = useParams()
  const eventId = Number(id)
  const { slug, branding } = useOrg()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const ev = useEvent(eventId)
  const [confirm, setConfirm] = useState<null | 'cancel' | 'delete'>(null)
  const saved = (useLocation().state as { saved?: 'published' | 'draft'; called?: number } | null) ?? null
  const [confirmPublish, setConfirmPublish] = useState(false)
  // Informe (PDF) del partido o del entreno: se monta solo al imprimir.
  const roster = useRoster(ev.data?.team_id)
  const report = usePrintDocument((now) => (ev.data ? eventReportFileName(ev.data, now) : 'informe'))

  const cancel = usePcMutation({
    method: 'PATCH', path: `events/${eventId}`, body: () => ({ status: 'cancelled' }),
    invalidate: [['events'], ['event', eventId]], onSuccess: () => setConfirm(null),
  })
  const publish = usePcMutation({
    method: 'POST', path: `events/${eventId}/publish`, idempotent: true, body: () => ({}),
    invalidate: [['events'], ['event', eventId]], onSuccess: () => setConfirmPublish(false),
  })
  const remove = usePcMutation({
    method: 'DELETE', path: `events/${eventId}`, invalidate: [['events']],
    onSuccess: () => navigate(`/${slug}/calendario`, { replace: true }),
  })

  if (ev.isLoading) return <Spinner />
  if (ev.isError || !ev.data) return <ErrorAlert error={ev.error} />
  const e = ev.data

  const tabs: { key: Tab; label: string }[] = [
    { key: 'convocatoria', label: 'Convocatoria' },
    { key: 'asistencia', label: 'Asistencia' },
    ...(e.type === 'match' ? [{ key: 'ficha' as Tab, label: 'Ficha del partido' }] : []),
  ]
  const isPast = !!e.starts_at && new Date(e.starts_at) < new Date()
  // Publicar un borrador: fecha, rival (partido) y al menos un convocado. Se completa con "Editar".
  const publishMissing = [
    !e.starts_at && 'fecha y hora',
    !!e.starts_at && e.time_pending && 'hora',
    e.type === 'match' && !e.opponent_name && 'rival',
    e.type === 'match' && !e.callups.some((c) => c.status === 'called') && 'al menos un convocado',
  ].filter(Boolean) as string[]
  const canPublish = publishMissing.length === 0
  // Informe: partido con resultado publicado o entreno ya realizado (publicados y no cancelados).
  const canReport = !e.is_draft && e.status !== 'cancelled' && !!roster.data
    && ((e.type === 'match' && !!e.result_published_at) || (e.type === 'training' && isPast))
  const defaultTab: Tab = e.type === 'match' && isPast ? 'ficha' : isPast ? 'asistencia' : 'convocatoria'
  const requested = params.get('tab') as Tab | null
  const tab: Tab = requested && tabs.some((t) => t.key === requested) ? requested : defaultTab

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
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`chip ${EVENT_TYPE_COLOR[e.type]}`}>{e.type === 'training' ? 'Entreno' : EVENT_TYPE[e.type]}</span>
          {e.team_name && <Link to={`/${slug}/equipos/${e.team_id}`} className="chip bg-org-soft text-org-accent hover:brightness-95">{e.team_name}</Link>}
          {e.is_draft ? <span className={`chip ${CHIP.draft}`}>No publicado</span>
            : e.status === 'cancelled' ? <span className={`chip ${CHIP.cancelled}`}>Cancelado</span>
            : isPendingSheet(e) ? <span className={`chip ${CHIP.pendingSheet}`}>Ficha pendiente</span>
            : <span className={`chip ${e.status === 'finished' ? CHIP.ok : CHIP.neutral}`}>{EVENT_STATUS[e.status]}</span>}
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
            </div>
          )}
        </div>
        {e.notes && <p className="mt-2 whitespace-pre-line text-sm text-black/70">{e.notes}</p>}

        {canReport && (
          <div className="mt-3">
            <button className="btn-secondary" onClick={report.print}>
              <FileDown className="size-4" aria-hidden /> Descargar informe {e.type === 'match' ? 'del partido' : 'del entreno'}
            </button>
          </div>
        )}

        {/* Borrar: un borrador se borra directo; uno publicado primero se cancela (avisa a los padres) y luego se borra.
            Con resultado publicado no se borra (event_has_result). */}
        {(e.status === 'scheduled' || (e.status === 'cancelled' && !e.result_published_at)) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {e.status === 'scheduled' && (
              <>
                <Link to={`/${slug}/eventos/${e.id}/editar`} className="btn-secondary"><Pencil className="size-4" aria-hidden /> Editar</Link>
                <button className="btn-secondary" onClick={() => setConfirm('cancel')}><CalendarX className="size-4" aria-hidden /> Cancelar actividad</button>
              </>
            )}
            {!e.result_published_at && (e.is_draft || e.status === 'cancelled') && (
              <button className="btn-ghost text-red-700" onClick={() => setConfirm('delete')}><Trash2 className="size-4" aria-hidden /> Borrar</button>
            )}
            {!e.result_published_at && !e.is_draft && e.status === 'scheduled' && (
              <p className="w-full text-sm text-black/60">Para borrarlo, primero cancele la actividad (se avisará a los padres).</p>
            )}
          </div>
        )}
      </div>

      {e.status !== 'cancelled' && (
        <>
          {/* Pestañas subrayadas (diseño) */}
          <div role="tablist" aria-label="Secciones del evento" className="sticky top-[60px] z-10 -mx-4 mb-5 flex gap-6 overflow-x-auto border-b border-line bg-paper px-4 lg:top-0">
            {tabs.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} aria-controls={`panel-${t.key}`}
                onClick={() => setParams({ tab: t.key }, { replace: true })}
                className={`-mb-px min-h-12 shrink-0 border-b-[3px] px-0.5 ${tab === t.key ? 'border-org-accent font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`}>
            {tab === 'convocatoria' && <CallupsTab event={e} />}
            {tab === 'asistencia' && <AttendanceTab event={e} />}
            {tab === 'ficha' && (e.is_draft
              ? <Alert tone="info">Publique el partido para poder llenar la ficha.</Alert>
              : <MatchSheetTab event={e} />)}
          </div>
        </>
      )}

      <ConfirmDialog open={confirmPublish} title="¿Publicar este partido?" confirmLabel="Publicar" busy={publish.isPending}
        onConfirm={() => publish.mutate()} onCancel={() => setConfirmPublish(false)}>
        Aparecerá en la App y se avisará a los padres de los {e.callups.filter((c) => c.status === 'called').length} convocados{e.type === 'match' && e.callups.some((c) => c.status === 'not_called') ? ` y de los ${e.callups.filter((c) => c.status === 'not_called').length} no convocados` : ''}.
        <ErrorAlert error={publish.error} />
      </ConfirmDialog>
      <ConfirmDialog open={confirm === 'cancel'} title="¿Cancelar esta actividad?" confirmLabel="Sí, cancelar" danger
        busy={cancel.isPending} onConfirm={() => cancel.mutate()} onCancel={() => setConfirm(null)}>
        {e.is_draft ? 'Es un borrador: no se avisará a nadie.' : 'Se avisará a los padres de los jugadores convocados.'}
        <ErrorAlert error={cancel.error} />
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
