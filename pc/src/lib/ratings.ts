/** Evaluación del jugador por partido (1–10), pedida a la API como v1.33: `event.player_ratings`. */
export type RatingCode = 'tactics' | 'attitude' | 'speed' | 'technique' | 'physical'
export const RATING_ATTRS: { code: RatingCode; name: string }[] = [
  { code: 'tactics', name: 'Táctica' },
  { code: 'attitude', name: 'Actitud' },
  { code: 'speed', name: 'Velocidad' },
  { code: 'technique', name: 'Técnica' },
  { code: 'physical', name: 'Físico' },
]
export type PlayerRating = { player_id: number } & Partial<Record<RatingCode, number | null>>
export type RatingsState = Record<number, Partial<Record<RatingCode, number | null>>>

export function ratingsFromEvent(list: PlayerRating[] | undefined | null): RatingsState {
  const out: RatingsState = {}
  for (const r of list ?? []) {
    const v: Partial<Record<RatingCode, number | null>> = {}
    for (const a of RATING_ATTRS) if (typeof r[a.code] === 'number') v[a.code] = r[a.code]
    if (Object.keys(v).length) out[r.player_id] = v
  }
  return out
}

/** Solo jugadores con al menos un criterio; los vacíos van como null. Valores enteros 1–10. */
export function ratingsPayload(state: RatingsState, playerIds?: Set<number>): { ratings: PlayerRating[] } {
  const ratings: PlayerRating[] = []
  for (const [id, v] of Object.entries(state)) {
    const pid = Number(id)
    if (playerIds && !playerIds.has(pid)) continue
    if (!RATING_ATTRS.some((a) => typeof v[a.code] === 'number')) continue
    const row: PlayerRating = { player_id: pid }
    for (const a of RATING_ATTRS) {
      const x = v[a.code]
      row[a.code] = typeof x === 'number' ? Math.min(10, Math.max(1, Math.round(x))) : null
    }
    ratings.push(row)
  }
  return { ratings }
}

export function sameRatings(a: RatingsState, b: RatingsState): boolean {
  const ids = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const id of ids) for (const r of RATING_ATTRS) if ((a[Number(id)]?.[r.code] ?? null) !== (b[Number(id)]?.[r.code] ?? null)) return false
  return true
}
