import type { EventDetail } from './types'

export type StepTab = 'convocatoria' | 'asistencia' | 'ficha'
export const STEP_LABEL: Record<StepTab, string> = { convocatoria: 'Convocatoria', asistencia: 'Asistencia', ficha: 'Ficha del partido' }

type Ev = Pick<EventDetail, 'callups' | 'attendance' | 'result_published_at'>

/** Paso 1 listo: hay al menos un convocado guardado. */
export function callupsDone(e: Ev): boolean {
  return e.callups.some((c) => c.status === 'called')
}

/** Paso 2 listo: todos los convocados tienen su asistencia guardada. */
export function attendanceDone(e: Ev): boolean {
  const called = e.callups.filter((c) => c.status === 'called').map((c) => c.player_id)
  const marked = new Set(e.attendance.map((a) => a.player_id))
  return called.length > 0 && called.every((id) => marked.has(id))
}

export function stepDone(e: Ev, tab: StepTab): boolean {
  return tab === 'convocatoria' ? callupsDone(e) : tab === 'asistencia' ? attendanceDone(e) : !!e.result_published_at
}

/**
 * Regla de pasos: no se llena la asistencia sin convocatoria, ni la ficha sin asistencia.
 * Devuelve el paso anterior que falta (se puede ver el paso, pero no editarlo), o null si se puede editar.
 */
export function missingStep(e: Ev, tab: StepTab): StepTab | null {
  if (tab === 'convocatoria') return null
  if (!callupsDone(e)) return 'convocatoria'
  if (tab === 'ficha' && !attendanceDone(e)) return 'asistencia'
  return null
}
