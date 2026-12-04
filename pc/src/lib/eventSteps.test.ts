import { describe, expect, it } from 'vitest'
import { attendanceDone, missingStep } from './eventSteps'

const called = (id: number) => ({ player_id: id, status: 'called' }) as never
const att = (id: number) => ({ player_id: id, status: 'present' }) as never
const ev = (callups: never[], attendance: never[]) => ({ callups, attendance, result_published_at: null })

describe('pasos del evento', () => {
  it('sin convocatoria: asistencia y ficha bloqueadas por el paso 1', () => {
    expect(missingStep(ev([], []), 'convocatoria')).toBeNull()
    expect(missingStep(ev([], []), 'asistencia')).toBe('convocatoria')
    expect(missingStep(ev([], []), 'ficha')).toBe('convocatoria')
  })
  it('con convocatoria y asistencia incompleta: la ficha espera la asistencia', () => {
    const e = ev([called(1), called(2)], [att(1)])
    expect(attendanceDone(e)).toBe(false)
    expect(missingStep(e, 'asistencia')).toBeNull()
    expect(missingStep(e, 'ficha')).toBe('asistencia')
  })
  it('todo listo', () => {
    expect(missingStep(ev([called(1)], [att(1)]), 'ficha')).toBeNull()
  })
})
