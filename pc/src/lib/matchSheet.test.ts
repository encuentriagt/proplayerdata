import { loadDraft, saveDraft, clearDraft, scoredByPlayers, sheetFromEvent, statCount, tapMinus, tapPlus, toPayload, visibleStatTypes, rivalScore, goalkeeperFor, kickPlus, kickMinus, shootoutUs, onFieldAt, playTimes, subWarnings, wentOutBefore, withMinutes, saveSub, subError, statLabel, setPlayMinute, clockMinute, expulsions, type SheetState } from './matchSheet'
import type { EventDetail, RosterEntry, StatType } from './types'

const roster: RosterEntry[] = [
  { id: 15, first_name: 'Ana', last_name: 'López', full_name: 'Ana López', birthdate: null, gender: null, photo_url: null, jersey_number: 9, position: { id: 3, code: 'DEL', name: 'Delantero' }, active: true },
  { id: 18, first_name: 'Luis', last_name: 'Pérez', full_name: 'Luis Pérez', birthdate: null, gender: null, photo_url: null, jersey_number: 4, position: null, active: true },
  { id: 20, first_name: 'Eva', last_name: 'Ruiz', full_name: 'Eva Ruiz', birthdate: null, gender: null, photo_url: null, jersey_number: null, position: null, active: true },
]

const statTypes: StatType[] = [
  { id: 1, code: 'goal', name: 'Gol', scores: 1 },
  { id: 2, code: 'assist', name: 'Asistencia', scores: 0 },
  { id: 3, code: 'own_goal', name: 'Autogol', scores: 1 },
]

function event(over: Partial<EventDetail> = {}): EventDetail {
  return {
    id: 7, team_id: 1, team_name: 'Sub-15', type: 'match', title: null, display_title: 'vs. Rival', starts_at: '2026-11-21T10:00:00-06:00',
    ends_at: null, location: null, opponent_name: 'Rival', home_away: 'home', status: 'scheduled', score_us: null, score_them: null,
    result_published_at: null, notes: null,
    sport: { id: 1, code: 'soccer', name: 'Soccer', positions: [], stat_types: statTypes }, callups: [], attendance: [], lineup: [], actions: [], player_stats: [], ...over,
  }
}

describe('ficha del partido', () => {
  it('precarga a los convocados como "jugó" si aún no hay alineación', () => {
    const s = sheetFromEvent(event({ callups: [
      { player_id: 15, player_name: null, status: 'called', guardian_response: 'confirmed', responded_at: null },
      { player_id: 18, player_name: null, status: 'not_called', guardian_response: 'pending', responded_at: null },
    ] }), roster)
    expect(s.lineup[15].played).toBe(true)
    expect(s.lineup[18].played).toBe(false)
    expect(s.lineup[15].jersey_number).toBe(9)
    expect(s.lineup[15].sport_position_id).toBe(3)
  })

  it('no precarga a quien no llegó (No asiste, Lesión, No justificado)', () => {
    const called = (id: number) => ({ player_id: id, player_name: null, status: 'called' as const, guardian_response: 'confirmed' as const, responded_at: null })
    const s = sheetFromEvent(event({
      callups: [called(15), called(18), called(20)],
      attendance: [
        { player_id: 15, player_name: null, status: 'late', note: null },
        { player_id: 18, player_name: null, status: 'injured', note: null },
        { player_id: 20, player_name: null, status: 'absent', note: null },
      ],
    }), roster)
    expect([s.lineup[15].played, s.lineup[18].played, s.lineup[20].played]).toEqual([true, false, false])
  })

  it('carga la ficha guardada (alineación, estadísticas y cambios)', () => {
    const s = sheetFromEvent(event({
      score_us: 2, score_them: 1,
      lineup: [{ player_id: 15, is_starter: true, sport_position_id: 3, jersey_number: 9, minutes_played: 60 }],
      actions: [
        { type: 'stat', stat_code: 'goal', player_id: 15, value: 2, minute: null, period: null },
        { type: 'sub_in', player_id: 18, related_player_id: 15, minute: 40 },
        { type: 'note', note: 'Lluvia' },
      ],
    }), roster)
    expect(s.score_us).toBe(2)
    expect(statCount(s, 15, 'goal')).toBe(2)
    expect(s.subs).toEqual([{ in_id: 18, out_id: 15, minute: 40 }])
    expect(s.other).toHaveLength(1)
  })

  it('jugadas con minuto: + guarda minuto y tiempo; − quita la última con su minuto; se corrige o vacía el minuto', () => {
    let s = sheetFromEvent(event(), roster)
    s = tapPlus(s, 15, 'yellow_card', statTypes, { minute: 23, period: 1 })
    s = tapPlus(s, 15, 'yellow_card', statTypes, { minute: 60, period: 2 })
    expect(s.stats.map((t) => [t.minute, t.period])).toEqual([[23, 1], [60, 2]])
    s = tapMinus(s, 15, 'yellow_card', statTypes)
    expect(s.stats.map((t) => t.minute)).toEqual([23])
    s = setPlayMinute(s, 0, 25)
    expect(toPayload(s, true).actions).toContainEqual({ stat_code: 'yellow_card', player_id: 15, value: 1, minute: 25, period: 1 })
    s = setPlayMinute(s, 0, null)
    expect(toPayload(s, true).actions).toContainEqual({ stat_code: 'yellow_card', player_id: 15, value: 1 })
  })

  it('minuto del cronómetro hacia arriba (22:40 → 23) y el tiempo en que va', () => {
    const t0 = Date.parse('2026-12-06T10:00:00Z')
    expect(clockMinute([new Date(t0).toISOString()], 45, t0 + (22 * 60 + 40) * 1000)).toEqual({ period: 1, minute: 23 })
    expect(clockMinute([new Date(t0).toISOString(), new Date(t0 + 3600e3).toISOString()], 45, t0 + 3600e3 + 10 * 60e3 + 5e3)).toEqual({ period: 2, minute: 56 })
  })

  it('+ agrega una acción y marca al jugador; − quita la última', () => {
    let s = sheetFromEvent(event(), roster)
    s = tapPlus(s, 20, 'goal')
    s = tapPlus(s, 20, 'goal')
    expect(statCount(s, 20, 'goal')).toBe(2)
    expect(s.lineup[20].played).toBe(true)
    s = tapMinus(s, 20, 'goal')
    expect(statCount(s, 20, 'goal')).toBe(1)
    s = tapMinus(tapMinus(s, 20, 'goal'), 20, 'goal')
    expect(statCount(s, 20, 'goal')).toBe(0)
  })

  it('− resta 1 a una acción con valor mayor a 1', () => {
    let s = sheetFromEvent(event({ actions: [{ type: 'stat', stat_code: 'goal', player_id: 15, value: 3 }] }), roster)
    s = tapMinus(s, 15, 'goal')
    expect(s.stats).toEqual([{ stat_code: 'goal', player_id: 15, value: 2, minute: null, period: null }])
  })

  it('suma anotaciones según el catálogo sin contar autogoles', () => {
    let s = sheetFromEvent(event(), roster)
    s = tapPlus(tapPlus(tapPlus(s, 15, 'goal'), 18, 'assist'), 18, 'own_goal')
    expect(scoredByPlayers(s, statTypes)).toBe(1)
  })

  it('con el catálogo, + y − de un gol actualizan el marcador de nuestro equipo', () => {
    let s = { ...sheetFromEvent(event(), roster), score_them: 2 }
    s = tapPlus(tapPlus(s, 15, 'goal', statTypes), 18, 'goal', statTypes)
    expect(s.score_us).toBe(2)
    s = tapPlus(s, 18, 'assist', statTypes)
    expect(s.score_us).toBe(2)
    s = tapMinus(s, 15, 'goal', statTypes)
    expect(s.score_us).toBe(1)
    expect(s.score_them).toBe(2)
  })

  it('gol del rival: suma gol en contra al portero que jugó (el titular si hubo dos) y − lo quita', () => {
    const positions = [{ id: 1, code: 'POR', name: 'Portero' }, { id: 3, code: 'DEL', name: 'Delantero' }]
    const types = [...statTypes, { id: 9, code: 'goal_conceded', name: 'Gol en contra', scores: 0 }]
    let s = sheetFromEvent(event(), roster)
    // Sin portero que jugó: solo cambia el marcador
    s = rivalScore(s, 1, types, positions)
    expect(s.score_them).toBe(1)
    expect(s.stats).toHaveLength(0)
    s.lineup[18] = { ...s.lineup[18], played: true, sport_position_id: 1 }
    s.lineup[15] = { ...s.lineup[15], played: true, is_starter: true, sport_position_id: 1 }
    expect(goalkeeperFor(s, positions)).toBe(15)
    s = rivalScore(rivalScore(s, 1, types, positions), 1, types, positions)
    expect(s.score_them).toBe(3)
    expect(statCount(s, 15, 'goal_conceded')).toBe(2)
    s = rivalScore(s, -1, types, positions)
    expect(s.score_them).toBe(2)
    expect(statCount(s, 15, 'goal_conceded')).toBe(1)
    expect(s.score_us).toBe(0)
    // Sin "Gol en contra" en el catálogo, no se agrega nada
    expect(rivalScore(s, 1, statTypes, positions).stats).toEqual(s.stats)
  })

  it('penales: solo se envían si el marcador está empatado; los nuestros se suman con los anotados', () => {
    let s = { ...sheetFromEvent(event(), roster), score_us: 1, score_them: 1 }
    expect(toPayload(s, true).shootout).toBeNull()
    s = { ...s, shootout: { on: true, them: 3, kicks: [] } }
    s = kickPlus(kickPlus(kickPlus(s, 15, true), 18, false), 18, true)
    s = kickMinus(s, 18, false)
    expect(shootoutUs(s)).toBe(2)
    expect(toPayload(s, true).shootout).toEqual({ score_us: 2, score_them: 3, kicks: [{ player_id: 15, scored: true }, { player_id: 18, scored: true }] })
    // Si el marcador deja de estar empatado, no se envían
    expect(toPayload({ ...s, score_us: 2 }, true).shootout).toBeNull()
  })

  it('la ficha muestra la asistencia de gol, pero no autogol ni atajada', () => {
    const codes = visibleStatTypes([...statTypes, { id: 9, code: 'save', name: 'Atajada', scores: 0 }]).map((t) => t.code)
    expect(codes).toContain('goal')
    expect(codes).toContain('assist')
    expect(statLabel({ code: 'assist', name: 'Asistencia' })).toBe('Asistencia de gol')
    expect(codes).not.toContain('own_goal')
    expect(codes).not.toContain('save')
  })

  it('arma el cuerpo de PUT match-sheet como lo espera la API', () => {
    let s = sheetFromEvent(event({ callups: [{ player_id: 15, player_name: null, status: 'called', guardian_response: 'pending', responded_at: null }] }), roster)
    s = { ...tapPlus(s, 15, 'goal'), score_us: 1, score_them: 0, subs: [{ in_id: 18, out_id: 15, minute: 40 }, { in_id: null, out_id: null, minute: null }] }
    s.lineup[15] = { ...s.lineup[15], is_starter: true, minutes_played: 40 }
    const p = toPayload(s, true)
    expect(p).toEqual({
      score_us: 1, score_them: 0, publish: true,
      lineup: [{ player_id: 15, is_starter: true, sport_position_id: 3, jersey_number: 9, minutes_played: 40 }],
      actions: [
        { stat_code: 'goal', player_id: 15, value: 1 },
        { type: 'sub_in', player_id: 18, related_player_id: 15, minute: 40 },
      ],
      shootout: null,
    })
  })

  it('guarda y recupera el borrador local', () => {
    const s = tapPlus(sheetFromEvent(event(), roster), 15, 'goal')
    saveDraft('colegio-demo', 7, s)
    expect(loadDraft('colegio-demo', 7)?.state.stats).toHaveLength(1)
    expect(loadDraft('colegio-demo', 8)).toBeNull()
    clearDraft('colegio-demo', 7)
    expect(loadDraft('colegio-demo', 7)).toBeNull()
  })
})

describe('cambios y minutos jugados', () => {
  // Mateo (1) y Diego (2) titulares; Camila (3) y Valeria (4) suplentes. Partido de 80'.
  const row = (starter: boolean) => ({ played: starter, is_starter: starter, sport_position_id: null, jersey_number: null, minutes_played: null })
  const base = (): SheetState => ({
    score_us: 0, score_them: 0, stats: [], other: [], shootout: { on: false, them: 0, kicks: [] }, duration: 80,
    lineup: { 1: row(true), 2: row(true), 3: row(false), 4: row(false) },
    subs: [{ out_id: 1, in_id: 3, minute: 10 }, { out_id: 2, in_id: 4, minute: 40 }],
  })

  it('cuenta los minutos con titulares, cambios y duración', () => {
    const t = playTimes(base())
    expect(t.get(1)!.minutes).toBe(10) // Mateo sale al 10
    expect(t.get(2)!.minutes).toBe(40) // Diego sale al 40
    expect(t.get(3)!.minutes).toBe(70) // Camila entra al 10
    expect(t.get(4)!.minutes).toBe(40) // Valeria entra al 40
  })

  it('expulsión: roja o 2.ª amarilla = sale de la cancha en ese minuto, sin reemplazo', () => {
    const card = (player_id: number, stat_code: string, minute: number | null) => ({ stat_code, player_id, value: 1, minute, period: 1 })
    // Camila (entró al 10) ve roja al 30 → 20'. Valeria (entró al 40): amarilla al 50 y otra al 62 → 22'.
    const s: SheetState = { ...base(), stats: [card(3, 'red_card', 30), card(4, 'yellow_card', 50), card(4, 'yellow_card', 62)] }
    expect(expulsions(s)).toEqual(new Map([[3, 30], [4, 62]]))
    const t = playTimes(s)
    expect(t.get(3)).toMatchObject({ minutes: 20, expelledAt: 30 })
    expect(t.get(4)).toMatchObject({ minutes: 22, expelledAt: 62 })
    expect(t.get(1)!.minutes).toBe(10)
    // Una sola amarilla no expulsa
    expect(expulsions({ ...base(), stats: [card(3, 'yellow_card', 20)] }).size).toBe(0)
    // El expulsado ya no está en la cancha ni puede volver a entrar
    expect(onFieldAt(s, s.subs.length).has(3)).toBe(false)
    expect(wentOutBefore(s, s.subs.length).has(3)).toBe(true)
    // Roja sin minuto: expulsado, pero sin minuto no se puede calcular (sigue hasta el final)
    const sin = { ...base(), stats: [card(3, 'red_card', null)] }
    expect(expulsions(sin)).toEqual(new Map([[3, null]]))
    expect(playTimes(sin).get(3)!.minutes).toBe(70)
    expect(withMinutes(s).lineup[3].minutes_played).toBe(20)
  })

  it('«Sale» solo tiene a quien está en la cancha y «Entra» al resto', () => {
    const s = base()
    expect([...onFieldAt(s, 0)].sort()).toEqual([1, 2])
    expect([...onFieldAt(s, 1)].sort()).toEqual([2, 3])
    expect([...wentOutBefore(s, 1)]).toEqual([1])
  })

  it('pone los minutos en la alineación, marca jugó a quien entró y respeta los escritos a mano', () => {
    const s = base()
    s.lineup[2].minutes_played = 35
    s.lineup[2].minutes_manual = true
    const next = withMinutes(s)
    expect(next.lineup[1].minutes_played).toBe(10)
    expect(next.lineup[2].minutes_played).toBe(35)
    expect(next.lineup[3]).toMatchObject({ played: true, is_starter: false, minutes_played: 70 })
  })

  it('sin duración, quien termina en la cancha queda sin minutos calculados', () => {
    const s = { ...base(), duration: null }
    expect(playTimes(s).get(1)!.minutes).toBe(10)
    expect(playTimes(s).get(3)!.minutes).toBeNull()
  })

  it('avisa cambios fuera de orden o sin minuto', () => {
    const s = base()
    s.subs = [{ out_id: 1, in_id: 3, minute: 40 }, { out_id: 2, in_id: 4, minute: 10 }, { out_id: 3, in_id: 1, minute: null }]
    const w = subWarnings(s)
    expect(w.some((x) => x.includes('en orden'))).toBe(true)
    expect(w.some((x) => x.includes('Falta el minuto'))).toBe(true)
  })
})

describe('Guardar cambio', () => {
  const row = (starter: boolean) => ({ played: starter, is_starter: starter, sport_position_id: null, jersey_number: null, minutes_played: null })
  const base = (): SheetState => ({
    score_us: 0, score_them: 0, stats: [], other: [], shootout: { on: false, them: 0, kicks: [] }, duration: 90,
    lineup: { 1: row(true), 2: row(true), 3: row(false), 4: row(false) },
    subs: [{ out_id: 2, in_id: 3, minute: 25 }, { out_id: 1, in_id: 4, minute: 70, saved: false }],
  })

  it('un cambio sin guardar no cuenta para los minutos ni se envía', () => {
    const s = base()
    expect(playTimes(s).get(1)!.minutes).toBe(90)
    expect(playTimes(s).has(4)).toBe(false)
    expect(toPayload(s, false).actions.filter((a) => a.type === 'sub_in')).toHaveLength(1)
  })

  it('al guardarlo cuenta: el que sale suma hasta su minuto y el que entra hasta el final', () => {
    const s = saveSub(base(), 1)
    expect(s.lineup[1].minutes_played).toBe(70)
    expect(s.lineup[4]).toMatchObject({ played: true, minutes_played: 20 })
    expect(s.lineup[3].minutes_played).toBe(65)
  })

  it('no deja guardar cambios imposibles', () => {
    const s = base()
    expect(subError(s, 1)).toBeNull()
    s.subs[1] = { out_id: 2, in_id: 4, minute: 70, saved: false }
    expect(subError(s, 1)).toBe('Quien sale debe estar en la cancha.')
    s.subs[1] = { out_id: 1, in_id: 3, minute: 70, saved: false }
    expect(subError(s, 1)).toBe('Quien entra ya está en la cancha.')
    s.subs[1] = { out_id: 1, in_id: 4, minute: 10, saved: false }
    expect(subError(s, 1)).toMatch(/último cambio guardado \(25'\)/)
    s.subs[1] = { out_id: 1, in_id: 4, minute: 95, saved: false }
    expect(subError(s, 1)).toMatch(/pasa la duración/)
  })
})
