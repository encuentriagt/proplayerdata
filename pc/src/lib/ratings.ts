/**
 * Evaluación del jugador por partido (1–10): `event.player_ratings`.
 * v1.40: Técnico, Táctico, Físico, Psicológico y Socioafectivo (en ese orden). `attitude` y `speed` ya no existen
 * (la API responde 422 si se envían); en partidos viejos, Psicológico y Socioafectivo vienen null.
 */
export type RatingCode = 'technique' | 'tactics' | 'physical' | 'psychological' | 'socio_affective'
export const RATING_ATTRS: { code: RatingCode; name: string }[] = [
  { code: 'technique', name: 'Técnico' },
  { code: 'tactics', name: 'Táctico' },
  { code: 'physical', name: 'Físico' },
  { code: 'psychological', name: 'Psicológico' },
  { code: 'socio_affective', name: 'Socioafectivo' },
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
