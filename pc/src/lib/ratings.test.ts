import { describe, expect, it } from 'vitest'
import { ratingsFromEvent, ratingsPayload, sameRatings } from './ratings'

describe('evaluación por partido', () => {
  it('lee la de la API y arma el envío (1–10, vacíos en null, sin jugadores vacíos)', () => {
    const s = ratingsFromEvent([{ player_id: 1, tactics: 8, psychological: 9, socio_affective: null }, { player_id: 2 }])
    expect(s).toEqual({ 1: { tactics: 8, psychological: 9 } })
    expect(ratingsPayload({ ...s, 3: { physical: 12 }, 4: {} })).toEqual({ ratings: [
      { player_id: 1, technique: null, tactics: 8, physical: null, psychological: 9, socio_affective: null },
      { player_id: 3, technique: null, tactics: null, physical: 10, psychological: null, socio_affective: null },
    ] })
  })
  it('solo de quienes jugaron y detecta cambios', () => {
    expect(ratingsPayload({ 1: { socio_affective: 5 }, 2: { socio_affective: 6 } }, new Set([2])).ratings.map((r) => r.player_id)).toEqual([2])
    expect(sameRatings({ 1: { socio_affective: 5 } }, { 1: { socio_affective: 5, tactics: null } })).toBe(true)
    expect(sameRatings({ 1: { socio_affective: 5 } }, { 1: { socio_affective: 6 } })).toBe(false)
  })
  it('v1.40: nunca envía attitude ni speed (la API responde 422); de partidos viejos los ignora', () => {
    const viejo = ratingsFromEvent([{ player_id: 1, tactics: 7, attitude: 9, speed: 8 } as never])
    expect(viejo).toEqual({ 1: { tactics: 7 } })
    const row = ratingsPayload(viejo).ratings[0]
    expect(Object.keys(row)).toEqual(['player_id', 'technique', 'tactics', 'physical', 'psychological', 'socio_affective'])
  })
})
