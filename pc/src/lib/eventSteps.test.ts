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
  it('partido: quien llegó necesita Titular o Suplente', () => {
    const sinRol = { ...ev([called(1), called(2)], [att(1), { player_id: 2, status: 'excused' } as never]), type: 'match' as const }
    expect(attendanceDone(sinRol)).toBe(false)
    expect(missingStep(sinRol, 'ficha')).toBe('asistencia')
    const conRol = { ...sinRol, attendance: [{ player_id: 1, status: 'present', is_starter: false } as never, { player_id: 2, status: 'excused' } as never] }
    expect(attendanceDone(conRol)).toBe(true)
    // En entrenos no hay titulares
    expect(attendanceDone({ ...sinRol, type: 'training' as const })).toBe(true)
  })
  it('No asiste, Lesión y No justificado no necesitan Titular o Suplente', () => {
    const e = { ...ev([called(1), called(2), called(3), called(4)], [
      { player_id: 1, status: 'present', is_starter: true } as never,
      { player_id: 2, status: 'excused' } as never, { player_id: 3, status: 'injured' } as never, { player_id: 4, status: 'absent' } as never,
    ]), type: 'match' as const }
    expect(attendanceDone(e)).toBe(true)
    expect(missingStep(e, 'ficha')).toBeNull()
  })
  it('todo listo', () => {
    expect(missingStep(ev([called(1)], [att(1)]), 'ficha')).toBeNull()
  })
})
