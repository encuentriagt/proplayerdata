import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router-dom'
import { addDays, startOfMonth } from 'date-fns'
import { ChevronDown, Download } from 'lucide-react'
import { fmt, nowGt, ymd } from '../../lib/dates'
import { useOrg } from '../../lib/org'
import { useAttendanceReport, useOrgSports, useSeasons } from '../../lib/queries'
import type { AttendanceReportCoach, AttendanceReportEvent, EventType } from '../../lib/types'
import { Empty, ErrorAlert, Spinner } from '../../components/ui'
import { AttendanceReportPrint } from './AttendanceReportPrint'
import { seasonTitle } from '../../lib/seasons'

// 'season' = la actual; `season:{id}` = otra temporada
type Period = 'season' | `season:${number}` | 'month' | 'last30' | 'custom'
type Kind = EventType | 'all'

// «Todas» = partidos y entrenos (las actividades de tipo «otra» no cuentan en el reporte).
const KIND_LABEL: Record<Kind, string> = { match: 'Partidos', training: 'Entrenos', other: 'Otras', all: 'Partidos y entrenos' }
const UNIT: Record<Kind, string> = { match: 'partidos', training: 'entrenos', other: 'actividades', all: 'actividades' }
const day = (d: string) => fmt(`${d}T12:00:00-06:00`, "d 'de' MMM yyyy")

/**
 * Dashboard del admin: en cuántas actividades ya jugadas cada coach registró y publicó la asistencia
 * (asiste, no asiste, lesión, no justificado, llegó tarde) y en cuáles falta. Se descarga en PDF (imprimir → Guardar como PDF).
 */
/** Nombre del archivo del reporte: reporte_asistencia_ + fecha de descarga (hora de Guatemala). */
export function reportFileName(d: Date): string {
  return `reporte_asistencia_${fmt(d, 'yyyy-MM-dd')}`
}

export function AdminDashboard() {
  const { branding } = useOrg()
  const seasons = useSeasons()
  const sports = useOrgSports()
  const today = ymd(nowGt())
  const current = seasons.data?.find((s) => s.is_current)
  // Temporadas que ya empezaron (la actual primero; luego la más reciente)
  const started = (seasons.data ?? []).filter((s) => s.is_current || (s.starts_on && s.starts_on <= today))
    .sort((a, b) => Number(b.is_current) - Number(a.is_current) || (b.starts_on ?? '').localeCompare(a.starts_on ?? ''))

  const [period, setPeriod] = useState<Period>('season')
  const [custom, setCustom] = useState({ from: ymd(addDays(nowGt(), -30)), to: today })
  const [kind, setKind] = useState<Kind>('match')
  const [sportId, setSportId] = useState<number | ''>('')
  const [open, setOpen] = useState<Set<number>>(new Set())
  // El PDF solo se monta mientras se imprime (botón o Ctrl+P): así no duplica textos en pantalla.
  const [printAt, setPrintAt] = useState<Date | null>(null)

  const range = useMemo(() => {
    if (period === 'month') return { from: ymd(startOfMonth(nowGt())), to: today }
    if (period === 'last30') return { from: ymd(addDays(nowGt(), -30)), to: today }
    if (period === 'custom') return custom
    // Temporada: desde su inicio hasta hoy (o su fin, si ya terminó). Sin fechas: últimos 30 días.
    const se = period === 'season' ? current : seasons.data?.find((s) => `season:${s.id}` === period)
    if (se?.starts_on) return { from: se.starts_on, to: se.ends_on && se.ends_on < today ? se.ends_on : today }
    return { from: ymd(addDays(nowGt(), -30)), to: today }
  }, [period, custom, current, seasons.data, today])

  // La API acepta hasta 400 días (una temporada completa); con fechas a elegir se avisa antes de pedir.
  const days = Math.round((Date.parse(`${range.to}T12:00:00Z`) - Date.parse(`${range.from}T12:00:00Z`)) / 864e5)
  const tooLong = days > 400
  const report = useAttendanceReport({ from: tooLong ? '' : range.from, to: range.to, type: kind === 'all' ? undefined : kind, sport_id: sportId || undefined })

  // «Descargar reporte»: impresión del navegador (Guardar como PDF) con el diseño de AttendanceReportPrint.
  // El navegador usa el título de la página como nombre del archivo: reporte_asistencia_2026-12-03.pdf
  const savedTitle = useRef<string | null>(null)
  const startPrint = () => {
    const now = new Date()
    if (savedTitle.current === null) savedTitle.current = document.title
    document.title = reportFileName(now)
    flushSync(() => setPrintAt(now))
  }
  useEffect(() => {
    const after = () => {
      if (savedTitle.current !== null) { document.title = savedTitle.current; savedTitle.current = null }
      setPrintAt(null)
    }
    window.addEventListener('beforeprint', startPrint)
    window.addEventListener('afterprint', after)
    return () => { window.removeEventListener('beforeprint', startPrint); window.removeEventListener('afterprint', after); after() }
  }, [])
  const downloadPdf = () => { startPrint(); window.print() }

  const data = report.data
  const eventsBy = useMemo(() => {
    const m = new Map<number, AttendanceReportEvent[]>()
    // Todas las actividades de cada coach: se muestran separadas en «Ingresadas» y «No ingresadas».
    for (const e of data?.events ?? []) {
      for (const id of e.coach_ids) m.set(id, [...(m.get(id) ?? []), e])
    }
    m.forEach((list) => list.sort((a, b) => b.starts_at.localeCompare(a.starts_at)))
    return m
  }, [data])
  const toggle = (id: number) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const periodText = `${day(range.from)} – ${day(range.to)}`
  const sportName = sportId ? sports.data?.find((s) => s.id === sportId)?.name : null

  return (
    <div className="space-y-5">
      {/* PDF: diseño propio, solo al imprimir */}
      {printAt && data && !tooLong && (
        <div className="hidden print:block">
          <AttendanceReportPrint branding={branding} data={data} eventsBy={eventsBy} generatedAt={printAt}
            filters={{ kindLabel: KIND_LABEL[kind], unit: UNIT[kind], sport: sportName ?? 'Todos', from: range.from, to: range.to, periodText }} />
        </div>
      )}

      <div className="space-y-5 print:hidden">
      <div>
        <h2 className="title text-2xl">Asistencia registrada por coach</h2>
        <p className="text-sm text-muted">Actividades ya jugadas y publicadas: en cuántas el coach marcó y publicó la asistencia de los convocados y en cuáles falta.</p>
      </div>

      {/* Filtros */}
      <div className="card flex flex-wrap items-end gap-3 p-3 print:hidden">
        <label className="text-sm">
          <span className="label">Periodo</span>
          <select className="input min-h-11" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            <option value="season">{current ? `${seasonTitle(current)} (actual)` : 'Temporada actual'}</option>
            {started.filter((s) => !s.is_current).map((s) => <option key={s.id} value={`season:${s.id}`}>{seasonTitle(s)}</option>)}
            <option value="month">Este mes</option>
            <option value="last30">Últimos 30 días</option>
            <option value="custom">Elegir fechas</option>
          </select>
        </label>
        {period === 'custom' && <>
          <label className="text-sm"><span className="label">Desde</span>
            <input type="date" className="input min-h-11" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></label>
          <label className="text-sm"><span className="label">Hasta</span>
            <input type="date" className="input min-h-11" value={custom.to} min={custom.from} max={today} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></label>
        </>}
        <label className="text-sm">
          <span className="label">Actividades</span>
          <select className="input min-h-11" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="match">Partidos</option>
            <option value="training">Entrenos</option>
            <option value="all">Partidos y entrenos</option>
          </select>
        </label>
        {(sports.data?.length ?? 0) > 1 && (
          <label className="text-sm">
            <span className="label">Deporte</span>
            <select className="input min-h-11" value={sportId} onChange={(e) => setSportId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Todos</option>
              {sports.data!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <button className="btn-primary ml-auto" disabled={!data} onClick={downloadPdf}>
          <Download className="size-5" aria-hidden /> Descargar reporte
        </button>
      </div>
      <p className="text-sm text-muted print:hidden">{periodText}</p>
      {tooLong && <p className="text-sm text-err print:hidden">El periodo puede ser de hasta 400 días (una temporada completa). Acorte las fechas.</p>}

      {tooLong ? null : report.isLoading ? <Spinner /> : report.isError ? <ErrorAlert error={report.error} /> : !data ? null : (
        <>
          {/* Totales */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label={`${KIND_LABEL[kind]} jugados`} value={data.totals.events} />
            <Tile label="Con asistencia publicada" value={data.totals.done} tone="ok" />
            <Tile label="Faltan" value={data.totals.missing + data.totals.partial} tone="err"
              hint={data.totals.partial ? `${data.totals.missing} sin asistencia · ${data.totals.partial} incompletas` : undefined} />
            <Tile label="Cumplimiento" value={`${data.totals.percent} %`} />
          </div>

          {/* Por coach */}
          {!data.coaches.length ? <Empty>No hay actividades jugadas en este periodo.</Empty> : (
            <section aria-labelledby="coaches-h" className="space-y-2">
              <h3 id="coaches-h" className="title text-xl">Por coach</h3>
              <ul className="space-y-2">
                {[...data.coaches].sort((a, b) => a.percent - b.percent).map((c) => (
                  <CoachRow key={c.user_id} c={c} events={eventsBy.get(c.user_id) ?? []} open={open.has(c.user_id)} onToggle={() => toggle(c.user_id)} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      </div>
    </div>
  )
}

function Tile({ label, value, tone, hint }: { label: string; value: number | string; tone?: 'ok' | 'err'; hint?: string }) {
  return (
    <div className="card p-4 print:border print:border-line print:shadow-none">
      <p className="text-sm text-muted">{label}</p>
      <p className={`num text-4xl ${tone === 'ok' ? 'text-ok' : tone === 'err' ? 'text-err' : ''}`}>{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  )
}

function CoachRow({ c, events, open, onToggle }: { c: AttendanceReportCoach; events: AttendanceReportEvent[]; open: boolean; onToggle: () => void }) {
  const faltan = c.missing + c.partial
  const ingresadas = events.filter((e) => e.status === 'done')
  const noIngresadas = events.filter((e) => e.status !== 'done')
  return (
    <li className="card overflow-hidden print:break-inside-avoid print:border print:border-line print:shadow-none">
      <button type="button" className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 p-3 text-left hover:bg-black/[0.02]"
        aria-expanded={open} aria-label={`${c.name}: ${c.done} de ${c.events} con asistencia, faltan ${faltan}`} onClick={onToggle} disabled={!events.length}>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{c.name}</span>
          <span className="block truncate text-xs text-muted">{c.teams.map((t) => t.name).join(' · ')}</span>
        </span>
        <span className="text-sm"><strong className="text-ok">{c.done}</strong> de {c.events} con asistencia</span>
        <span className={`chip px-2.5 py-1 text-[13px] ${faltan ? 'bg-err-bg text-err' : 'bg-ok-bg text-ok'}`}>{faltan ? `Faltan ${faltan}` : 'Al día'}</span>
        <span className="flex w-28 items-center gap-2" aria-hidden>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-black/10"><span className="block h-full rounded-full bg-ok" style={{ width: `${c.percent}%` }} /></span>
          <span className="num w-10 text-right text-sm">{c.percent}%</span>
        </span>
        {events.length > 0 && <ChevronDown className={`size-5 shrink-0 text-muted transition print:hidden ${open ? 'rotate-180' : ''}`} aria-hidden />}
      </button>
      {open && events.length > 0 && (
        <div className="border-t border-line bg-paper/60">
          <EventGroup title="No ingresadas" tone="err" list={noIngresadas} label={`Pendientes de ${c.name}`} empty="Ninguna: todas están al día." />
          <EventGroup title="Ingresadas" tone="ok" list={ingresadas} label={`Ingresadas de ${c.name}`} empty="Ninguna todavía." />
        </div>
      )}
    </li>
  )
}

/** Una de las dos listas del coach: «Ingresadas» (asistencia completa publicada) o «No ingresadas» (sin asistencia o incompleta). */
function EventGroup({ title, tone, list, label, empty }: { title: string; tone: 'ok' | 'err'; list: AttendanceReportEvent[]; label: string; empty: string }) {
  const { slug } = useOrg()
  return (
    <section className="print:break-inside-avoid" aria-label={`${title} (${list.length})`}>
      <h4 className={`caps border-b border-line px-3 pt-3 pb-1.5 text-[12px] ${tone === 'ok' ? 'text-ok' : 'text-err'}`}>{title} ({list.length})</h4>
      {!list.length ? <p className="px-3 py-2 text-sm text-muted">{empty}</p> : (
        <ul className="divide-y divide-line" aria-label={label}>
          {list.map((e) => (
            <li key={e.id} className="flex flex-col gap-1 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-3 print:flex-row print:items-center print:gap-3">
              <span className="shrink-0 text-muted sm:w-28 print:w-28">{fmt(e.starts_at, "d 'de' MMM yyyy")}</span>
              <Link to={`/${slug}/eventos/${e.id}?tab=asistencia`} className="min-w-0 flex-1 font-semibold hover:underline print:no-underline">{e.display_title}</Link>
              <span className="text-xs text-muted">{e.team.name}</span>
              <span className={`chip w-fit px-2 py-0.5 text-[12px] ${e.status === 'done' ? 'bg-ok-bg text-ok' : e.status === 'missing' ? 'bg-err-bg text-err' : 'bg-warn-bg text-warn-ink'}`}>
                {e.status === 'done' ? `Ingresada · ${e.marked} de ${e.called}` : e.status === 'missing' ? 'Sin asistencia' : `Incompleta · ${e.marked} de ${e.called}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
