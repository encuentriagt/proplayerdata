import { CONCEDED, isGoalkeeper, matchLength, statLabel, visibleStatTypes } from './matchSheet'
import type { AttendanceStatus, CallupStatus, EventDetail, RosterEntry, StatType } from './types'

export type ReportGroup = 'played' | 'bench' | 'absent' | 'not_called'
export interface MatchReportRow {
  id: number
  name: string
  jersey: number | null
  position: string | null
  callup: CallupStatus | null
  attendance: AttendanceStatus | null
  starter: boolean | null
  minutes: number | null
  stats: Record<string, number>
  goalkeeper: boolean
  group: ReportGroup
  /** Nota de la asistencia (motivo, etc.). */
  note: string | null
}
export interface MatchReportSub { minute: number | null; in: string; out: string }
export interface MatchReport {
  columns: { code: string; label: string }[]
  rows: MatchReportRow[]
  subs: MatchReportSub[]
  duration: number | null
  totals: { called: number; attended: number; played: number; stats: Record<string, number> }
  /** Entrenos: sin estadísticas, minutos ni cambios; solo asistencia. */
  isMatch: boolean
}

const ORDER: Record<string, number> = { goal: 0, assist: 1 }
const ATTENDED: AttendanceStatus[] = ['present', 'late']

/**
 * Informe del partido o del entreno con lo guardado en la API (no con lo que se está editando):
 * asistencia de todos los jugadores, estadísticas, minutos y cambios.
 * Grupos: jugaron · convocados que asistieron y no jugaron · convocados que no asistieron · no convocados.
 */
export function buildMatchReport(ev: EventDetail, roster: RosterEntry[]): MatchReport {
  const isMatch = ev.type === 'match'
  const types: StatType[] = isMatch ? ev.sport?.stat_types ?? [] : []
  const columns = visibleStatTypes(types).filter((t) => t.code !== CONCEDED)
    .sort((a, b) => (ORDER[a.code] ?? 2) - (ORDER[b.code] ?? 2))
    .map((t) => ({ code: t.code, label: statLabel(t) }))
  const conceded = types.find((t) => t.code === CONCEDED)
  if (conceded) columns.push({ code: CONCEDED, label: conceded.name })

  const callups = new Map(ev.callups.map((c) => [c.player_id, c]))
  const att = new Map(ev.attendance.map((a) => [a.player_id, a]))
  const lineup = new Map(ev.lineup.map((l) => [l.player_id, l]))
  const ps = new Map(ev.player_stats.map((p) => [p.player_id, p]))
  const fromActions = new Map<number, Record<string, number>>()
  for (const a of ev.actions) {
    if ((a.type ?? 'stat') !== 'stat' || !a.stat_code || !a.player_id) continue
    const m = fromActions.get(a.player_id) ?? {}
    m[a.stat_code] = (m[a.stat_code] ?? 0) + (a.value ?? 1)
    fromActions.set(a.player_id, m)
  }
  const byId = new Map(roster.map((r) => [r.id, r]))
  const ids = new Set<number>([
    ...roster.filter((r) => r.active).map((r) => r.id),
    ...callups.keys(), ...att.keys(), ...lineup.keys(), ...ps.keys(),
  ])
  const nameOf = (id: number) => byId.get(id)?.full_name ?? callups.get(id)?.player_name ?? att.get(id)?.player_name ?? lineup.get(id)?.player_name ?? `Jugador ${id}`
  const positions = ev.sport?.positions ?? []

  const rows: MatchReportRow[] = [...ids].map((id) => {
    const r = byId.get(id), l = lineup.get(id), a = att.get(id), p = ps.get(id)
    const posId = l?.sport_position_id ?? r?.position?.id ?? null
    const stats = p && Object.keys(p.stats ?? {}).length ? p.stats : fromActions.get(id) ?? {}
    const minutes = p?.minutes_played ?? l?.minutes_played ?? null
    const callup = callups.get(id)?.status ?? null
    const attendance = a?.status ?? null
    const starter = a?.is_starter ?? l?.is_starter ?? null
    const played = isMatch && ((minutes ?? 0) > 0 || !!l || Object.values(stats).some((v) => v > 0))
    const group: ReportGroup = played ? 'played'
      : callup === 'called' ? (attendance && !ATTENDED.includes(attendance) ? 'absent' : 'bench')
        : attendance && ATTENDED.includes(attendance) ? 'bench' : 'not_called'
    return {
      id, name: nameOf(id), jersey: l?.jersey_number ?? r?.jersey_number ?? null,
      position: positions.find((x) => x.id === posId)?.name ?? r?.position?.name ?? null,
      callup, attendance, starter, minutes, stats,
      goalkeeper: isGoalkeeper(posId, positions), group, note: a?.note?.trim() || null,
    }
  })
  const G: Record<ReportGroup, number> = { played: 0, bench: 1, absent: 2, not_called: 3 }
  rows.sort((a, b) => G[a.group] - G[b.group] || Number(b.starter ?? false) - Number(a.starter ?? false)
    || (a.jersey ?? 999) - (b.jersey ?? 999) || a.name.localeCompare(b.name))

  const subs = ev.actions.filter((a) => isMatch && a.type === 'sub_in')
    .map((a) => ({ minute: a.minute ?? null, in: a.player_id ? nameOf(a.player_id) : '—', out: a.related_player_id ? nameOf(a.related_player_id) : '—' }))
    .sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999))

  const stats: Record<string, number> = {}
  for (const r of rows) for (const c of columns) stats[c.code] = (stats[c.code] ?? 0) + (r.stats[c.code] ?? 0)
  const maxMin = Math.max(0, ...rows.map((r) => r.minutes ?? 0))
  return {
    columns, rows, subs, isMatch,
    duration: isMatch ? maxMin || matchLength(ev.sport) : null,
    totals: {
      called: rows.filter((r) => r.callup === 'called').length,
      attended: rows.filter((r) => r.attendance && ATTENDED.includes(r.attendance)).length,
      played: rows.filter((r) => r.group === 'played').length,
      stats,
    },
  }
}
