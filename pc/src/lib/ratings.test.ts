import { describe, expect, it } from 'vitest'
import { ratingsFromEvent, ratingsPayload, sameRatings } from './ratings'

describe('evaluación por partido', () => {
  it('lee la de la API y arma el envío (1–10, vacíos en null, sin jugadores vacíos)', () => {
    const s = ratingsFromEvent([{ player_id: 1, tactics: 8, attitude: 9, speed: null }, { player_id: 2 }])
    expect(s).toEqual({ 1: { tactics: 8, attitude: 9 } })
    expect(ratingsPayload({ ...s, 3: { physical: 12 }, 4: {} })).toEqual({ ratings: [
      { player_id: 1, tactics: 8, attitude: 9, speed: null, technique: null, physical: null },
      { player_id: 3, tactics: null, attitude: null, speed: null, technique: null, physical: 10 },
    ] })
  })
  it('solo de quienes jugaron y detecta cambios', () => {
    expect(ratingsPayload({ 1: { speed: 5 }, 2: { speed: 6 } }, new Set([2])).ratings.map((r) => r.player_id)).toEqual([2])
    expect(sameRatings({ 1: { speed: 5 } }, { 1: { speed: 5, tactics: null } })).toBe(true)
    expect(sameRatings({ 1: { speed: 5 } }, { 1: { speed: 6 } })).toBe(false)
  })
})
