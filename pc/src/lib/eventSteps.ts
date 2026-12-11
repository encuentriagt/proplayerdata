import type { EventDetail } from './types'

/** `evaluacion`: paso 2 del entreno, «Ficha del entreno» (solo la evaluación del coach; los entrenos no llevan asistencia). */
export type StepTab = 'convocatoria' | 'asistencia' | 'ficha' | 'evaluacion'
export const STEP_LABEL: Record<StepTab, string> = { convocatoria: 'Convocatoria', asistencia: 'Asistencia', ficha: 'Ficha del partido', evaluacion: 'Ficha del entreno' }

type Ev = Pick<EventDetail, 'callups' | 'attendance' | 'result_published_at'> & { type?: EventDetail['type']; forfeit?: EventDetail['forfeit']; player_ratings?: EventDetail['player_ratings'] }

/** Paso 1 listo: hay al menos un convocado guardado. */
export function callupsDone(e: Ev): boolean {
  return e.callups.some((c) => c.status === 'called')
}

/**
 * Paso 2 listo: todos los convocados tienen su asistencia guardada y, en partidos,
 * quien llegó (Asiste o Llegó tarde) tiene marcado Titular o Suplente.
 */
export function attendanceDone(e: Ev): boolean {
  const called = e.callups.filter((c) => c.status === 'called').map((c) => c.player_id)
  const byId = new Map(e.attendance.map((a) => [a.player_id, a]))
  return called.length > 0 && called.every((id) => {
    const a = byId.get(id)
    if (!a) return false
    if (e.type !== 'match' || (a.status !== 'present' && a.status !== 'late')) return true
    return a.is_starter === true || a.is_starter === false
  })
}

export function stepDone(e: Ev, tab: StepTab): boolean {
  if (tab === 'evaluacion') return (e.player_ratings?.length ?? 0) > 0
  return tab === 'convocatoria' ? callupsDone(e) : tab === 'asistencia' ? attendanceDone(e) : !!e.result_published_at
}

/**
 * Regla de pasos: no se llena la asistencia sin convocatoria, ni la ficha del partido sin asistencia.
 * La ficha del entreno solo pide la convocatoria.
 * Devuelve el paso anterior que falta (se puede ver el paso, pero no editarlo), o null si se puede editar.
 */
export function missingStep(e: Ev, tab: StepTab): StepTab | null {
  if (tab === 'convocatoria') return null
  // Ganado o perdido por default: la ficha es nula (solo se muestra el resultado), no depende de los pasos.
  if (tab === 'ficha' && e.forfeit) return null
  if (!callupsDone(e)) return 'convocatoria'
  if (tab === 'ficha' && !attendanceDone(e)) return 'asistencia'
  return null
}
