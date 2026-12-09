import { useQueries, useQuery } from '@tanstack/react-query'
import { request } from './api'
import { usePc, useRoster, useTeams } from './queries'
import { ymd, nowGt } from './dates'
import type { EventDetail, PcEvent, Player, RosterEntry, Team } from './types'

/**
 * Entrenos abiertos (API v1.41): «Todos los jugadores» (`all`) y «Sin equipo» (`no_team`).
 * No tienen equipo (team_id null) ni deporte; se convoca a jugadores de varios equipos o a los independientes.
 */
export type OpenAudience = 'all' | 'no_team'
export const AUDIENCE_NAME: Record<OpenAudience, string> = { all: 'Todos los jugadores', no_team: 'Sin equipo' }
export const isOpenAudience = (v: unknown): v is OpenAudience => v === 'all' || v === 'no_team'

/** Entreno abierto: sin equipo. */
export const isOpenEvent = (e: Pick<PcEvent, 'team_id' | 'audience'>) => e.team_id === null || isOpenAudience(e.audience)

/** Nombre del grupo del evento: el equipo o «Todos los jugadores» / «Sin equipo». */
export function audienceLabel(e: Pick<PcEvent, 'team_name' | 'audience' | 'audience_name'>): string | null {
  return e.team_name ?? e.audience_name ?? (isOpenAudience(e.audience) ? AUDIENCE_NAME[e.audience] : null)
}

/** ¿Se muestra en las listas del deporte elegido? Los abiertos no tienen deporte: salen en todos. */
export const inTeams = (teamIds: Set<number>, e: Pick<PcEvent, 'team_id'>) => e.team_id === null || teamIds.has(e.team_id)

export interface PlayerGroup { key: string; name: string; players: RosterEntry[] }

const asRoster = (p: Player): RosterEntry => ({ ...p, jersey_number: null, position: null, active: true })

/** Equipos vigentes (sin temporada, la actual o una que no ha terminado): de ahí salen «Todos los jugadores». */
function liveTeams(teams: Team[]): Team[] {
  const today = ymd(nowGt())
  return teams.filter((t) => !t.season || t.season.is_current || !t.season.ends_on || t.season.ends_on >= today)
}

/**
 * Jugadores que se pueden convocar a un entreno abierto, agrupados:
 * `all` → los activos de cada equipo visible (sin repetir) y luego «Sin equipo»; `no_team` → solo «Sin equipo».
 */
export function useOpenTrainingPlayers(audience: OpenAudience | null, teams: Team[]) {
  const { slug, path } = usePc()
  const list = audience === 'all' ? liveTeams(teams) : []
  const rosters = useQueries({
    queries: list.map((t) => ({
      queryKey: [slug, 'roster', t.id],
      queryFn: async () => (await request<RosterEntry[]>(path(`teams/${t.id}/roster`))).data,
      staleTime: 60_000,
    })),
  })
  const noTeam = useQuery({
    queryKey: [slug, 'players', 'no_team'],
    enabled: !!audience,
    staleTime: 60_000,
    queryFn: async () => {
      const all: Player[] = []
      for (let page = 1; page <= 40; page++) {
        const r = await request<Player[], { last_page?: number }>(path('players'), { query: { no_team: 1, page } })
        all.push(...r.data)
        if (!r.meta?.last_page || page >= r.meta.last_page) break
      }
      return all
    },
  })
  const seen = new Set<number>()
  const groups: PlayerGroup[] = []
  list.forEach((t, i) => {
    const players = (rosters[i]?.data ?? []).filter((p) => p.active && !seen.has(p.id) && seen.add(p.id))
    if (players.length) groups.push({ key: `team-${t.id}`, name: t.name, players })
  })
  const independents = (noTeam.data ?? []).filter((p) => !seen.has(p.id) && seen.add(p.id)).map(asRoster)
  if (independents.length) groups.push({ key: 'no_team', name: 'Sin equipo', players: independents })
  return {
    groups,
    players: groups.flatMap((g) => g.players),
    isLoading: !!audience && (noTeam.isLoading || rosters.some((r) => r.isLoading)),
    error: noTeam.error ?? rosters.find((r) => r.error)?.error ?? null,
  }
}

/** Convocado que no está en las listas que ve esta persona (p. ej. jugador de otro equipo en un entreno del admin). */
function fromCallup(id: number, name: string | null): RosterEntry {
  const full = name ?? `Jugador ${id}`
  const [first, ...rest] = full.split(' ')
  return { id, first_name: first, last_name: rest.join(' '), full_name: full, birthdate: null, gender: null, photo_url: null, jersey_number: null, position: null, active: true }
}

/**
 * Jugadores del evento: la plantilla del equipo o, en un entreno abierto, los que se pueden convocar
 * más los ya convocados o con asistencia (para no perder a nadie). Misma forma que useRoster.
 */
export function useEventRoster(event: EventDetail | undefined) {
  const open = !!event && isOpenEvent(event)
  const roster = useRoster(open ? undefined : event?.team_id ?? undefined)
  const audience = open ? (isOpenAudience(event.audience) ? event.audience : 'all') : null
  const teams = useTeams()
  const pool = useOpenTrainingPlayers(audience, open ? teams.data ?? [] : [])
  if (!open) return { data: roster.data, groups: null as PlayerGroup[] | null, isLoading: roster.isLoading, isError: roster.isError, error: roster.error }
  const known = new Set(pool.players.map((p) => p.id))
  const extra: RosterEntry[] = []
  for (const c of [...event.callups, ...event.attendance]) {
    if (known.has(c.player_id)) continue
    known.add(c.player_id)
    extra.push(fromCallup(c.player_id, c.player_name))
  }
  const groups = extra.length ? [...pool.groups, { key: 'otros', name: 'Otros convocados', players: extra }] : pool.groups
  return { data: pool.isLoading ? undefined : [...pool.players, ...extra], groups, isLoading: pool.isLoading, isError: !!pool.error, error: pool.error }
}
