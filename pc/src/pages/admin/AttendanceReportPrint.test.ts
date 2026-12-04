import { describe, expect, it } from 'vitest'
import type { AttendanceReportEvent } from '../../lib/types'
import { activityTitle, initials, weekBuckets } from './AttendanceReportPrint'

const ev = (id: number, starts_at: string, status: AttendanceReportEvent['status']): AttendanceReportEvent =>
  ({ id, type: 'match', starts_at, display_title: 'x', team: { id: 1, name: 'Sub-15' }, coach_ids: [2], called: 2, marked: 0, status })

describe('reporte PDF', () => {
  it('iniciales del colegio', () => {
    expect(initials('Colegio Demo ppd')).toBe('CD')
    expect(initials('Liceo Javier')).toBe('LJ')
  })
  it('la actividad no repite el equipo', () => {
    expect(activityTitle({ display_title: 'Sub-15 Masculino vs Liceo Uno', team: { id: 1, name: 'Sub-15 Masculino' } })).toBe('vs Liceo Uno')
    expect(activityTitle({ display_title: 'Entreno técnico', team: { id: 1, name: 'Sub-15 Masculino' } })).toBe('Entreno técnico')
  })
  it('agrupa por semana desde el inicio del periodo', () => {
    const w = weekBuckets([ev(1, '2026-11-03T16:00:00Z', 'done'), ev(2, '2026-11-12T16:00:00Z', 'missing'), ev(3, '2026-12-03T16:00:00Z', 'partial')], '2026-11-03', '2026-12-03')
    expect(w).toHaveLength(5)
    expect(w[0]).toMatchObject({ start: '2026-11-03', done: 1 })
    expect(w[1]).toMatchObject({ missing: 1 })
    expect(w[4]).toMatchObject({ start: '2026-12-01', end: '2026-12-03', partial: 1 })
  })
})
