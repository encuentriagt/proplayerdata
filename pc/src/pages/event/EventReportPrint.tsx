import { fmt } from '../../lib/dates'
import { ATTENDANCE, CALLUP, HOME_AWAY, forfeitText } from '../../lib/labels'
import { CONCEDED } from '../../lib/matchSheet'
import { audienceLabel } from '../../lib/openTraining'
import { RATING_ATTRS, ratingsFromEvent } from '../../lib/ratings'
import type { MatchReport, MatchReportRow, ReportGroup } from '../../lib/eventReport'
import type { Branding, EventDetail } from '../../lib/types'
import { ReportHero, ReportStyles } from '../admin/AttendanceReportPrint'

const GROUP_TITLE: Record<ReportGroup, string> = {
  played: 'Jugaron',
  bench: 'Asistieron y no jugaron',
  absent: 'Convocados que no asistieron',
  not_called: 'No convocados',
}
const GROUP_TITLE_TRAINING: Record<ReportGroup, string> = { ...GROUP_TITLE, bench: 'Asistieron', absent: 'No asistieron' }

/** Para el nombre del archivo: sin tildes, espacios ni símbolos («Sub-15 Masculino» → «Sub-15Masculino»). */
export function fileSafe(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9-]+/g, '')
}

/**
 * Nombre del archivo (fecha de la actividad):
 * partido → Reporte_Sub-15MasculinoVSLiceoUno_2026-12-02 · entreno → Reporte_Sub-15Masculino_Entreno_2026-11-26
 */
export function eventReportFileName(e: Pick<EventDetail, 'type' | 'starts_at' | 'team_name' | 'opponent_name' | 'audience' | 'audience_name'>, now: Date): string {
  const date = fmt(e.starts_at ?? now, 'yyyy-MM-dd')
  const team = fileSafe(audienceLabel(e)) || 'Equipo'
  return e.type === 'match'
    ? `Reporte_${team}VS${fileSafe(e.opponent_name) || 'Rival'}_${date}`
    : `Reporte_${team}_Entreno_${date}`
}

/**
 * «Informe del partido» / «Informe del entreno» (PDF): asistencia de todos los jugadores y, en partidos,
 * resultado, estadísticas, minutos y cambios. En ambos, la evaluación del coach (1–10) si la hay.
 */
export function EventReportPrint({ branding, event, report, generatedAt }: { branding: Branding; event: EventDetail; report: MatchReport; generatedAt: Date }) {
  const date = event.starts_at ? fmt(event.starts_at, "d 'de' MMM yyyy, HH:mm") : 'Sin fecha'
  const team = audienceLabel(event) ?? 'Nosotros'
  const rival = event.opponent_name ?? 'Rival'
  const so = event.shootout
  const m = report.isMatch
  const chips: [string, string][] = [['Fecha', date], ['Equipo', team], ...(event.sport ? [['Deporte', event.sport.name] as [string, string]] : [])]
  if (event.location) chips.push(['Lugar', event.location])
  if (m && event.home_away) chips.push(['Condición', HOME_AWAY[event.home_away]])
  if (report.duration) chips.push(['Duración', `${report.duration} min`])
  const groups = (['played', 'bench', 'absent', 'not_called'] as ReportGroup[]).map((g) => [g, report.rows.filter((r) => r.group === g)] as const).filter(([, l]) => l.length)
  const cols = report.columns
  const t = report.totals
  const absentN = report.rows.filter((r) => r.group === 'absent').length
  const span = 3 + (m ? 2 : 1) + cols.length

  return (
    <div className="rp" data-testid="informe-evento">
      <ReportStyles footer={`${branding.name}${event.starts_at ? ` · ${fmt(event.starts_at, "d 'de' MMM yyyy")}` : ''}`} />
      <style>{CSS}</style>
      <ReportHero branding={branding} title={m ? 'Informe del partido' : 'Informe del entreno'} generatedAt={generatedAt} chips={m ? chips : chips.filter(([k]) => k !== 'Equipo')}>
        {!m && <p className="mr-sub">{event.display_title}{audienceLabel(event) && !event.display_title.includes(audienceLabel(event)!) ? ` · ${audienceLabel(event)}` : ''}</p>}
        {m && <div className="mr-score" aria-label={`${team} ${event.score_us ?? 0}, ${rival} ${event.score_them ?? 0}`}>
          <span className="tm">{team}</span>
          <b>{event.score_us ?? '–'}</b><i>–</i><b>{event.score_them ?? '–'}</b>
          <span className="tm r">{rival}</span>
        </div>}
        {m && so && <p className="mr-pen">Penales {so.score_us}–{so.score_them}</p>}
        {m && event.forfeit && <p className="mr-pen">{forfeitText(event)}</p>}
      </ReportHero>

      {!m ? (
        <div className="rp-kpi">
          <div className="rp-k"><div className="l">Convocados</div><div className="n">{t.called}</div><div className="s">de {report.rows.length} jugadores</div></div>
          <div className="rp-k ok"><div className="l">Asistieron</div><div className="n">{t.attended}</div><div className="s">asiste o llegó tarde</div></div>
          <div className={`rp-k ${absentN ? 'no' : ''}`}><div className="l">No asistieron</div><div className="n">{absentN}</div><div className="s">{report.rows.filter((r) => r.attendance === 'late').length} llegaron tarde</div></div>
          <div className="rp-k dk"><div className="l">Asistencia</div><div className="n">{t.called ? `${Math.round((t.attended / t.called) * 100)} %` : '—'}</div><div className="s">de los convocados</div></div>
        </div>
      ) : <div className="mr-gap" aria-hidden />}

      <div className="rp-sec"><h2>Jugadores</h2><span>{m ? 'Asistencia, minutos y estadísticas de cada jugador' : 'Asistencia de cada jugador'}</span></div>
      <table className="mr-tbl">
        <thead>
          <tr>
            <th className="c-n">#</th><th>Jugador</th><th className="c-a">Asistencia</th>
            {m ? <><th className="c-r">Rol</th><th className="c-m">Min jugados</th></> : <th className="c-note">Nota</th>}
            {cols.map((c) => <th key={c.code} className="c-s">{c.code === CONCEDED ? <>{c.label}<small> (portero)</small></> : c.label}</th>)}
          </tr>
        </thead>
        {groups.map(([g, list]) => (
          <tbody key={g}>
            <tr className="mr-g"><td colSpan={span}>{(m ? GROUP_TITLE : GROUP_TITLE_TRAINING)[g]} <span>({list.length})</span></td></tr>
            {list.map((r) => <Row key={r.id} r={r} cols={cols} isMatch={m} />)}
          </tbody>
        ))}
        {m && cols.length > 0 && <tfoot>
          <tr><td colSpan={4}>Total del equipo</td><td className="c-m" />{cols.map((c) => <td key={c.code} className="c-s">{t.stats[c.code] ?? 0}</td>)}</tr>
        </tfoot>}
      </table>

      <RatingsTable event={event} rows={report.rows} isMatch={m} />

      {(m || event.notes) && <div className="mr-bottom">
        {m && <div className="rp-card">
          <h3>Cambios</h3>
          {report.subs.length ? (
            <ol className="mr-subs">
              {report.subs.map((s, i) => <li key={i}><b>{s.minute !== null ? `${s.minute}'` : '—'}</b> Entra <strong>{s.in}</strong> · sale {s.out}</li>)}
            </ol>
          ) : <p className="f">No hubo cambios.</p>}
        </div>}
        {event.notes && <div className="rp-card"><h3>Notas</h3><p className="mr-notes">{event.notes}</p></div>}
      </div>}
      <p className="rp-end">Fin del informe · {m ? `${team} vs ${rival}` : event.display_title}</p>
    </div>
  )
}

/** «Evaluación del coach»: Técnico, Táctico, Físico, Psicológico, Socioafectivo y promedio, solo jugadores evaluados. */
function RatingsTable({ event, rows, isMatch }: { event: EventDetail; rows: MatchReportRow[]; isMatch: boolean }) {
  const ratings = ratingsFromEvent(event.player_ratings)
  const list = rows.filter((r) => ratings[r.id])
  if (!list.length) return null
  return (
    <>
      <div className="rp-sec"><h2>Evaluación del coach</h2><span>De 1 a 10, a cada jugador {isMatch ? 'que jugó' : 'que asistió'}</span></div>
      <table className="mr-tbl" data-testid="informe-evaluacion">
        <thead>
          <tr>
            <th className="c-n">#</th><th>Jugador</th>
            {RATING_ATTRS.map((a) => <th key={a.code} className="c-s">{a.name}</th>)}
            <th className="c-s">Promedio</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => {
            const v = ratings[r.id]
            const nums = RATING_ATTRS.map((a) => v[a.code]).filter((x): x is number => typeof x === 'number')
            const avg = nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1).replace('.0', '') : '—'
            return (
              <tr key={r.id} className="mr-r">
                <td className="c-n">{r.jersey ?? '—'}</td>
                <td><b>{r.name}</b>{r.position && <small>{r.position}</small>}</td>
                {RATING_ATTRS.map((a) => <td key={a.code} className={`c-s${typeof v[a.code] === 'number' ? ' on' : ' mute'}`}>{v[a.code] ?? '—'}</td>)}
                <td className="c-s on"><b>{avg}</b></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </>
  )
}

function Row({ r, cols, isMatch }: { r: MatchReportRow; cols: MatchReport['columns']; isMatch: boolean }) {
  const att = r.attendance ? ATTENDANCE[r.attendance].label : r.callup === 'called' ? 'Sin marcar' : CALLUP.not_called
  const cls = r.attendance ?? (r.callup === 'called' ? 'none' : 'nc')
  const role = r.group !== 'played' ? '—' : r.starter === true ? 'Titular' : r.starter === false ? 'Suplente' : '—'
  return (
    <tr className="mr-r">
      <td className="c-n">{r.jersey ?? '—'}</td>
      <td><b>{r.name}</b>{r.position && <small>{r.position}</small>}</td>
      <td className="c-a"><span className={`mr-att ${cls}`}>{att}</span></td>
      {isMatch ? <>
        <td className="c-r">{role}</td>
        <td className="c-m">{r.group === 'played' ? r.minutes ?? '—' : '—'}</td>
      </> : <td className="c-note">{r.note ?? ''}</td>}
      {cols.map((c) => {
        const v = r.stats[c.code] ?? 0
        if (r.group !== 'played' || (c.code === CONCEDED && !r.goalkeeper)) return <td key={c.code} className="c-s mute">—</td>
        return <td key={c.code} className={`c-s${v ? ' on' : ' mute'}`}>{v}</td>
      })}
    </tr>
  )
}

const CSS = `
.mr-score{position:relative;display:grid;grid-template-columns:1fr auto auto auto 1fr;align-items:center;gap:10pt;margin:10pt 0 2pt}
.mr-score .tm{font:italic 800 14pt/1.05 var(--cond);text-transform:uppercase;text-align:right;color:#E8E5E2}
.mr-score .tm.r{text-align:left}
.mr-score b{font:italic 800 44pt/.9 var(--cond);color:var(--goldl)}
.mr-score i{font:italic 800 26pt/1 var(--cond);color:#8A8582;font-style:normal}
.mr-gap{height:12pt}
.mr-sub{position:relative;margin:4pt 0 0;font-size:10pt;color:#E8E5E2;font-weight:600}
.mr-tbl td.c-note{font-size:7.5pt;color:var(--gray)}
.mr-pen{position:relative;margin:0 0 2pt;text-align:center;font-size:8pt;color:#E8E5E2;font-weight:600}
table.mr-tbl{width:100%;border-collapse:separate;border-spacing:0;border:.75pt solid var(--line);border-radius:5pt;overflow:hidden;table-layout:fixed;margin-bottom:12pt}
.mr-tbl thead{display:table-header-group}
.mr-tbl th{background:var(--ink);color:#F3F2F2;font:600 7pt/1.2 Saira,sans-serif;text-align:left;padding:6pt 5pt;vertical-align:bottom}
.mr-tbl th small{font-weight:400;color:#B9B4B0}
.mr-tbl td{padding:3.5pt 5pt;vertical-align:middle;font-size:8pt;border-bottom:.5pt solid #ECEAE8}
.mr-tbl td b{font-weight:600}.mr-tbl td small{display:block;font-size:6.8pt;color:var(--gray)}
.mr-tbl tr{break-inside:avoid}
.mr-tbl .c-n{width:22pt;text-align:center;font:italic 800 10pt/1 var(--cond)}
.mr-tbl th.c-n{font:600 7pt Saira,sans-serif}
.mr-tbl .c-a{width:78pt}.mr-tbl .c-r{width:44pt}.mr-tbl td.c-r{color:var(--gray)}.mr-tbl .c-m{width:44pt;text-align:center;font-weight:600}
.mr-tbl .c-s{width:44pt;text-align:center}
.mr-tbl td.c-s{font:italic 800 11pt/1 var(--cond)}.mr-tbl td.c-s.mute{color:#C9C4C0}.mr-tbl td.c-s.on{color:var(--ink)}
.mr-g td{background:var(--paper);font:italic 800 10pt/1 var(--cond);text-transform:uppercase;padding-top:6pt;padding-bottom:4pt;break-after:avoid}
.mr-g td span{font:400 7.5pt Saira,sans-serif;text-transform:none;color:var(--gray)}
.mr-tbl tfoot td{background:var(--paper);font-weight:700;border-bottom:0;border-top:1pt solid var(--ink)}
.mr-tbl tfoot td.c-s{font:italic 800 12pt/1 var(--cond)}
.mr-att{display:inline-block;padding:1pt 5pt;border-radius:3pt;font-size:7.3pt;font-weight:600;white-space:nowrap;border:.75pt solid transparent}
.mr-att.present{background:var(--g);color:#fff}
.mr-att.late{background:#E3EEF3;color:#0B4F66;border-color:#0088B0}
.mr-att.excused{background:#ECEAE8;color:var(--ink);border-color:#C9C4C0}
.mr-att.injured{background:#FBEED6;color:var(--inct);border-color:#D28316}
.mr-att.absent{background:#fff;color:var(--red);border:1pt solid var(--red)}
.mr-att.none{background:#fff;color:var(--gray);border:.75pt dashed var(--gray)}
.mr-att.nc{background:transparent;color:var(--gray)}
.mr-bottom{display:grid;grid-template-columns:1fr 1fr;gap:10pt;break-inside:avoid}
.mr-bottom>.rp-card:only-child{grid-column:1/-1}
.mr-subs{margin:0;padding:0;list-style:none;display:grid;gap:3pt;font-size:8pt}
.mr-subs b{display:inline-block;min-width:22pt;font:italic 800 10pt/1 var(--cond)}.mr-subs strong{font-weight:600}
.mr-notes{margin:0;font-size:8pt;white-space:pre-wrap}
`
