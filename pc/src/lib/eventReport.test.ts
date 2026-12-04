import { describe, expect, it } from 'vitest'
import type { EventDetail, RosterEntry } from './types'
import { buildMatchReport } from './eventReport'

const p = (id: number, name: string, jersey: number, pos: number | null, active = true) =>
  ({ id, first_name: name, last_name: '', full_name: name, birthdate: null, gender: null, photo_url: null, jersey_number: jersey, position: pos ? { id: pos, code: pos === 1 ? 'POR' : 'DEL', name: pos === 1 ? 'Portero' : 'Delantero' } : null, active }) as unknown as RosterEntry

const ev = {
  type: 'match',
  sport: { id: 1, code: 'soccer', name: 'Soccer', periods: 2, period_minutes: 40,
    positions: [{ id: 1, code: 'POR', name: 'Portero' }, { id: 3, code: 'DEL', name: 'Delantero' }],
    stat_types: [{ id: 2, code: 'assist', name: 'Asistencia', scores: 0 }, { id: 1, code: 'goal', name: 'Gol', scores: 1 }, { id: 4, code: 'goal_conceded', name: 'Gol en contra', scores: 0 }, { id: 5, code: 'save', name: 'Atajada', scores: 0 }] },
  callups: [1, 2, 3, 4].map((id) => ({ player_id: id, player_name: null, status: 'called', guardian_response: 'confirmed', responded_at: null })),
  attendance: [
    { player_id: 1, player_name: null, status: 'present', note: null, is_starter: true },
    { player_id: 2, player_name: null, status: 'late', note: null, is_starter: false },
    { player_id: 3, player_name: null, status: 'present', note: null, is_starter: false },
    { player_id: 4, player_name: null, status: 'injured', note: null },
  ],
  lineup: [
    { player_id: 1, is_starter: true, sport_position_id: 1, jersey_number: 1, minutes_played: 80 },
    { player_id: 2, is_starter: false, sport_position_id: 3, jersey_number: 9, minutes_played: 30 },
  ],
  actions: [
    { type: 'stat', stat_code: 'goal', player_id: 2, value: 1 }, { type: 'stat', stat_code: 'goal', player_id: 2, value: 1 },
    { type: 'stat', stat_code: 'goal_conceded', player_id: 1, value: 1 },
    { type: 'sub_in', player_id: 2, related_player_id: 6, minute: 50 },
  ],
  player_stats: [],
} as unknown as EventDetail

describe('informe del entreno', () => {
  it('solo asistencia: sin estadísticas, minutos ni cambios', () => {
    const r = buildMatchReport({ ...ev, type: 'training', lineup: [], attendance: ev.attendance.map((a) => a.player_id === 4 ? { ...a, note: 'Esguince' } : a) } as EventDetail, [p(1, 'Ana', 1, 1), p(2, 'Luis', 9, 3), p(3, 'Sofía', 5, 3), p(4, 'Mateo', 7, 3), p(5, 'Valeria', 8, 3)])
    expect(r.isMatch).toBe(false)
    expect(r.columns).toEqual([])
    expect(r.subs).toEqual([])
    expect(r.rows.map((x) => [x.name, x.group])).toEqual([['Ana', 'bench'], ['Sofía', 'bench'], ['Luis', 'bench'], ['Mateo', 'absent'], ['Valeria', 'not_called']])
    expect(r.rows.find((x) => x.name === 'Mateo')!.note).toBe('Esguince')
  })
})

describe('informe del partido', () => {
  const r = buildMatchReport(ev, [p(1, 'Ana', 1, 1), p(2, 'Luis', 9, 3), p(3, 'Sofía', 5, 3), p(4, 'Mateo', 7, 3), p(5, 'Valeria', 8, 3), p(6, 'Diego', 4, 3, false)])
  it('columnas: Gol, Asistencia de gol, luego Gol en contra; sin atajadas', () => {
    expect(r.columns.map((c) => c.label)).toEqual(['Gol', 'Asistencia de gol', 'Gol en contra'])
  })
  it('todos los jugadores activos, agrupados', () => {
    expect(r.rows.map((x) => [x.name, x.group])).toEqual([
      ['Ana', 'played'], ['Luis', 'played'], ['Sofía', 'bench'], ['Mateo', 'absent'], ['Valeria', 'not_called'],
    ])
  })
  it('estadísticas, minutos, portero y cambios', () => {
    const luis = r.rows.find((x) => x.name === 'Luis')!
    expect(luis.stats.goal).toBe(2)
    expect(luis.minutes).toBe(30)
    expect(r.rows[0].goalkeeper).toBe(true)
    expect(r.subs).toEqual([{ minute: 50, in: 'Luis', out: 'Diego' }])
    expect(r.totals).toMatchObject({ called: 4, attended: 3, played: 2, stats: { goal: 2, goal_conceded: 1 } })
    expect(r.duration).toBe(80)
  })
})

describe('nombre del archivo del informe', () => {
  it('Reporte_equipoVSrival_fecha', async () => {
    const { eventReportFileName } = await import('../pages/event/EventReportPrint')
    const now = new Date('2026-12-03T18:00:00Z')
    expect(eventReportFileName({ type: 'match', starts_at: '2026-12-02T16:00:00Z', team_name: 'Sub-15 Masculino', opponent_name: 'Colegio Austríaco' }, now)).toBe('Reporte_Sub-15MasculinoVSColegioAustriaco_2026-12-02')
    expect(eventReportFileName({ type: 'training', starts_at: '2026-11-26T16:00:00Z', team_name: 'Fútbol Sub-12', opponent_name: null }, now)).toBe('Reporte_FutbolSub-12_Entreno_2026-11-26')
  })
})
