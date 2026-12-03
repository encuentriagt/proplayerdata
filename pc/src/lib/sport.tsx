import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Season, Sport, Team } from './types'
import { nowGt, ymd } from './dates'

interface SportContextValue {
  /** Deportes activados por la organización que el miembro ve (GET sports). */
  sports: Sport[]
  loading: boolean
  selected: Sport | null
  select: (id: number) => void
  /** Equipos del deporte y de la temporada elegidos. */
  teams: Team[]
  teamIds: Set<number>
  /** Temporadas del miembro: la actual y las pasadas en las que tiene equipos (la actual primero). */
  seasons: Season[]
  season: Season | null
  selectSeason: (id: number) => void
  /** true si se está viendo una temporada que no es la actual. */
  pastSeason: boolean
}

const SportContext = createContext<SportContextValue | null>(null)
const key = (slug: string) => `ppd.pc.sport.${slug}`
const seasonKey = (slug: string) => `ppd.pc.season.${slug}`

/** Temporadas que se muestran: la actual y las que ya empezaron y tienen equipos del miembro. Actual primero; luego la más reciente. */
export function memberSeasons(all: Season[], teams: Team[]): Season[] {
  const today = ymd(nowGt())
  const withTeams = new Set(teams.map((t) => t.season?.id).filter((id): id is number => !!id))
  return all
    .filter((s) => s.is_current || (withTeams.has(s.id) && (!s.starts_on || s.starts_on <= today)))
    .sort((a, b) => Number(b.is_current) - Number(a.is_current) || (b.starts_on ?? '').localeCompare(a.starts_on ?? ''))
}

/** Equipo de la temporada elegida. Un equipo sin temporada cuenta como de la actual. */
export function inSeason(t: Team, season: Season | null): boolean {
  if (!season) return true
  return t.season ? t.season.id === season.id : season.is_current
}

/** Deporte y temporada que se están viendo; se recuerdan por organización en este navegador. */
export function SportProvider({ slug, sports, teams, seasons: allSeasons, loading, children }: { slug: string; sports: Sport[]; teams: Team[]; seasons: Season[]; loading: boolean; children: ReactNode }) {
  const [selectedId, setSelectedId] = useState<number | null>(() => Number(localStorage.getItem(key(slug))) || null)
  const selected = sports.find((s) => s.id === selectedId) ?? sports[0] ?? null
  const [seasonId, setSeasonId] = useState<number | null>(() => Number(localStorage.getItem(seasonKey(slug))) || null)

  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id)
  }, [selected, selectedId])

  const value = useMemo<SportContextValue>(() => {
    const seasons = memberSeasons(allSeasons, teams)
    const season = seasons.find((s) => s.id === seasonId) ?? seasons.find((s) => s.is_current) ?? seasons[0] ?? null
    const sportTeams = selected ? teams.filter((t) => t.sport.id === selected.id && inSeason(t, season)) : []
    return {
      sports,
      loading,
      selected,
      select: (id) => { localStorage.setItem(key(slug), String(id)); setSelectedId(id) },
      teams: sportTeams,
      teamIds: new Set(sportTeams.map((t) => t.id)),
      seasons,
      season,
      selectSeason: (id) => { localStorage.setItem(seasonKey(slug), String(id)); setSeasonId(id) },
      pastSeason: !!season && !season.is_current,
    }
  }, [sports, selected, teams, allSeasons, seasonId, slug, loading])

  return <SportContext.Provider value={value}>{children}</SportContext.Provider>
}

export function useSport(): SportContextValue {
  const ctx = useContext(SportContext)
  if (!ctx) throw new Error('useSport fuera de SportProvider')
  return ctx
}
