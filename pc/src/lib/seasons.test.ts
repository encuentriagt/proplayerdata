import { describe, expect, it } from 'vitest'
import type { Season } from './types'
import { seasonByDate, seasonStatus, seasonTitle } from './seasons'

const s = (id: number, starts_on: string | null, ends_on: string | null, is_current = false, name = `T${id}`): Season => ({ id, name, starts_on, ends_on, is_current })

describe('temporadas', () => {
  it('no repite «Temporada»', () => {
    expect(seasonTitle({ name: 'temporada 2025' })).toBe('Temporada 2025')
    expect(seasonTitle({ name: '2026-2027' })).toBe('Temporada 2026-2027')
  })
  it('estado por fechas', () => {
    expect(seasonStatus(s(1, '2026-08-01', '2027-06-30'), '2026-12-03')).toBe('in_progress')
    expect(seasonStatus(s(1, '2025-01-01', '2025-12-31'), '2026-12-03')).toBe('finished')
    expect(seasonStatus(s(1, '2027-01-01', '2027-12-31'), '2026-12-03')).toBe('upcoming')
    expect(seasonStatus(s(1, null, null), '2026-12-03')).toBeNull()
  })
  it('la que incluye hoy', () => {
    const all = [s(1, '2025-01-01', '2025-12-31', true), s(2, '2026-08-01', '2027-06-30')]
    expect(seasonByDate(all, '2026-12-03')?.id).toBe(2)
    expect(seasonByDate(all, '2026-07-15')).toBeNull()
  })
})
