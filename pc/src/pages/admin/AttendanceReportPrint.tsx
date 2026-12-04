import type { ReactNode } from 'react'
import { fmt } from '../../lib/dates'
import type { AttendanceReport, AttendanceReportCoach, AttendanceReportEvent, AttendanceReportStatus, Branding } from '../../lib/types'

/**
 * PDF «Reporte de asistencia registrada» (diseño del agente de diseño, dic 2026).
 * Solo se ve al imprimir (Descargar reporte → Guardar como PDF). Estados que se entienden en blanco y negro:
 * lleno = ingresada, rayado = incompleta, vacío con borde = sin asistencia.
 * El reporte es del colegio: su escudo y nombre encabezan; ProPlayer Data va en el pie de cada hoja.
 */
export interface ReportFilters { kindLabel: string; unit: string; sport: string; from: string; to: string; periodText: string }

const dayKey = (iso: string) => fmt(iso, 'yyyy-MM-dd')
const dayMs = (d: string) => Date.parse(`${d}T12:00:00Z`)
const short = (d: string) => fmt(`${d}T12:00:00-06:00`, "d MMM")
const FILL: Record<AttendanceReportStatus, string> = { done: '#25984D', partial: 'url(#rp-hatch)', missing: '#fff' }
const STROKE: Record<AttendanceReportStatus, string> = { done: '#25984D', partial: '#D28316', missing: '#B3261E' }
const MARK: Record<AttendanceReportStatus, string> = { done: 'rp-f-ok', partial: 'rp-f-inc', missing: 'rp-f-no' }

/** Iniciales del colegio: «Colegio Demo ppd» → «CD». */
export function initials(name: string): string {
  const w = name.split(/\s+/).filter((x) => x.length > 2 || /^[A-ZÁÉÍÓÚÑ]/.test(x))
  return (w.slice(0, 2).map((x) => x[0]).join('') || name.slice(0, 2)).toUpperCase()
}

/** «Sub-15 Masculino vs Liceo Uno» con equipo «Sub-15 Masculino» → «vs Liceo Uno» (el equipo ya va en su columna). */
export function activityTitle(e: Pick<AttendanceReportEvent, 'display_title' | 'team'>): string {
  const t = e.display_title.trim(), n = e.team.name.trim()
  if (n && t.toLowerCase().startsWith(n.toLowerCase())) {
    const rest = t.slice(n.length).replace(/^[\s·:–-]+/, '').trim()
    if (rest) return rest
  }
  return t
}

/** Semanas del periodo (desde «from», de 7 en 7 días) con cuántas actividades hay de cada estado. */
export function weekBuckets(events: AttendanceReportEvent[], from: string, to: string) {
  const n = Math.max(1, Math.floor((dayMs(to) - dayMs(from)) / 864e5 / 7) + 1)
  const weeks = Array.from({ length: n }, (_, i) => {
    const s = new Date(dayMs(from) + i * 7 * 864e5).toISOString().slice(0, 10)
    const eMs = Math.min(dayMs(to), dayMs(from) + (i * 7 + 6) * 864e5)
    return { start: s, end: new Date(eMs).toISOString().slice(0, 10), done: 0, partial: 0, missing: 0 }
  })
  for (const e of events) {
    const i = Math.floor((dayMs(dayKey(e.starts_at)) - dayMs(from)) / 864e5 / 7)
    if (weeks[i]) weeks[i][e.status]++
  }
  return weeks
}

export function AttendanceReportPrint({ branding, data, filters, eventsBy, generatedAt }: {
  branding: Branding; data: AttendanceReport; filters: ReportFilters; eventsBy: Map<number, AttendanceReportEvent[]>; generatedAt: Date
}) {
  const t = data.totals
  const coaches = [...data.coaches].sort((a, b) => a.percent - b.percent)
  const big = coaches.length > 3
  const days = Math.round((dayMs(filters.to) - dayMs(filters.from)) / 864e5)

  return (
    <div className="rp" data-testid="reporte-pdf">
      <ReportStyles footer={`${branding.name} · ${filters.periodText}`} />
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <defs><pattern id="rp-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#FBE3B8" /><rect width="2" height="4" fill="#D28316" /></pattern></defs>
      </svg>

      <ReportHero branding={branding} title="Reporte de asistencia registrada" generatedAt={generatedAt}
        chips={[['Tipo', filters.kindLabel], ['Deporte', filters.sport], ['Periodo', filters.periodText]]} />

      {/* Indicadores */}
      <div className="rp-kpi">
        <div className="rp-k"><div className="l">{filters.kindLabel} jugados</div><div className="n">{t.events}</div><div className="s">en el periodo</div></div>
        <div className="rp-k ok"><div className="l">Con asistencia publicada</div><div className="n">{t.done}{t.events > 0 && <i>✓</i>}</div><div className="s">completas</div></div>
        <div className={`rp-k ${t.missing + t.partial ? 'no' : ''}`}><div className="l">Faltan</div><div className="n">{t.missing + t.partial}{t.missing + t.partial > 0 && <i>✕</i>}</div><div className="s">{t.missing} sin asistencia · {t.partial} incompletas</div></div>
        <div className="rp-k dk"><div className="l">Cumplimiento</div><div className="n">{t.events ? `${t.percent} %` : '—'}</div><div className="s">{t.events ? 'con asistencia completa' : 'sin actividades'}</div>{t.events > 0 && <Ring pct={t.percent} />}</div>
      </div>

      {!t.events ? (
        <div className="rp-none"><b>No hay actividades jugadas en este periodo.</b><p>Pruebe con otro periodo o tipo de actividad en Administración → Dashboard.</p></div>
      ) : <>
        <div className="rp-charts">
          <Donut t={t} unit={filters.unit} />
          {days <= 31 ? <Timeline events={data.events} from={filters.from} to={filters.to} /> : <Weeks events={data.events} from={filters.from} to={filters.to} />}
        </div>

        {big && <Ranking coaches={coaches} />}

        <section className={big ? 'rp-coaches rp-new-page' : 'rp-coaches'}>
          <div className="rp-sec"><h2>Por coach</h2><span>De menor a mayor cumplimiento · primero lo que falta</span></div>
          {coaches.map((c) => <CoachTable key={c.user_id} c={c} events={eventsBy.get(c.user_id) ?? []} />)}
          <p className="rp-end">Fin del reporte · {coaches.length} {coaches.length === 1 ? 'coach' : 'coaches'} · {t.events} {filters.unit}</p>
        </section>
      </>}
    </div>
  )
}

/** Estilos del reporte y pie de cada hoja (cajas de margen de @page: Chrome 131+; en otros navegadores sale sin pie). */
export function ReportStyles({ footer }: { footer: string }) {
  const q = (x: string) => `"${x.replace(/["\\]/g, '\\$&').replace(/\n/g, ' ')}"`
  const pageCss = `@page{size:letter portrait;margin:15mm 15mm 18mm;
@bottom-left{content:${q(footer)};font:7.5pt Saira,Arial,sans-serif;color:#57524F}
@bottom-center{content:"PROPLAYER DATA · ppdguate.com";font:italic 800 9pt "Saira Extra Condensed",sans-serif;color:#201E1D}
@bottom-right{content:"Página " counter(page) " de " counter(pages);font:7.5pt Saira,Arial,sans-serif;color:#57524F}}`
  return <>
    <style>{`@media print{${pageCss} html,body{background:#fff!important}}`}</style>
    <style>{CSS}</style>
  </>
}

/** Franja de encabezado: escudo y nombre del colegio, título y filtros (el reporte es del colegio). */
export function ReportHero({ branding, title, chips, generatedAt, children }: { branding: Branding; title: string; chips: [string, string][]; generatedAt: Date; children?: ReactNode }) {
  const crest = branding.crest_url ?? branding.logo_url
  return (
    <header className="rp-hero">
      <PitchLines />
      <div className="rp-top">
        <div className="rp-school">
          {crest ? <img src={crest} alt="" className="rp-crest-img" /> : <span className="rp-crest" aria-hidden>{initials(branding.name)}</span>}
          <b>{branding.name}</b>
        </div>
        <span className="rp-gen">Generado el <b>{fmt(generatedAt, "d 'de' MMM yyyy, HH:mm")}</b></span>
      </div>
      <h1 className="rp-ttl">{title}</h1>
      {children}
      <div className="rp-tri" aria-hidden><i style={{ background: '#25984D' }} /><i style={{ background: '#F3B54A' }} /><i style={{ background: '#0088B0' }} /></div>
      <div className="rp-flt">
        {chips.map(([k, v]) => <span key={k} className="rp-chip"><em>{k}</em><b>{v}</b></span>)}
      </div>
    </header>
  )
}

function PitchLines() {
  return (
    <svg className="rp-pitch" viewBox="0 0 200 200" aria-hidden>
      <g fill="none" stroke="#fff" strokeWidth="1.5"><circle cx="100" cy="100" r="46" /><line x1="0" y1="100" x2="200" y2="100" /><rect x="40" y="-2" width="120" height="44" /><circle cx="100" cy="100" r="3" fill="#fff" /></g>
    </svg>
  )
}

function Ring({ pct }: { pct: number }) {
  const r = 15, c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 40 40" aria-hidden>
      <circle cx="20" cy="20" r={r} fill="none" stroke="#3A3735" strokeWidth="5" />
      <circle cx="20" cy="20" r={r} fill="none" stroke="#F3B54A" strokeWidth="5" strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 20 20)" />
    </svg>
  )
}

function Legend() {
  return (
    <div className="rp-lg">
      <span><i className="rp-m rp-f-ok" />Ingresada</span><span><i className="rp-m rp-f-inc" />Incompleta</span><span><i className="rp-m rp-f-no" />Sin asistencia</span>
    </div>
  )
}

function Donut({ t, unit }: { t: AttendanceReport['totals']; unit: string }) {
  const segs = ([['done', t.done], ['partial', t.partial], ['missing', t.missing]] as const).filter((s) => s[1] > 0)
  const n = t.events, cx = 50, R = 46, r = 29, gap = segs.length > 1 ? 0.04 : 0
  const P = (rad: number, ang: number) => `${(cx + rad * Math.sin(ang)).toFixed(2)},${(cx - rad * Math.cos(ang)).toFixed(2)}`
  let a = 0
  const paths = segs.map(([k, v]) => {
    const span = (v / n) * 2 * Math.PI
    if (segs.length === 1) {
      return <g key={k}><circle cx={cx} cy={cx} r={(R + r) / 2} fill="none" stroke={STROKE[k]} strokeWidth={R - r} />{k !== 'done' && <circle cx={cx} cy={cx} r={(R + r) / 2} fill="none" stroke={FILL[k]} strokeWidth={R - r - 2.8} />}</g>
    }
    const a0 = a + gap / 2, a1 = a + span - gap / 2
    a += span
    const L = a1 - a0 > Math.PI ? 1 : 0
    return <path key={k} d={`M${P(R, a0)} A${R} ${R} 0 ${L} 1 ${P(R, a1)} L${P(r, a1)} A${r} ${r} 0 ${L} 0 ${P(r, a0)}Z`} fill={FILL[k]} stroke={STROKE[k]} strokeWidth="1.4" />
  })
  return (
    <div className="rp-card">
      <h3>Estado de {unit === 'actividades' ? 'las' : 'los'} {n} {unit}</h3>
      <div className="rp-donut">
        <svg viewBox="0 0 100 100" role="img" aria-label={`${t.done} ingresadas, ${t.partial} incompletas, ${t.missing} sin asistencia`}>
          {paths}
          <text x="50" y="57" textAnchor="middle" fontFamily="Saira Extra Condensed" fontStyle="italic" fontWeight="800" fontSize="22" fill="#201E1D">{t.percent} %</text>
        </svg>
        <div className="rp-dl">
          <span><i className="rp-m rp-f-ok" />Ingresadas<b>{t.done}</b></span>
          <span><i className="rp-m rp-f-inc" />Incompletas<b>{t.partial}</b></span>
          <span><i className="rp-m rp-f-no" />Sin asistencia<b>{t.missing}</b></span>
        </div>
      </div>
    </div>
  )
}

/** Periodos de hasta 31 días: una marca por actividad en su fecha; varias el mismo día se apilan (hasta 4 y «+n»). */
function Timeline({ events, from, to }: { events: AttendanceReportEvent[]; from: string; to: string }) {
  const W = 330, x0 = 10, x1 = W - 10, base = 60
  const D = Math.max(1, Math.round((dayMs(to) - dayMs(from)) / 864e5))
  const X = (d: string) => x0 + ((x1 - x0) * Math.round((dayMs(d) - dayMs(from)) / 864e5)) / D
  const byDay = new Map<string, AttendanceReportEvent[]>()
  for (const e of [...events].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    const k = dayKey(e.starts_at); byDay.set(k, [...(byDay.get(k) ?? []), e])
  }
  const step = Math.max(1, Math.ceil(D / 5 / 7) * 7)
  const ticks: string[] = []
  for (let i = 0; i <= D; i += step) ticks.push(new Date(dayMs(from) + i * 864e5).toISOString().slice(0, 10))
  const pend = events.filter((e) => e.status !== 'done').sort((a, b) => b.starts_at.localeCompare(a.starts_at))
  return (
    <div className="rp-card rp-tl">
      <h3>Actividades en el periodo</h3>
      <p className="f">{pend.length ? `${pend.length === 1 ? 'La pendiente más reciente es' : `${pend.length} pendientes; la más reciente es`} del ${fmt(pend[0].starts_at, "d 'de' MMM")}.` : 'Todas las actividades del periodo tienen la asistencia publicada.'}</p>
      <svg viewBox={`0 0 ${W} 84`} role="img" aria-label="Línea de tiempo de las actividades del periodo">
        <line x1={x0} y1={base} x2={x1} y2={base} stroke="#201E1D" strokeWidth="1" />
        {ticks.map((d) => <g key={d}><line x1={X(d)} y1={base} x2={X(d)} y2={base + 4} stroke="#201E1D" /><text x={X(d)} y={base + 14} textAnchor="middle" fontSize="7.5" fill="#57524F" fontFamily="Saira">{short(d)}</text></g>)}
        <line x1={X(to)} y1={8} x2={X(to)} y2={base + 4} stroke="#0088B0" strokeWidth="1" strokeDasharray="2 2" />
        {[...byDay].map(([d, list]) => {
          const cx = X(d)
          return <g key={d}>
            {list.slice(0, 4).map((e, i) => {
              const cy = base - 8 - i * 11
              return <g key={e.id}><circle cx={cx} cy={cy} r="4.4" fill={FILL[e.status]} stroke={STROKE[e.status]} strokeWidth="1.3" />
                {e.status === 'missing' && <path d={`M${cx - 1.8} ${cy - 1.8}l3.6 3.6M${cx + 1.8} ${cy - 1.8}l-3.6 3.6`} stroke="#B3261E" strokeWidth="1" />}</g>
            })}
            {list.length > 4 && <text x={cx} y={base - 8 - 4 * 11 + 2} textAnchor="middle" fontSize="7" fontWeight="700" fill="#201E1D" fontFamily="Saira">+{list.length - 4}</text>}
          </g>
        })}
      </svg>
      <Legend />
    </div>
  )
}

/** Periodos largos (hasta 400 días): columnas apiladas por semana. */
function Weeks({ events, from, to }: { events: AttendanceReportEvent[]; from: string; to: string }) {
  const weeks = weekBuckets(events, from, to)
  const max = Math.max(1, ...weeks.map((w) => w.done + w.partial + w.missing))
  const every = Math.ceil(weeks.length / 8)
  const few = weeks.length <= 10
  const h = (v: number) => `${(v / max) * (few ? 78 : 92)}%`
  return (
    <div className="rp-card">
      <h3>Por semana</h3>
      <p className="f">{few ? '% arriba = cumplimiento de la semana.' : 'Una columna por semana.'}</p>
      <div className="rp-wk" style={{ gap: few ? '10pt' : weeks.length > 30 ? '0.8pt' : '2pt' }} role="img" aria-label="Actividades por semana según su estado">
        {weeks.map((w) => {
          const total = w.done + w.partial + w.missing
          return (
            <div key={w.start} className="rp-wc">
              {few && total > 0 && <div className="tp">{Math.round((w.done / total) * 100)} %</div>}
              {w.missing > 0 && <i className="rp-f-no" style={{ height: h(w.missing) }} />}
              {w.partial > 0 && <i className="rp-f-inc" style={{ height: h(w.partial) }} />}
              {w.done > 0 && <i className="rp-f-ok" style={{ height: h(w.done) }} />}
            </div>
          )
        })}
      </div>
      <div className="rp-wl" style={{ gridTemplateColumns: `repeat(${weeks.length},1fr)` }}>
        {weeks.map((w, i) => <span key={w.start}>{i % every === 0 ? short(w.start) : ''}</span>)}
      </div>
      <Legend />
    </div>
  )
}

function Ranking({ coaches }: { coaches: AttendanceReportCoach[] }) {
  const max = Math.max(1, ...coaches.map((c) => c.events))
  const firstDone = coaches.findIndex((c) => c.done === c.events)
  const nDone = coaches.filter((c) => c.done === c.events).length
  const w = (v: number) => `${(v / max) * 100}%`
  return (
    <div className="rp-card rp-rank">
      <div className="rp-sec"><h2>Cumplimiento por coach</h2><Legend /></div>
      <div className="rp-rk">
        {coaches.map((c, i) => (
          <div key={c.user_id}>
            {i === firstDone && <div className="rp-sep">✓ Al día: {nDone} {nDone === 1 ? 'coach' : 'coaches'}</div>}
            <div className={`rp-rr${c.done === c.events ? ' done' : ''}`}>
              <span className="nm">{c.name}<small>{c.teams.map((x) => x.name).join(' · ')}</small></span>
              <div className="rp-stk">
                {c.done > 0 && <i className="rp-f-ok" style={{ width: w(c.done) }} />}
                {c.partial > 0 && <i className="rp-f-inc" style={{ width: w(c.partial) }} />}
                {c.missing > 0 && <i className="rp-f-no" style={{ width: w(c.missing) }} />}
              </div>
              <span className="pc">{c.percent} %</span>
              <span className="ct">{c.done} de {c.events}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const STATUS_LABEL = (e: AttendanceReportEvent) =>
  e.status === 'done' ? <span className="rp-st ok">✓ Ingresada · {e.marked} de {e.called}</span>
    : e.status === 'partial' ? <span className="rp-st inc"><i className="rp-m rp-f-inc" />Incompleta · {e.marked} de {e.called}</span>
      : <span className="rp-st no">✕ Sin asistencia</span>

/** Un coach = una tabla: su franja va en el thead, que se repite si la tabla pasa de hoja. Hasta 12 actividades no se parte. */
function CoachTable({ c, events }: { c: AttendanceReportCoach; events: AttendanceReportEvent[] }) {
  const done = c.done === c.events
  const faltan = c.missing + c.partial
  const pend = events.filter((e) => e.status !== 'done')
  const ok = events.filter((e) => e.status === 'done')
  const seq = [...events].sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const group = (title: string, list: AttendanceReportEvent[], empty: string, good: boolean) => (
    <tbody>
      <tr className="rp-lh"><td colSpan={4}>{title} <span>({list.length})</span></td></tr>
      {list.length ? list.map((e) => (
        <tr key={e.id} className="rp-r">
          <td className="rp-fe">{fmt(e.starts_at, "d MMM")}</td>
          <td>{activityTitle(e)}</td>
          <td>{e.team.name}</td>
          <td>{STATUS_LABEL(e)}</td>
        </tr>
      )) : <tr className={`rp-emp${good ? ' good' : ''}`}><td colSpan={4}>{empty}</td></tr>}
    </tbody>
  )
  return (
    <table className={`rp-coach${done ? ' done' : ''}${events.length > 12 ? ' long' : ''}`} aria-label={`Coach ${c.name}`}>
      <colgroup><col className="c1" /><col /><col className="c3" /><col className="c4" /></colgroup>
      <thead>
        <tr className="rp-ch"><th colSpan={4}>
          <div className="cg">
            <div><div className="cn">{c.name}</div><div className="ct2">{c.teams.map((x) => x.name).join(' · ')}</div></div>
            <div className="cs">
              <span className="of"><b>{c.done} de {c.events}</b>con asistencia</span>
              {done ? <span className="rp-flag ok">✓ Al día</span> : <span className="rp-flag no">✕ Faltan {faltan}</span>}
              <span className="pc">{c.percent} %</span>
            </div>
          </div>
        </th></tr>
        {seq.length > 0 && <tr className="rp-strip"><th colSpan={4}><div className="rp-stk" aria-hidden>{seq.map((e) => <i key={e.id} className={MARK[e.status]} style={{ flex: 1 }} />)}</div></th></tr>}
        <tr className="rp-colh"><th>Fecha</th><th>Actividad</th><th>Equipo</th><th>Estado</th></tr>
      </thead>
      {group('No ingresadas', pend, 'Ninguna: todas están al día.', true)}
      {group('Ingresadas', ok, 'Ninguna todavía.', false)}
    </table>
  )
}

const CSS = `
.rp{--ink:#201E1D;--gray:#57524F;--line:#D6D3D1;--paper:#F3F2F2;--g:#25984D;--gt:#1F7A3E;--goldl:#F3B54A;--inct:#6B4100;--red:#B3261E;
  --cond:"Saira Extra Condensed","Arial Narrow",sans-serif;color:var(--ink);font:9pt/1.4 Saira,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rp *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rp-hero{position:relative;overflow:hidden;background:var(--ink);color:#F3F2F2;border-radius:6pt;padding:13pt 16pt 12pt;break-inside:avoid}
.rp-pitch{position:absolute;right:-30pt;top:-40pt;width:210pt;height:210pt;opacity:.14}
.rp-top{position:relative;display:flex;justify-content:space-between;align-items:center;gap:12pt}
.rp-school{display:flex;align-items:center;gap:9pt}
.rp-school b{display:block;font:italic 800 22pt/.9 var(--cond);text-transform:uppercase}
.rp-crest{width:38pt;height:38pt;border-radius:50%;background:var(--org-primary,#0B3D91);border:1.5pt solid #F3F2F2;color:var(--org-on-primary,#fff);display:grid;place-items:center;font:italic 800 15pt/1 var(--cond);flex:none}
.rp-crest-img{width:40pt;height:40pt;object-fit:contain;flex:none;background:#fff;border-radius:6pt;padding:2pt}
.rp-gen{font-size:7.5pt;color:#B9B4B0;text-align:right}.rp-gen b{color:#F3F2F2;font-weight:500}
.rp-ttl{position:relative;margin:13pt 0 0;font:italic 800 31pt/.92 var(--cond);text-transform:uppercase;color:#fff}
.rp-tri{position:relative;display:grid;gap:2pt;width:80pt;margin:6pt 0 11pt}.rp-tri i{display:block;height:3pt}
.rp-flt{position:relative;display:flex;flex-wrap:wrap;gap:5pt}
.rp-chip{border:.75pt solid rgba(243,242,242,.35);border-radius:99pt;padding:2pt 8pt;font-size:8pt;line-height:1.3}
.rp-chip em{font-style:normal;color:#B9B4B0;margin-right:3pt}.rp-chip b{font-weight:600}
.rp-kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:7pt;margin:10pt 0 12pt;break-inside:avoid}
.rp-k{position:relative;border:.75pt solid var(--line);border-radius:5pt;padding:7pt 9pt 8pt;background:var(--paper)}
.rp-k .l{font-size:7.5pt;font-weight:600;color:var(--gray);line-height:1.2}
.rp-k .n{font:italic 800 32pt/.95 var(--cond);margin-top:3pt;display:flex;align-items:baseline;gap:4pt}
.rp-k .n i{font:700 10pt Saira,sans-serif;font-style:normal}
.rp-k .s{font-size:7.5pt;color:var(--gray);margin-top:2pt}
.rp-k.ok .n{color:var(--gt)}.rp-k.no{border:1.5pt solid var(--red);background:#fff}.rp-k.no .n{color:var(--red)}
.rp-k.dk{background:var(--ink);border-color:var(--ink);color:#F3F2F2}.rp-k.dk .l,.rp-k.dk .s{color:#B9B4B0}.rp-k.dk .n{color:var(--goldl)}
.rp-k.dk svg{position:absolute;right:8pt;top:50%;transform:translateY(-50%);width:36pt;height:36pt}
.rp-sec{display:flex;justify-content:space-between;align-items:baseline;gap:10pt;margin:0 0 7pt;break-after:avoid}
.rp-sec h2{margin:0;font:italic 800 15pt/1 var(--cond);text-transform:uppercase}
.rp-sec>span{font-size:7.5pt;color:var(--gray);text-align:right}
.rp-lg{display:flex;flex-wrap:wrap;gap:4pt 11pt;font-size:7.5pt;color:var(--gray)}
.rp-lg span{display:inline-flex;align-items:center;gap:4pt}
.rp-m{display:inline-block;width:9pt;height:9pt;border-radius:2pt;flex:none}
.rp-f-ok{background:var(--g)}
.rp-f-inc{background:repeating-linear-gradient(-45deg,#D28316 0 1.4pt,#FBE3B8 1.4pt 2.8pt);outline:.6pt solid #D28316;outline-offset:-.6pt}
.rp-f-no{background:#fff;outline:1pt solid var(--red);outline-offset:-1pt}
.rp-charts{display:grid;grid-template-columns:190pt 1fr;gap:10pt;margin-bottom:13pt;break-inside:avoid}
.rp-card{border:.75pt solid var(--line);border-radius:5pt;padding:8pt 10pt;break-inside:avoid}
.rp-card h3{margin:0 0 4pt;font:600 8.5pt/1.25 Saira,sans-serif}
.rp-card p.f{margin:0 0 5pt;font-size:7.5pt;color:var(--gray)}
.rp-donut{display:grid;grid-template-columns:76pt 1fr;gap:6pt;align-items:center}.rp-donut svg{width:76pt;height:76pt}
.rp-dl{display:grid;gap:3pt;font-size:7.5pt}.rp-dl span{display:flex;align-items:center;gap:4pt;white-space:nowrap}.rp-dl b{font-weight:700;margin-left:auto}
.rp-tl svg{width:100%;height:84pt;display:block;overflow:visible}
.rp-wk{display:flex;align-items:flex-end;height:84pt;padding:0 4pt;border-bottom:1pt solid var(--ink)}
.rp-wc{flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%;gap:1pt}
.rp-wc .tp{text-align:center;font:italic 800 9pt/1 var(--cond);margin-bottom:2pt}.rp-wc i{display:block}
.rp-wl{display:grid;padding:3pt 4pt 4pt;font-size:6.8pt;color:var(--gray);white-space:nowrap}
.rp-rank{margin-bottom:10pt}
.rp-rk{display:grid;gap:2.5pt}
.rp-rr{display:grid;grid-template-columns:130pt 1fr 32pt 40pt;gap:6pt;align-items:center;font-size:7.8pt;break-inside:avoid}
.rp-rr .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rp-rr .nm small{color:var(--gray);font-size:7pt;margin-left:3pt}
.rp-rr .pc{font:italic 800 10pt/1 var(--cond);text-align:right;white-space:nowrap}.rp-rr.done .pc{color:var(--gt)}
.rp-rr .ct{color:var(--gray);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rp-stk{display:flex;height:9pt;gap:1pt}.rp-stk i{display:block;height:100%}
.rp-sep{border-top:.5pt dashed var(--line);margin:2pt 0;font-size:7pt;color:var(--gt);font-weight:600;padding-top:2pt}
.rp-new-page{break-before:page}
table.rp-coach{width:100%;border-collapse:separate;border-spacing:0;border:.75pt solid var(--line);border-radius:5pt;overflow:hidden;margin-bottom:10pt;break-inside:avoid;table-layout:fixed}
table.rp-coach.long{break-inside:auto}
.rp-coach thead{display:table-header-group}
.rp-coach th,.rp-coach td{text-align:left;vertical-align:top;padding:3.5pt 7pt;font-weight:400}
.rp-ch th{background:var(--ink);color:#F3F2F2;padding:7pt 9pt}.rp-coach.done .rp-ch th{background:var(--gt)}
.rp-coach .cg{display:grid;grid-template-columns:1fr auto;gap:4pt 14pt;align-items:center}
.rp-coach .cn{font:italic 800 16pt/1 var(--cond);text-transform:uppercase}
.rp-coach .ct2{font-size:7.8pt;color:#C9C4C0;margin-top:2pt}.rp-coach.done .ct2{color:#D9F0E0}
.rp-coach .cs{display:flex;align-items:center;gap:8pt}
.rp-coach .of{font-size:8pt;text-align:right;line-height:1.25}.rp-coach .of b{font-weight:600;display:block;font-size:9pt}
.rp-coach .cs .pc{font:italic 800 22pt/1 var(--cond);color:var(--goldl)}.rp-coach.done .cs .pc{color:#fff}
.rp-flag{display:inline-flex;align-items:center;gap:3pt;padding:2pt 7pt;border-radius:99pt;font-weight:700;font-size:8pt;white-space:nowrap}
.rp-flag.no{background:var(--red);color:#fff}.rp-flag.ok{background:#fff;color:var(--gt)}
.rp-strip th{padding:6pt 9pt 3pt;background:var(--paper)}.rp-strip .rp-stk{height:8pt;gap:1.2pt}
.rp-colh th{font-size:7pt;color:var(--gray);padding-top:5pt;padding-bottom:2pt;border-bottom:.5pt solid var(--line);background:var(--paper)}
.rp-lh td{font:italic 800 10.5pt/1 var(--cond);text-transform:uppercase;padding-top:8pt;padding-bottom:3pt;break-after:avoid}
.rp-lh td span{font:400 7.5pt Saira,sans-serif;text-transform:none;color:var(--gray)}
.rp-coach tr{break-inside:avoid}
.rp-r td{border-bottom:.5pt solid #ECEAE8}.rp-coach tbody tr.rp-r:last-child td{border-bottom:0}
.rp-coach .c1{width:44pt}.rp-coach .c3{width:110pt}.rp-coach .c4{width:118pt}
.rp-fe{white-space:nowrap;color:var(--gray)}
.rp-st{display:inline-flex;align-items:center;gap:3pt;padding:1pt 6pt;border-radius:3pt;font-size:7.8pt;font-weight:600;white-space:nowrap;border:.75pt solid transparent}
.rp-st .rp-m{width:7pt;height:7pt}
.rp-st.ok{background:var(--g);color:#fff}.rp-st.inc{background:#FBEED6;color:var(--inct);border-color:#D28316}.rp-st.no{background:#fff;color:var(--red);border:1pt solid var(--red)}
.rp-emp td{color:var(--gray);font-style:italic;padding-bottom:7pt}.rp-emp.good td{color:var(--gt);font-style:normal;font-weight:600}
.rp-end{margin-top:8pt;text-align:center;font:italic 700 9pt/1 var(--cond);text-transform:uppercase;color:var(--gray);letter-spacing:.04em}
.rp-none{margin-top:4pt;border:1.25pt dashed var(--line);border-radius:6pt;padding:30pt 20pt;text-align:center;background:var(--paper)}
.rp-none b{display:block;font:italic 800 19pt/1.05 var(--cond);text-transform:uppercase}.rp-none p{margin:5pt 0 0;color:var(--gray)}
`
