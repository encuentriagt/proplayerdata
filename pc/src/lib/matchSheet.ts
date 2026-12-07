// Lógica pura de la ficha del partido (sin React) para poder probarla con Vitest.
import type { EventDetail, MatchAction, Position, RosterEntry, ShootoutKick, Sport, StatType } from './types'

export interface LineupRow {
  played: boolean
  is_starter: boolean
  sport_position_id: number | null
  jersey_number: number | null
  minutes_played: number | null
  /** El coach escribió los minutos a mano: el cálculo automático no los toca. Solo vive en este dispositivo. */
  minutes_manual?: boolean
}

export interface StatTap { stat_code: string; player_id: number; value: number; minute: number | null; period: number | null }
/** Cambio. `saved: false` = se está llenando (no cuenta para los minutos ni se envía). Sin `saved` = guardado. */
export interface Sub { in_id: number | null; out_id: number | null; minute: number | null; saved?: boolean; /** id en la API (cambio registrado en vivo, v1.26). */ id?: number }

/** Cambios guardados con «Guardar cambio» (los que vienen de la API también cuentan como guardados). */
export function savedSubs(s: Pick<SheetState, 'subs'>): Sub[] {
  return s.subs.filter((x) => x.saved !== false)
}

export interface SheetState {
  score_us: number
  score_them: number
  lineup: Record<number, LineupRow>
  stats: StatTap[]
  subs: Sub[]
  /** Acciones que esta pantalla no edita (notas, etc.): se conservan tal cual. */
  other: MatchAction[]
  /** Penales: se abren con "Se fueron a penales" cuando el marcador está empatado. */
  shootout: { on: boolean; them: number; kicks: ShootoutKick[] }
  /** Duración del partido en minutos (de los periodos del deporte; se ajusta si hubo tiempo extra). Solo para calcular minutos. */
  duration: number | null
}

export function emptyRow(r?: Pick<RosterEntry, 'jersey_number' | 'position'>): LineupRow {
  return { played: false, is_starter: false, sport_position_id: r?.position?.id ?? null, jersey_number: r?.jersey_number ?? null, minutes_played: null }
}

/** Estado inicial a partir del evento guardado; si no hay alineación, se precargan los convocados. */
export function sheetFromEvent(ev: EventDetail, roster: RosterEntry[]): SheetState {
  const lineup: Record<number, LineupRow> = {}
  roster.forEach((r) => { lineup[r.id] = emptyRow(r) })

  if (ev.lineup.length) {
    ev.lineup.forEach((l) => {
      lineup[l.player_id] = {
        played: true, is_starter: l.is_starter, sport_position_id: l.sport_position_id,
        jersey_number: l.jersey_number, minutes_played: l.minutes_played,
      }
    })
  } else {
    // Se precargan los convocados que llegaron (Asiste o Llegó tarde); No asiste, Lesión y No justificado no juegan.
    const status = new Map(ev.attendance.map((x) => [x.player_id, x.status]))
    const arrived = (id: number) => !ev.attendance.length || status.get(id) === 'present' || status.get(id) === 'late'
    ev.callups.filter((c) => c.status === 'called' && arrived(c.player_id)).forEach((c) => {
      if (lineup[c.player_id]) lineup[c.player_id].played = true
    })
  }

  applyAttendanceStarters(lineup, ev)

  const stats: StatTap[] = []
  const subs: Sub[] = []
  const other: MatchAction[] = []
  ev.actions.forEach((a) => {
    const type = a.type ?? 'stat'
    if (type === 'stat' && a.stat_code && a.player_id) {
      stats.push({ stat_code: a.stat_code, player_id: a.player_id, value: a.value ?? 1, minute: a.minute ?? null, period: a.period ?? null })
    } else if (type === 'sub_in') {
      subs.push({ in_id: a.player_id ?? null, out_id: a.related_player_id ?? null, minute: a.minute ?? null, ...(a.id ? { id: a.id } : {}) })
    } else if (type !== 'sub_out') {
      other.push(a)
    }
  })

  const so = ev.shootout
  return {
    score_us: ev.score_us ?? 0, score_them: ev.score_them ?? 0, lineup, stats, subs, other,
    shootout: { on: !!so, them: so?.score_them ?? 0, kicks: so?.kicks ?? [] },
    duration: matchLength(ev.sport),
  }
}

/**
 * Titular o suplente se marca solo en Asistencia (la ficha ya no lo edita). Si la asistencia lo trae,
 * manda sobre lo guardado en la ficha; si no trae ninguno (partidos viejos), se conserva la ficha.
 */
export function applyAttendanceStarters(lineup: Record<number, LineupRow>, ev: Pick<EventDetail, 'attendance'>): Record<number, LineupRow> {
  const marked = ev.attendance.filter((a) => typeof a.is_starter === 'boolean')
  if (!marked.length) return lineup
  Object.values(lineup).forEach((r) => { r.is_starter = false })
  marked.forEach((a) => {
    const r = lineup[a.player_id]
    if (!r) return
    r.played = true
    r.is_starter = a.is_starter as boolean
  })
  return lineup
}

// ── Cambios y minutos jugados ───────────────────────────────────────────────

/** Duración reglamentaria: periodos × minutos por periodo (null si el deporte no tiene reloj, p. ej. voleibol). */
export function matchLength(sport: Pick<Sport, 'periods' | 'period_minutes'> | null | undefined): number | null {
  return sport?.periods && sport.period_minutes ? sport.periods * sport.period_minutes : null
}

/**
 * Expulsados: tarjeta roja, o segunda amarilla (= roja). Jugador → minuto de la expulsión
 * (el primero que aplique; null si la tarjeta no tiene minuto).
 */
export function expulsions(s: SheetState): Map<number, number | null> {
  const reds = new Map<number, (number | null)[]>()
  const yellows = new Map<number, (number | null)[]>()
  for (const t of s.stats) {
    const into = t.stat_code === 'red_card' ? reds : t.stat_code === 'yellow_card' ? yellows : null
    if (!into) continue
    const list = into.get(t.player_id) ?? []
    for (let k = 0; k < Math.max(1, t.value); k++) list.push(t.minute)
    into.set(t.player_id, list)
  }
  const out = new Map<number, number | null>()
  const firstKnown = (xs: (number | null)[]) => xs.filter((m): m is number => m !== null).sort((a, b) => a - b)[0] ?? null
  reds.forEach((mins, id) => out.set(id, firstKnown(mins)))
  yellows.forEach((mins, id) => {
    if (mins.length < 2) return
    // La segunda amarilla (por minuto; las que no tienen minuto van al final).
    const sorted = [...mins].sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
    const second = sorted[1]
    const prev = out.get(id)
    out.set(id, prev === undefined ? second : prev === null ? second : second === null ? prev : Math.min(prev, second))
  })
  return out
}

/** Quiénes están en la cancha justo antes del cambio `index` (titulares + cambios anteriores, en orden). */
export function onFieldAt(s: SheetState, index: number): Set<number> {
  const on = new Set(Object.entries(s.lineup).filter(([, r]) => r.played && r.is_starter).map(([id]) => Number(id)))
  s.subs.slice(0, index).filter((x) => x.saved !== false).forEach((x) => {
    if (x.out_id !== null) on.delete(x.out_id)
    if (x.in_id !== null) on.add(x.in_id)
  })
  // Ahora mismo (cambio nuevo): el expulsado ya no está en la cancha y no se le puede sacar de cambio.
  if (index >= s.subs.length) expulsions(s).forEach((_, id) => on.delete(id))
  return on
}

/** Quiénes ya salieron antes del cambio `index` (sin cambios ilimitados no pueden volver a entrar). */
export function wentOutBefore(s: SheetState, index: number): Set<number> {
  const out = new Set(s.subs.slice(0, index).filter((x) => x.saved !== false).map((x) => x.out_id).filter((id): id is number => id !== null))
  // El expulsado no puede volver a entrar.
  if (index >= s.subs.length) expulsions(s).forEach((_, id) => out.add(id))
  return out
}

export interface PlayTime {
  /** Tramos en la cancha: desde el minuto `from` hasta `to` (null = no se sabe cuándo terminó). */
  segments: { from: number; to: number | null }[]
  /** Suma de los tramos; null si falta la duración del partido para alguno. */
  minutes: number | null
  /** Minuto en que fue expulsado (roja o segunda amarilla); su último tramo termina ahí. */
  expelledAt?: number
}

/**
 * Minutos de cada jugador según titulares y cambios.
 * Ej.: Mateo (titular) sale al 10 → 10'. Diego (titular) sale al 40 → 40'. Valeria entra al 40 en un partido de 80 → 40'.
 * Los cambios sin minuto o sin jugadores no cuentan.
 */
export function playTimes(s: SheetState): Map<number, PlayTime> {
  const out = new Map<number, PlayTime>()
  const on = new Map<number, number>()
  const seg = (id: number, from: number, to: number | null) => {
    const t = out.get(id) ?? { segments: [], minutes: 0 }
    t.segments.push({ from, to })
    out.set(id, t)
  }
  Object.entries(s.lineup).forEach(([id, r]) => { if (r.played && r.is_starter) on.set(Number(id), 0) })
  savedSubs(s).forEach((x) => {
    if (x.minute === null || x.in_id === null || x.out_id === null) return
    const start = on.get(x.out_id)
    if (start !== undefined) { seg(x.out_id, start, Math.max(start, x.minute)); on.delete(x.out_id) }
    if (!on.has(x.in_id)) on.set(x.in_id, x.minute)
  })
  // Expulsión (roja o 2.ª amarilla con minuto): sale de la cancha en ese minuto, sin reemplazo.
  expulsions(s).forEach((m, id) => {
    const start = on.get(id)
    if (m === null || start === undefined || m < start) return
    seg(id, start, m)
    on.delete(id)
    out.get(id)!.expelledAt = m
  })
  on.forEach((from, id) => seg(id, from, s.duration === null ? null : Math.max(from, s.duration)))
  out.forEach((t) => {
    t.minutes = t.segments.every((g) => g.to !== null) ? t.segments.reduce((n, g) => n + (g.to! - g.from), 0) : null
  })
  return out
}

/** Pone los minutos calculados en la alineación (salvo los que el coach escribió a mano) y marca "jugó" a quien entró. */
export function withMinutes(s: SheetState): SheetState {
  const times = playTimes(s)
  if (!times.size) return s
  const lineup = { ...s.lineup }
  // Quien ya no está en ningún cambio guardado (se quitó o se editó) pierde los minutos calculados.
  Object.entries(lineup).forEach(([id, r]) => {
    if (!times.has(Number(id)) && !r.is_starter && !r.minutes_manual && r.minutes_played !== null) lineup[Number(id)] = { ...r, minutes_played: null }
  })
  times.forEach((t, id) => {
    const r = lineup[id] ?? emptyRow()
    lineup[id] = { ...r, played: true, ...(r.minutes_manual || t.minutes === null ? {} : { minutes_played: t.minutes }) }
  })
  return { ...s, lineup }
}

/** Avisos de cambios mal llenados: fuera de orden o con minuto mayor a la duración. */
export function subWarnings(s: SheetState): string[] {
  const w: string[] = []
  const subs = savedSubs(s)
  const mins = subs.map((x) => x.minute).filter((m): m is number => m !== null)
  if (mins.some((m, i) => i > 0 && m < mins[i - 1])) w.push('Los cambios deben ir en orden: el minuto de cada cambio no puede ser menor que el del anterior.')
  if (s.duration !== null && mins.some((m) => m > s.duration!)) w.push(`Hay un cambio después del minuto ${s.duration}. Ajuste la duración si hubo tiempo extra.`)
  if (subs.some((x) => x.in_id !== null && x.out_id !== null && x.minute === null)) w.push('Falta el minuto en algún cambio: sin él no se pueden calcular los minutos.')
  return w
}

/**
 * Reloj del partido: inicio de cada tiempo (ISO). Minuto de juego = tiempos anteriores completos + lo que va del actual.
 * Ej.: 2.º tiempo de 45' iniciado hace 10 min 20 s → minuto 56.
 */
export function clockMinute(starts: string[], periodMinutes: number | null | undefined, now = Date.now()): { period: number; minute: number } | null {
  if (!starts.length || !periodMinutes) return null
  const period = starts.length
  const elapsed = Math.max(0, Math.floor((now - new Date(starts[period - 1]).getTime()) / 60_000))
  return { period, minute: (period - 1) * periodMinutes + elapsed + 1 }
}

/** Segundos de juego para el cronómetro: tiempos anteriores completos + lo que va del actual (hasta `now`). */
export function clockSeconds(starts: string[], periodMinutes: number | null | undefined, now = Date.now()): number | null {
  if (!starts.length || !periodMinutes) return null
  const period = starts.length
  return (period - 1) * periodMinutes * 60 + Math.max(0, Math.floor((now - new Date(starts[period - 1]).getTime()) / 1000))
}

/** 754 → «12:34» */
export function mmss(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

/** Por qué no se puede guardar el cambio `index` todavía (null = se puede). */
export function subError(s: SheetState, index: number, unlimited = false): string | null {
  const x = s.subs[index]
  if (!x) return null
  if (x.out_id === null || x.in_id === null || x.minute === null) return 'Elija quién sale, quién entra y el minuto.'
  const field = onFieldAt(s, s.subs.length)
  if (!field.has(x.out_id)) return 'Quien sale debe estar en la cancha.'
  if (field.has(x.in_id)) return 'Quien entra ya está en la cancha.'
  if (!unlimited && wentOutBefore(s, s.subs.length).has(x.in_id)) return 'Ese jugador ya salió y no puede volver a entrar.'
  const last = savedSubs(s).reduce((m, y) => Math.max(m, y.minute ?? 0), 0)
  if (x.minute < last) return `El minuto no puede ser menor que el del último cambio guardado (${last}').`
  if (s.duration !== null && x.minute > s.duration) return `El minuto pasa la duración del partido (${s.duration}'). Ajústela si hubo tiempo extra.`
  return null
}

/** «Guardar cambio»: lo marca como guardado (con su id de la API, si lo hay) y lo ordena por minuto con los demás guardados. */
export function saveSub(s: SheetState, index: number, id?: number): SheetState {
  const subs = s.subs.map((x, i) => (i === index ? { ...x, saved: true, ...(id ? { id } : {}) } : x))
  const saved = subs.filter((x) => x.saved !== false).sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0))
  return withMinutes({ ...s, subs: [...saved, ...subs.filter((x) => x.saved === false)] })
}

/** Estadísticas que la PC no muestra en la ficha (lo pidió el colegio). Si ya existían, se conservan al guardar. */
// Asistencia de gol (`assist`) volvió a mostrarse (pedido del dueño 2026-12-02); autogol y atajada siguen ocultas.
export const HIDDEN_STAT_CODES = new Set(['own_goal', 'save'])

/** Nombre en pantalla: «Asistencia de gol» para no confundirla con la asistencia al partido. */
export function statLabel(t: Pick<StatType, 'code' | 'name'>): string {
  return t.code === 'assist' ? 'Asistencia de gol' : t.name
}

export function visibleStatTypes(types: StatType[]): StatType[] {
  return types.filter((t) => !HIDDEN_STAT_CODES.has(t.code))
}

/** Gol en contra: solo para el portero; se suma solo cuando el rival anota. */
export const CONCEDED = 'goal_conceded'

/** Portero: posición POR del catálogo (o una posición del colegio llamada Portero/Arquero). */
export function isGoalkeeper(positionId: number | null, positions: Position[]): boolean {
  const p = positions.find((x) => x.id === positionId)
  return !!p && (p.code.toUpperCase() === 'POR' || p.code.toUpperCase() === 'GK' || /portero|arquero/i.test(p.name))
}

/** Portero que recibe el gol: el que jugó, y si jugaron varios, el titular. */
export function goalkeeperFor(s: SheetState, positions: Position[]): number | null {
  const gks = Object.entries(s.lineup)
    .filter(([, r]) => r.played && isGoalkeeper(r.sport_position_id, positions))
    .map(([id, r]) => ({ id: Number(id), starter: r.is_starter }))
  return (gks.find((g) => g.starter) ?? gks[0])?.id ?? null
}

/**
 * Cambia el marcador del rival. Si el catálogo tiene "Gol en contra", el gol se le suma (o se le quita)
 * al portero que jugó.
 */
export function rivalScore(s: SheetState, delta: 1 | -1, statTypes: StatType[], positions: Position[], at: PlayAt = NO_TIME): SheetState {
  const score_them = Math.min(999, Math.max(0, s.score_them + delta))
  if (score_them === s.score_them) return s
  let next = { ...s, score_them }
  if (!statTypes.some((t) => t.code === CONCEDED)) return next
  if (delta > 0) {
    const gk = goalkeeperFor(s, positions)
    if (gk !== null) next = { ...next, stats: [...next.stats, { stat_code: CONCEDED, player_id: gk, value: 1, minute: at.minute, period: at.period }] }
  } else {
    const last = [...next.stats].reverse().find((t) => t.stat_code === CONCEDED)
    if (last) next = tapMinus(next, last.player_id, CONCEDED)
  }
  return next
}

export function statCount(s: SheetState, playerId: number, code: string): number {
  return s.stats.reduce((n, t) => (t.player_id === playerId && t.stat_code === code ? n + t.value : n), 0)
}

/** Minuto y tiempo del cronómetro en que se registra una jugada (null si no hay reloj). */
export interface PlayAt { minute: number | null; period: number | null }
export const NO_TIME: PlayAt = { minute: null, period: null }

/** + : agrega una acción {stat_code, player_id, minute, period}. El jugador queda marcado como "jugó". */
export function tapPlus(s: SheetState, playerId: number, code: string, statTypes?: StatType[], at: PlayAt = NO_TIME): SheetState {
  const row = s.lineup[playerId] ?? emptyRow()
  return withScore({
    ...s,
    lineup: { ...s.lineup, [playerId]: { ...row, played: true } },
    stats: [...s.stats, { stat_code: code, player_id: playerId, value: 1, minute: at.minute, period: at.period }],
  }, statTypes)
}

/** Corrige el minuto de una jugada ya registrada (índice en `stats`); vacío = sin minuto (y sin tiempo). */
export function setPlayMinute(s: SheetState, index: number, minute: number | null): SheetState {
  const t = s.stats[index]
  if (!t) return s
  const stats = [...s.stats]
  stats[index] = { ...t, minute, period: minute === null ? null : t.period }
  return { ...s, stats }
}

/** El marcador de nuestro equipo es la suma de lo que anotaron nuestros jugadores. */
function withScore(s: SheetState, statTypes?: StatType[]): SheetState {
  return statTypes ? { ...s, score_us: scoredByPlayers(s, statTypes) } : s
}

/** − : quita la última acción de ese jugador y estadística (o resta 1 si tenía valor > 1). */
export function tapMinus(s: SheetState, playerId: number, code: string, statTypes?: StatType[]): SheetState {
  for (let i = s.stats.length - 1; i >= 0; i--) {
    const t = s.stats[i]
    if (t.player_id === playerId && t.stat_code === code) {
      const stats = [...s.stats]
      if (t.value > 1) stats[i] = { ...t, value: t.value - 1 }
      else stats.splice(i, 1)
      return withScore({ ...s, stats }, statTypes)
    }
  }
  return s
}

/** Suma de lo que anotaron nuestros jugadores según `scores` del catálogo (autogol no cuenta). */
export function scoredByPlayers(s: SheetState, statTypes: StatType[]): number {
  const pts = new Map(statTypes.map((t) => [t.code, t.scores]))
  return s.stats.reduce((n, t) => (t.stat_code === 'own_goal' ? n : n + (pts.get(t.stat_code) ?? 0) * t.value), 0)
}

// ── Penales ──
export const isTied = (s: SheetState) => s.score_us === s.score_them
/** Penales anotados por nuestro equipo = marcador de penales nuestro. */
export const shootoutUs = (s: SheetState) => (s.shootout?.kicks ?? []).filter((k) => k.scored).length
export const kickCount = (s: SheetState, playerId: number, scored: boolean) =>
  (s.shootout?.kicks ?? []).filter((k) => k.player_id === playerId && k.scored === scored).length

export function kickPlus(s: SheetState, playerId: number, scored: boolean): SheetState {
  return { ...s, shootout: { ...s.shootout, kicks: [...s.shootout.kicks, { player_id: playerId, scored }] } }
}

export function kickMinus(s: SheetState, playerId: number, scored: boolean): SheetState {
  const kicks = [...s.shootout.kicks]
  for (let i = kicks.length - 1; i >= 0; i--) {
    if (kicks[i].player_id === playerId && kicks[i].scored === scored) {
      kicks.splice(i, 1)
      return { ...s, shootout: { ...s.shootout, kicks } }
    }
  }
  return s
}

export interface SheetPayload {
  score_us: number
  score_them: number
  publish: boolean
  lineup: { player_id: number; is_starter: boolean; sport_position_id: number | null; jersey_number: number | null; minutes_played: number | null }[]
  actions: MatchAction[]
  /** null = sin penales (o el marcador ya no está empatado). */
  shootout: { score_us: number; score_them: number; kicks: ShootoutKick[] } | null
}

export function toPayload(s: SheetState, publish: boolean): SheetPayload {
  const lineup = Object.entries(s.lineup)
    .filter(([, r]) => r.played)
    .map(([id, r]) => ({
      player_id: Number(id), is_starter: r.is_starter, sport_position_id: r.sport_position_id,
      jersey_number: r.jersey_number, minutes_played: r.minutes_played,
    }))

  const actions: MatchAction[] = [
    ...s.stats.map((t) => ({
      stat_code: t.stat_code, player_id: t.player_id, value: t.value,
      ...(t.minute !== null ? { minute: t.minute } : {}), ...(t.period !== null ? { period: t.period } : {}),
    })),
    ...savedSubs(s)
      .filter((x) => x.in_id || x.out_id)
      .map((x) => ({ type: 'sub_in' as const, player_id: x.in_id, related_player_id: x.out_id, ...(x.minute !== null ? { minute: x.minute } : {}) })),
    ...s.other,
  ]

  const so = s.shootout?.on && isTied(s) ? { score_us: shootoutUs(s), score_them: s.shootout.them, kicks: s.shootout.kicks } : null
  return { score_us: s.score_us, score_them: s.score_them, publish, lineup, actions, shootout: so }
}

// Borrador local mientras se edita (por si se pierde la señal en la cancha).
const draftKey = (slug: string, eventId: number) => `ppd.pc.sheet.${slug}.${eventId}`

export interface Draft { state: SheetState; savedAt: string }

export function saveDraft(slug: string, eventId: number, state: SheetState): void {
  try {
    localStorage.setItem(draftKey(slug, eventId), JSON.stringify({ state, savedAt: new Date().toISOString() } satisfies Draft))
  } catch {
    /* almacenamiento lleno o bloqueado: se ignora */
  }
}

export function loadDraft(slug: string, eventId: number): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(slug, eventId)) ?? 'null') as Draft | null
    if (!d?.state?.lineup) return null
    // Borradores guardados antes de que existieran los penales
    d.state.shootout ??= { on: false, them: 0, kicks: [] }
    // …y antes de la duración (se completa con la del deporte al recuperarlo)
    if (d.state.duration === undefined) d.state.duration = null
    return d
  } catch {
    return null
  }
}

export function clearDraft(slug: string, eventId: number): void {
  localStorage.removeItem(draftKey(slug, eventId))
}
