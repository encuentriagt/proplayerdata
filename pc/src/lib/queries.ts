import { useMutation, useQueries, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useRef } from 'react'
import { ApiError, newIdempotencyKey, request, requestIdempotent, type RequestOptions } from './api'
import { pcPath, useOrg } from './org'
import type {
  EventDetail, EventType, Invitation, Position, StatType, Member, PcEvent, PlanGrant, PlanUsage, Player, PlayerDetail,
  RosterEntry, Season, Sport, Team, TeamDetail, SeasonCycleInfo, Evaluation, PlayerReport, AttendanceReport,
} from './types'

export interface Paged<T> { data: T[]; meta: { current_page: number; last_page: number; total: number } }

function usePc() {
  const { slug } = useOrg()
  return { slug, path: (p: string) => pcPath(slug, p) }
}

export function useTeams() {
  const { slug, path } = usePc()
  return useQuery({ queryKey: [slug, 'teams'], queryFn: async () => (await request<Team[]>(path('teams'))).data })
}

export function useTeam(id: number | undefined) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'team', id],
    queryFn: async () => (await request<TeamDetail>(path(`teams/${id}`))).data,
    enabled: !!id,
  })
}

export function useRoster(teamId: number | undefined) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'roster', teamId],
    queryFn: async () => (await request<RosterEntry[]>(path(`teams/${teamId}/roster`))).data,
    enabled: !!teamId,
    staleTime: 60_000, // photo_url vence en 15 min: no se guarda más allá de la caché corta
  })
}

export function useSeasons() {
  const { slug, path } = usePc()
  return useQuery({ queryKey: [slug, 'seasons'], queryFn: async () => (await request<Season[]>(path('seasons'))).data })
}

/**
 * Todos los eventos de una temporada (pasada) de los equipos indicados. La API acepta hasta 120 días por llamada:
 * se piden bloques de 119 días entre el inicio y el fin de la temporada (o hoy, si aún no termina).
 */
export function useSeasonEvents(season: Season | null, params: { type?: EventType; sport_id?: number }, teamIds: Set<number>, enabled = true) {
  const { slug, path } = usePc()
  const today = new Date().toISOString().slice(0, 10)
  const start = season?.starts_on ?? null
  const end = season?.ends_on && season.ends_on < today ? season.ends_on : today
  const ranges: [string, string][] = []
  if (start) {
    for (let from = new Date(`${start}T12:00:00`); from.toISOString().slice(0, 10) <= end; from = new Date(from.getTime() + 119 * 864e5)) {
      const to = new Date(from.getTime() + 118 * 864e5).toISOString().slice(0, 10)
      ranges.push([from.toISOString().slice(0, 10), to < end ? to : end])
    }
  }
  const results = useQueries({
    queries: ranges.map(([from, to]) => {
      const query = { ...params, from, to }
      return { queryKey: [slug, 'events', query], queryFn: async () => (await request<PcEvent[]>(path('events'), { query })).data, enabled: enabled && !!season }
    }),
  })
  const seen = new Set<number>()
  const data = results.flatMap((r) => r.data ?? []).filter((e) => teamIds.has(e.team_id) && !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))
  return { data, isLoading: results.some((r) => r.isLoading), error: results.find((r) => r.isError)?.error ?? null, hasDates: !!start }
}

/** Vista previa del ciclo al elegir las fechas de una temporada (antes de guardar). */
export function useSeasonCycle(starts_on: string, ends_on: string) {
  const { slug, path } = usePc()
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(starts_on) && /^\d{4}-\d{2}-\d{2}$/.test(ends_on)
  return useQuery({
    queryKey: [slug, 'seasons', 'cycle', starts_on, ends_on],
    queryFn: async () => (await request<SeasonCycleInfo>(path('seasons/cycle'), { query: { starts_on, ends_on } })).data,
    enabled: ok,
    retry: false,
    staleTime: 60 * 60_000,
  })
}

/** Deportes activados por la organización que el miembro ve (admin: todos los activados; director/coach: su alcance). */
export function useOrgSports() {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'sports'],
    queryFn: async () => (await request<(Sport & { positions: Position[]; stat_types: StatType[] })[]>(path('sports'))).data,
    staleTime: 5 * 60_000,
  })
}

/** Catálogo general de ppd (todos los deportes). Solo para que el admin elija cuáles activar. */
export function useSports() {
  return useQuery({
    queryKey: ['catalog', 'sports'],
    queryFn: async () => (await request<Sport[]>('catalog/sports')).data,
    staleTime: 30 * 60_000,
  })
}

export function useEvents(params: { from: string; to: string; team_id?: number; type?: EventType; sport_id?: number }) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'events', params],
    queryFn: async () => (await request<PcEvent[]>(path('events'), { query: { ...params } })).data,
  })
}

/** Partidos ya jugados (últimos 120 días), no cancelados y sin resultado publicado. */
export function usePendingSheets(sportId?: number) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'events', 'pending_sheet', sportId],
    queryFn: async () => (await request<PcEvent[]>(path('events'), { query: { pending_sheet: 1, sport_id: sportId } })).data,
  })
}

export function useEvent(id: number | undefined) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'event', id],
    queryFn: async () => (await request<EventDetail>(path(`events/${id}`))).data,
    enabled: !!id,
  })
}

export function usePlayers(params: { team_id?: number; search?: string; page?: number }) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'players', params],
    queryFn: async () => (await request<Player[], Paged<Player>['meta']>(path('players'), { query: { ...params } })) as Paged<Player>,
    placeholderData: (prev) => prev,
    staleTime: 60_000,
  })
}

export function useEvaluation(playerId: number, sportId: number | undefined) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'evaluation', playerId, sportId],
    queryFn: async () => (await request<Evaluation>(path(`players/${playerId}/evaluation`), { query: { sport_id: sportId } })).data,
    enabled: !!sportId,
  })
}

export function usePlayer(id: number | undefined) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'player', id],
    queryFn: async () => (await request<PlayerDetail>(path(`players/${id}`))).data,
    enabled: !!id,
    staleTime: 60_000,
  })
}

export function usePlayerReports(id: number | undefined) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'reports', id],
    queryFn: async () => (await request<PlayerReport[]>(path(`players/${id}/reports`))).data,
    enabled: !!id,
    // La url firmada vence a los 15 min: volver a pedir la lista antes.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  })
}

/** Dashboard del admin: asistencia registrada y publicada por coach en un periodo (actividades ya jugadas). */
export function useAttendanceReport(params: { from: string; to: string; type?: EventType; sport_id?: number }) {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'reports', 'attendance', params],
    queryFn: async () => (await request<AttendanceReport>(path('reports/attendance'), { query: { ...params } })).data,
    enabled: !!params.from && !!params.to,
  })
}

export function useMembers(enabled = true) {
  const { slug, path } = usePc()
  return useQuery({ queryKey: [slug, 'members'], queryFn: async () => (await request<Member[]>(path('members'))).data, enabled })
}

export function useInvitations() {
  const { slug, path } = usePc()
  return useQuery({ queryKey: [slug, 'invitations'], queryFn: async () => (await request<Invitation[]>(path('invitations'))).data })
}

export function usePlans() {
  const { slug, path } = usePc()
  return useQuery({
    queryKey: [slug, 'plans'],
    queryFn: async () => (await request<PlanGrant[], { usage: PlanUsage }>(path('plans'))) as { data: PlanGrant[]; meta: { usage: PlanUsage } },
  })
}

interface MutationSpec<V, R> {
  method: NonNullable<RequestOptions['method']>
  path: string | ((v: V) => string)
  body?: (v: V) => unknown
  /** Rutas ♻️: se manda Idempotency-Key (una por acción del usuario, la misma en reintentos). */
  idempotent?: boolean
  invalidate?: QueryKey[]
  onSuccess?: (data: R, v: V) => void
}

/** Mutación de la PC. Con `idempotent`, la clave se genera al iniciar la acción y se reusa en cada reintento. */
export function usePcMutation<V = void, R = unknown>(spec: MutationSpec<V, R>) {
  const { slug, path } = usePc()
  const qc = useQueryClient()
  const keyRef = useRef<string | null>(null)

  const m = useMutation({
    mutationFn: async (v: V) => {
      const p = path(typeof spec.path === 'function' ? spec.path(v) : spec.path)
      const opts: RequestOptions = { method: spec.method, body: spec.body ? spec.body(v) : (v as unknown) ?? undefined }
      if (spec.idempotent) {
        keyRef.current ??= newIdempotencyKey()
        return (await requestIdempotent<R>(p, { ...opts, idempotencyKey: keyRef.current })).data
      }
      return (await request<R>(p, opts)).data
    },
    onSuccess: (data, v) => {
      keyRef.current = null // la próxima acción del usuario usa una clave nueva
      spec.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: [slug, ...k] }))
      spec.onSuccess?.(data, v)
    },
    onError: (e) => {
      // Si fue un error de validación/negocio, la próxima acción es otra (cuerpo distinto): clave nueva.
      if (e instanceof ApiError && e.status > 0 && e.status < 500) keyRef.current = null
    },
  })
  return m
}
