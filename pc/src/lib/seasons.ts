import { nowGt, ymd } from './dates'
import type { Season } from './types'

export type SeasonStatus = 'upcoming' | 'in_progress' | 'finished'

/** «Temporada 2026-2027» · «temporada 2025» se deja como está (no «Temporada temporada 2025»). */
export function seasonTitle(s: Pick<Season, 'name'>): string {
  const n = s.name.trim()
  return /^temporada\b/i.test(n) ? n.charAt(0).toUpperCase() + n.slice(1) : `Temporada ${n}`
}

/** Por fechas (hora de Guatemala): por empezar, en curso o terminada. Sin fechas: null. */
export function seasonStatus(s: Pick<Season, 'starts_on' | 'ends_on' | 'progress'>, today = ymd(nowGt())): SeasonStatus | null {
  if (s.progress?.status) return s.progress.status
  if (!s.starts_on && !s.ends_on) return null
  if (s.starts_on && s.starts_on > today) return 'upcoming'
  if (s.ends_on && s.ends_on < today) return 'finished'
  return 'in_progress'
}

/**
 * La temporada que por fechas debería ser la actual: la que incluye hoy (si hay varias, la que empezó más tarde).
 * null si ninguna incluye hoy.
 */
export function seasonByDate(all: Season[], today = ymd(nowGt())): Season | null {
  return all.filter((s) => seasonStatus(s, today) === 'in_progress' && (s.starts_on || s.ends_on))
    .sort((a, b) => (b.starts_on ?? '').localeCompare(a.starts_on ?? ''))[0] ?? null
}
