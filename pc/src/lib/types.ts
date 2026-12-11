// Formas de las respuestas de la API (ver docs/API.md y los payload() de api/app/Models).
export type Role = 'org_admin' | 'director' | 'coach'

export interface Branding {
  name: string
  slug: string
  type: 'school' | 'team'
  active: boolean
  logo_url: string | null
  crest_url: string | null
  cover_url: string | null
  colors: { primary: string | null; secondary: string | null; on_primary: string | null }
  powered_by: string
}

export interface User {
  id: number
  name: string
  email: string
  must_change_password: boolean
  is_super_admin: boolean
}

/** Permisos para la interfaz (memberships[].permissions o GET access). La API valida todo igual. */
export interface OrgPermissions {
  invite_roles: InviteRole[]
  manage_members: boolean
  manage_directors: boolean
  manage_seasons: boolean
  manage_plans: boolean
  manage_branding: boolean
  /** Solo admin: activar/desactivar deportes de la organización. */
  manage_sports: boolean
  /** Ids de deportes donde puede editar la lista de posiciones del colegio. */
  manage_positions: number[]
  /** "all" (admin: todos los activados) | ids de deportes donde puede crear equipos | [] */
  create_teams: 'all' | number[]
  delete_players: boolean
  /** Borrar partidos y entrenos: solo el admin (el coach solo cancela). Si la API aún no lo manda, se usa el rol. */
  delete_events?: boolean
  /** Solo admin: registrar jugador sin equipo. */
  create_players_without_team: boolean
  director_scope: { sport_ids: number[]; team_ids: number[] } | null
  /** v1.41: crear entrenos «Todos los jugadores» / «Sin equipo» (admin, director y coach). */
  create_open_trainings?: boolean
  /** Ver el dashboard de reportes (pedido al backend; si no viene, se usa manage_seasons = admin). */
  view_reports?: boolean
}

export interface Membership {
  organization_id: number
  role: Role
  role_label: string
  branding_editable?: boolean
  permissions?: OrgPermissions
  organization: Branding
}

export interface Session {
  user: User
  memberships: Membership[]
  is_guardian: boolean
}

export interface LoginResult extends Session {
  token: string
  token_type: 'Bearer'
  expires_at: string | null
  admin_totp: null | 'setup' | 'verify'
}

export interface Position { id: number; code: string; name: string; sort?: number }
export interface StatType { id: number; code: string; name: string; scores: number }

export interface Sport {
  id: number
  code: string
  name: string
  periods?: number
  period_minutes?: number | null
  max_on_field?: number | null
  unlimited_substitutions?: boolean
  positions?: Position[]
  stat_types?: StatType[]
}

export type SeasonCycle = 'guatemalan' | 'american'
export interface SeasonProgress {
  status: 'upcoming' | 'in_progress' | 'finished'
  percent: number
  percent_exact: number
  days_total: number
  days_elapsed: number
  days_left: number
}
/** Ciclo y avance de una temporada (API v1.15). Sin fechas: todo null. */
export interface SeasonCycleInfo {
  cycle: SeasonCycle | null
  cycle_label: string | null
  cycle_message: string | null
  progress: SeasonProgress | null
}
export interface Season extends Partial<SeasonCycleInfo> {
  id: number; name: string; starts_on: string | null; ends_on: string | null; is_current: boolean
  /** v1.31: la actual la eligió el admin a mano (se respeta hasta que empiece otra temporada). Si no, es la automática por fechas. */
  current_is_manual?: boolean
}

export type Gender = 'male' | 'female' | 'mixed'

export interface Team {
  id: number
  name: string
  category: string | null
  gender: Gender | null
  color: string | null
  sport: Sport
  season: Season | null
  /** Lo calcula la API: editar, borrar y asignar staff. */
  can_manage: boolean
}

export interface TeamDetail extends Team {
  sport: Sport & { positions: Position[]; stat_types: StatType[] }
  /** El coach solo se ve a sí mismo. */
  staff: { user_id: number; name: string | null; role: 'head_coach' | 'assistant' }[]
}

export interface Player {
  id: number
  first_name: string
  last_name: string
  full_name: string
  birthdate: string | null
  gender: 'male' | 'female' | 'other' | null
  photo_url: string | null
  document_number?: string | null
  notes?: string | null
}

export interface RosterEntry extends Player {
  jersey_number: number | null
  position: Position | null
  active: boolean
}

/** Evaluación del coach por deporte (radar 0–100, API v1.20). */
export type EvaluationCode = 'attitude' | 'speed' | 'technique' | 'physical' | 'tactics'
export interface Evaluation {
  sport_id: number
  attributes: { code: EvaluationCode; name: string; value: number }[] | null
  updated_at: string | null
  catalog: { code: EvaluationCode; name: string }[]
  can_edit: boolean
}

export interface PlayerDetail extends Player {
  teams: { id: number; name: string; sport: string; jersey_number: number | null; sport_position_id: number | null; active: boolean }[]
  guardians: { user_id: number; name: string; email: string | null; relationship: string | null }[]
}

export type EventType = 'match' | 'training' | 'other'
export type EventStatus = 'scheduled' | 'finished' | 'cancelled'
export type HomeAway = 'home' | 'away' | 'neutral'

/** v1.41: a quién va el entreno. `all` y `no_team` = entreno abierto (sin equipo: team_id y team_name null). */
export type Audience = 'team' | 'all' | 'no_team'

export interface PcEvent {
  id: number
  team_id: number | null
  team_name: string | null
  audience?: Audience
  /** Entrenos creados juntos con events/series; null si es suelto. */
  series_id?: number | null
  /** «Todos los jugadores» / «Sin equipo» (v1.41); null en eventos de un equipo. */
  audience_name?: string | null
  type: EventType
  title: string | null
  display_title: string
  starts_at: string | null
  /** Borrador con fecha pero sin hora todavía (pedido al backend: guardar esta marca). */
  time_pending?: boolean
  ends_at: string | null
  location: string | null
  opponent_name: string | null
  home_away: HomeAway | null
  status: EventStatus
  score_us: number | null
  score_them: number | null
  /** Penales (solo si el partido terminó empatado). Pendiente en la API. */
  shootout?: Shootout | null
  /** Ganado (`win`) o perdido (`loss`) por default (v1.35); null = partido normal. */
  forfeit?: 'win' | 'loss' | null
  result_published_at: string | null
  notes: string | null
  /** Borrador: no sale en la App ni avisa a nadie hasta publicarlo (published_at: null). */
  is_draft?: boolean
  published_at?: string | null
  /** Reloj del partido (v1.26): hora de inicio de cada tiempo. */
  clock?: { periods: { period: number; started_at: string; /** v1.27: pausa (o fin) de ese tiempo. */ paused_at?: string | null }[] } | null
  /** Marcador en vivo (último «Notificar»); null antes del primero o con resultado final. */
  live?: LiveScore | null
}

export interface LiveScore {
  score_us: number
  score_them: number
  updated_at: string
}

export type ReportType = 'weekly' | 'season'

export interface PlayerReport {
  id: number
  type: ReportType
  title: string
  period: { start: string; end: string }
  team: { id: number; name: string; sport: string | null } | null
  size: number
  created_at: string
  /** Firmada, vale 15 minutos. */
  url: string
}

/** Convocado o No convocado (v1.24). `reserve` ya no existe: se migró a `called`. */
export type CallupStatus = 'called' | 'not_called'
/** Cómo va o regresa (v1.25). Con `other`, el texto del padre viene en `transport_to_other` / `transport_from_other`. */
export type TransportMode = 'bus' | 'car' | 'other'
export type GuardianResponse = 'pending' | 'confirmed' | 'declined'
/** Asiste, No asiste (con aviso), Lesión, No justificado y Llegó tarde. */
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused' | 'injured'

export interface MatchAction {
  /** Desde v1.26 (cambios registrados en vivo). */
  id?: number
  type?: 'stat' | 'sub_in' | 'sub_out' | 'note'
  stat_code?: string | null
  player_id?: number | null
  related_player_id?: number | null
  period?: number | null
  minute?: number | null
  value?: number | null
  note?: string | null
}

export interface LineupEntry {
  player_id: number
  player_name?: string | null
  is_starter: boolean
  sport_position_id: number | null
  jersey_number: number | null
  minutes_played: number | null
}

export interface ShootoutKick { player_id: number; scored: boolean }
export interface Shootout { score_us: number; score_them: number; kicks: ShootoutKick[] }

export interface EventDetail extends PcEvent {
  /** null en entrenos abiertos (v1.41). */
  sport: (Sport & { positions: Position[]; stat_types: StatType[] }) | null
  callups: { player_id: number; player_name: string | null; status: CallupStatus; guardian_response: GuardianResponse; responded_at: string | null
    /** Cómo va y cómo regresa (lo responde el padre en la App, v1.25). null si respondió «No asiste». */
    transport_to?: TransportMode | null
    transport_to_other?: string | null
    transport_from?: TransportMode | null
    transport_from_other?: string | null }[]
  /** injury_acked_at: cuándo un padre tocó «Enterado» en el aviso urgente de lesión (API v1.20). */
  attendance: { player_id: number; player_name: string | null; status: AttendanceStatus; note: string | null; injury_acked_at?: string | null
    /** Titular (true) o suplente (false) en un partido; null sin marcar (v1.23). */
    is_starter?: boolean | null
    lineup_notified_at?: string | null
    /** Marcado y aún no avisado a los padres, o cambió desde el último aviso. */
    lineup_pending?: boolean }[]
  lineup: LineupEntry[]
  actions: MatchAction[]
  player_stats: { player_id: number; minutes_played: number | null; stats: Record<string, number> }[]
  /** Evaluación por partido (1–10) de cada jugador (pedida a la API, v1.33). Sin el campo, la PC no muestra la sección. */
  player_ratings?: import('./ratings').PlayerRating[]
}

export interface Member {
  id: number
  user_id: number
  name: string | null
  email: string | null
  role: Role
  role_label: string
  status: 'active' | 'invited' | 'disabled'
  last_login_at: string | null
  teams: { id: number; name: string | null; role: string }[]
  /** Solo para directores técnicos (lo ve el admin). */
  director_scope?: { sports: { id: number; code: string; name: string }[]; teams: { id: number; name: string }[] } | null
}

export type InviteRole = Role | 'guardian'

export interface Invitation {
  id: number
  email: string
  role: InviteRole
  role_label: string
  player_id: number | null
  team_ids: number[] | null
  sport_ids?: number[] | null
  expires_at: string
}

export interface PlanGrant {
  id: number
  user_id: number
  plan: 'pro' | 'premium'
  organization_id: number | null
  source: string
  pro_player_id: number | null
  starts_at: string | null
  ends_at: string | null
  revoked_at: string | null
  note: string | null
  user_name?: string | null
  user_email?: string | null
}

export interface PlanUsage {
  pro: { quota: number; used: number }
  premium: { quota: number; used: number }
}

export interface PublicInvitation {
  status: 'pending' | 'expired' | 'accepted'
  role: InviteRole
  role_label: string
  email_masked: string
  user_exists: boolean
  player_first_name: string | null
  organization: Branding
}

/** Reporte de asistencia registrada por coach (dashboard del admin; pedido al backend). */
export type AttendanceReportStatus = 'done' | 'partial' | 'missing'
export interface AttendanceReportCoach {
  user_id: number
  name: string
  teams: { id: number; name: string }[]
  events: number
  done: number
  partial: number
  missing: number
  /** % de actividades con asistencia completa (0–100). */
  percent: number
}
export interface AttendanceReportEvent {
  id: number
  type: EventType
  starts_at: string
  display_title: string
  team: { id: number; name: string }
  coach_ids: number[]
  /** Convocados y cuántos tienen marca de asistencia. */
  called: number
  marked: number
  status: AttendanceReportStatus
}
export interface AttendanceReport {
  period: { from: string; to: string }
  totals: { events: number; done: number; partial: number; missing: number; percent: number }
  coaches: AttendanceReportCoach[]
  events: AttendanceReportEvent[]
}
