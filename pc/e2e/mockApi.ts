import type { Page, Route } from '@playwright/test'

/** API simulada en memoria con las mismas formas que api.ppdguate.com (docs/API.md). */
type MockRole = 'coach' | 'director' | 'org_admin'

const PERMS = {
  coach: { invite_roles: ['guardian'], manage_members: false, manage_directors: false, manage_seasons: false, manage_plans: false, manage_branding: false, manage_sports: false, manage_positions: [1], create_teams: [], delete_players: false, create_players_without_team: false, create_open_trainings: true, director_scope: null },
  director: { invite_roles: ['coach', 'guardian'], manage_members: true, manage_directors: false, manage_seasons: false, manage_plans: false, manage_branding: false, manage_sports: false, manage_positions: [1], create_teams: [1], delete_players: false, create_players_without_team: false, create_open_trainings: true, director_scope: { sport_ids: [1], team_ids: [] } },
  org_admin: { invite_roles: ['org_admin', 'director', 'coach', 'guardian'], manage_members: true, manage_directors: true, manage_seasons: true, manage_plans: true, manage_branding: true, manage_sports: true, manage_positions: [1, 2], create_teams: 'all', delete_players: true, create_players_without_team: true, create_open_trainings: true, director_scope: null },
} as const
const LABEL = { coach: 'Coach', director: 'Director técnico', org_admin: 'Administrador' } as const

const SEASONS = [
  { id: 1, name: '2026-2027', starts_on: '2026-07-01', ends_on: '2027-06-30', is_current: true },
  { id: 2, name: '2025', starts_on: '2025-01-15', ends_on: '2025-10-31', is_current: false },
  { id: 3, name: '2030', starts_on: '2030-01-15', ends_on: '2030-10-31', is_current: false },
]

export function mockApi(page: Page, role: MockRole = 'coach') {
  const org = {
    name: 'Colegio Demo ppd', slug: 'colegio-demo', type: 'school', active: true,
    logo_url: null, crest_url: null, cover_url: null,
    colors: { primary: '#0B3D91', secondary: '#F2B705', on_primary: '#FFFFFF' }, powered_by: 'ppd',
  }
  const user = { id: 1, name: role === 'coach' ? 'Carlos Coach' : role === 'director' ? 'Diana Directora' : 'Ana Admin', email: 'coach@demo.gt', must_change_password: false, is_super_admin: false }
  const session = { user, memberships: [{ organization_id: 1, role, role_label: LABEL[role], branding_editable: role === 'org_admin', permissions: PERMS[role], organization: org }], is_guardian: false }
  const sport = {
    id: 1, code: 'soccer', name: 'Soccer', periods: 2, period_minutes: 40, max_on_field: 11, unlimited_substitutions: false,
    positions: [{ id: 1, code: 'POR', name: 'Portero', sort: 1 }, { id: 3, code: 'DEL', name: 'Delantero', sort: 2 }] as any[],
    stat_types: [{ id: 1, code: 'goal', name: 'Gol', scores: 1 }, { id: 2, code: 'assist', name: 'Asistencia', scores: 0 }, { id: 3, code: 'yellow_card', name: 'Amarilla', scores: 0 }, { id: 4, code: 'goal_conceded', name: 'Gol en contra', scores: 0 }],
  }
  const team = { id: 1, name: 'Sub-15 Masculino', category: 'Sub-15', gender: 'male', color: '#0B3D91', sport: { id: 1, code: 'soccer', name: 'Soccer' }, season: null }
  const basketSport = { id: 2, code: 'basketball', name: 'Basketball', periods: 4, period_minutes: 10, max_on_field: 5, unlimited_substitutions: true, positions: [], stat_types: [{ id: 9, code: 'point_2', name: 'Doble', scores: 2 }] }
  const basket = { id: 2, name: 'Básquet Juvenil', category: 'Juvenil', gender: 'mixed', color: '#F2B705', sport: { id: 2, code: 'basketball', name: 'Basketball' }, season: null }
  const volleySport = { id: 3, code: 'volleyball', name: 'Volleyball', periods: 5, period_minutes: null, max_on_field: 6, unlimited_substitutions: true, positions: [], stat_types: [{ id: 20, code: 'point', name: 'Punto', scores: 1 }] }
  // Deportes activados por la organización (GET/PUT sports). Soccer y Basketball tienen equipos.
  let enabled = [1, 2]
  const visibleSports = () => [sport, basketSport, volleySport].filter((x) => enabled.includes(x.id) && (role === 'org_admin' || x.id === 1))
  let scope: any = { sports: [{ id: 1, code: 'soccer', name: 'Soccer' }], teams: [] }
  const roster = [
    { id: 15, first_name: 'Ana', last_name: 'López', full_name: 'Ana López', birthdate: '2011-03-02', gender: 'female', photo_url: null, jersey_number: 9, position: { id: 3, code: 'DEL', name: 'Delantero' }, active: true },
    { id: 18, first_name: 'Luis', last_name: 'Pérez', full_name: 'Luis Pérez', birthdate: '2011-06-10', gender: 'male', photo_url: null, jersey_number: 1, position: { id: 1, code: 'POR', name: 'Portero' }, active: true },
  ]
  const basketRoster = [
    { id: 30, first_name: 'Marta', last_name: 'Ruiz', full_name: 'Marta Ruiz', birthdate: '2010-01-05', gender: 'female', photo_url: null, jersey_number: 7, position: null, active: true },
  ]
  const noTeamPlayers = [
    { id: 40, first_name: 'Pedro', last_name: 'Solís', full_name: 'Pedro Solís', birthdate: '2012-04-01', gender: 'male', photo_url: null },
  ]
  /** v1.41: entreno abierto (sin equipo ni deporte). */
  const AUD: Record<string, string> = { all: 'Todos los jugadores', no_team: 'Sin equipo' }
  const openFields = (b: any) => (b.audience && b.audience !== 'team'
    ? { team_id: null, team_name: null, audience: b.audience, audience_name: AUD[b.audience], sport: null }
    : { team_id: b.team_id, team_name: team.name, audience: 'team', audience_name: null, sport })
  const events: Record<number, any> = {}
  const evaluations: Record<string, any> = {}
  const reports: any[] = []
  let nextId = 100
  const calls: { method: string; path: string; query: URLSearchParams; body: any; headers: Record<string, string> }[] = []

  const ok = (route: Route, data: unknown, status = 200, meta?: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(meta ? { data, meta } : { data }) })

  page.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.replace(/^\/api\//, '')
    const method = req.method()
    const raw = req.postData()
    const multipart = (req.headers()['content-type'] ?? '').startsWith('multipart/form-data')
    const body = raw && !multipart ? JSON.parse(raw) : multipart ? parseMultipart(raw ?? '') : null
    calls.push({ method, path, query: url.searchParams, body, headers: req.headers() })
    const pc = path.replace(/^pc\/orgs\/colegio-demo\//, '')

    if (path === 'public/orgs/colegio-demo/branding') return ok(route, org)
    // Solo pruebas: fija el reloj del partido (p. ej. «empezó hace 24 minutos»)
    const tc = path.match(/^__test\/clock\/(\d+)$/)
    if (tc) { events[Number(tc[1])].clock = body; return ok(route, { ok: true }) }
    // Solo pruebas: el padre responde la convocatoria en la App (confirmación y cómo llega / se va)
    const resp = path.match(/^__test\/respond\/(\d+)\/(\d+)$/)
    if (resp) {
      const c = events[Number(resp[1])]?.callups.find((x: any) => x.player_id === Number(resp[2]))
      if (c) Object.assign(c, body)
      return ok(route, { ok: true })
    }
    // Solo pruebas: el padre toca «Enterado» en el aviso de lesión
    const ack = path.match(/^__test\/ack\/(\d+)\/(\d+)$/)
    if (ack) {
      const at = events[Number(ack[1])]?.attendance.find((a: any) => a.player_id === Number(ack[2]))
      if (at) at.injury_acked_at = '2026-11-28T15:42:00-06:00'
      return ok(route, { ok: true })
    }
    if (path === 'auth/login' && method === 'POST') {
      if (req.headers()['x-app-platform'] !== 'web') return ok(route, { error: { code: 'platform_invalid' } }, 422)
      if (body.password !== 'Secreta12345') {
        return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'invalid_credentials', message: 'Correo o contraseña incorrectos.' } }) })
      }
      return ok(route, { token: 'tok-123', token_type: 'Bearer', expires_at: null, admin_totp: null, ...session })
    }
    if (path === 'auth/me') return ok(route, session)
    if (path === 'auth/password/forgot') return ok(route, { ok: true, message: 'Si el correo está registrado, recibirá un enlace para crear una nueva contraseña.' })
    if (path === 'auth/password/reset/bueno') return ok(route, { email_masked: 'co***@demo.gt' })
    if (path.startsWith('auth/password/reset/')) {
      return route.fulfill({ status: 410, contentType: 'application/json', body: JSON.stringify({ error: { code: 'reset_invalid', message: 'El enlace no es válido o ya venció. Pida uno nuevo.' } }) })
    }
    if (path === 'auth/password/reset' && method === 'POST') {
      body.password = 'Secreta12345' // a partir de aquí el login acepta la nueva contraseña
      return ok(route, { ok: true, email: user.email })
    }
    if (path === 'auth/logout') return ok(route, { ok: true })
    if (path === 'catalog/sports') return ok(route, [sport, basketSport, volleySport])
    if (pc === 'sports' && method === 'GET') return ok(route, visibleSports())
    const pm = pc.match(/^sports\/(\d+)\/positions$/)
    if (pm && method === 'POST') {
      const s = [sport, basketSport, volleySport].find((x) => x.id === Number(pm[1]))!
      const p = { id: 100 + s.positions.length, code: body.name.slice(0, 3).toUpperCase(), name: body.name, sort: s.positions.length + 1 }
      s.positions.push(p as any)
      return ok(route, p, 201)
    }
    const ps = pc.match(/^positions\/(\d+)$/)
    if (ps) {
      const s = [sport, basketSport, volleySport].find((x) => x.positions.some((p: any) => p.id === Number(ps[1])))!
      const p: any = s.positions.find((x: any) => x.id === Number(ps[1]))
      if (method === 'PATCH') { Object.assign(p, body); return ok(route, p) }
      if (method === 'DELETE') {
        // Delantero (id 3) la tiene Ana López en la plantilla
        if (p.id === 3) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'position_in_use', message: 'La usan 1 jugador(es) en sus plantillas. Cámbieles la posición primero.', players: 1 } }) })
        s.positions.splice(s.positions.indexOf(p), 1)
        return ok(route, { ok: true })
      }
    }
    if (pc === 'sports' && method === 'PUT') {
      const removed = enabled.filter((x) => !body.sport_ids.includes(x)).filter((x) => x === 1 || x === 2)
      if (removed.length) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'sport_in_use', message: 'No se puede desactivar un deporte que tiene equipos.', sport_ids: removed } }) })
      enabled = body.sport_ids
      return ok(route, visibleSports())
    }
    if (pc === 'teams' && method === 'GET') return ok(route, role === 'coach' ? [{ ...team, can_manage: false }] : [{ ...team, can_manage: true }, { ...basket, can_manage: role === 'org_admin' }])
    if (pc === 'members' && method === 'GET') {
      if (role === 'coach') return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'forbidden', message: 'No tiene permiso.' } }) })
      const coachRow = { id: 2, user_id: 2, name: 'Carlos Coach', email: 'coach@demo.gt', role: 'coach', role_label: 'Coach', status: 'active', last_login_at: null, teams: [{ id: 1, name: team.name, role: 'head_coach' }], director_scope: null }
      const directorRow = { id: 3, user_id: 3, name: 'Diana Directora', email: 'director@demo.gt', role: 'director', role_label: 'Director técnico', status: 'active', last_login_at: null, teams: [], director_scope: scope }
      return ok(route, role === 'org_admin' ? [directorRow, coachRow] : [coachRow])
    }
    const sm = pc.match(/^members\/(\d+)\/scopes$/)
    if (sm && method === 'PUT') {
      scope = { sports: [sport, basketSport].filter((x) => body.sport_ids.includes(x.id)).map(({ id, code, name }) => ({ id, code, name })), teams: [team, basket].filter((t) => body.team_ids.includes(t.id)).map(({ id, name }) => ({ id, name })) }
      return ok(route, { id: Number(sm[1]), director_scope: scope })
    }
    if (pc === 'teams/1') return ok(route, { ...team, sport, staff: [{ user_id: 1, name: 'Carlos Coach', role: 'head_coach' }], can_manage: role !== 'coach' })
    if (pc === 'teams/1/roster') return ok(route, roster)
    // v1.41: plantilla de básquet y jugadores sin equipo (para entrenos abiertos)
    if (pc === 'teams/2/roster') return ok(route, basketRoster)
    if (pc === 'players' && url.searchParams.get('no_team') === '1') return ok(route, noTeamPlayers, 200, { current_page: 1, last_page: 1, total: noTeamPlayers.length })
    // Ciclo y avance (API v1.15): misma regla que la API, con la fecha de Guatemala
    const cycleOf = (a: string | null, b: string | null) => {
      if (!a || !b) return { cycle: null, cycle_label: null, cycle_message: null, progress: null }
      const ya = a.slice(0, 4), yb = b.slice(0, 4)
      const american = ya !== yb
      const day = (x: string) => Date.parse(`${x}T00:00:00Z`) / 864e5
      const today = Math.floor((Date.now() - 6 * 3600e3) / 864e5)
      const total = day(b) - day(a) + 1
      const elapsed = Math.max(0, Math.min(total, today - day(a) + 1))
      const status = today < day(a) ? 'upcoming' : today > day(b) ? 'finished' : 'in_progress'
      const exact = Math.round((elapsed / total) * 1000) / 10
      return {
        cycle: american ? 'american' : 'guatemalan',
        cycle_label: american ? 'Ciclo americano' : 'Ciclo guatemalteco',
        cycle_message: american ? `Empieza en ${ya} y termina en ${yb}: es ciclo americano.` : `Empieza y termina en ${ya}: es ciclo guatemalteco.`,
        progress: { status, percent: status === 'in_progress' ? Math.max(1, Math.floor(exact)) : status === 'finished' ? 100 : 0, percent_exact: exact, days_total: total, days_elapsed: elapsed, days_left: total - elapsed },
      }
    }
    if (pc === 'seasons/cycle') {
      const a = url.searchParams.get('starts_on'), b = url.searchParams.get('ends_on')
      if (a && b && b < a) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'validation_failed', message: 'La fecha de fin debe ser posterior al inicio.' } }) })
      return ok(route, cycleOf(a, b))
    }
    if (pc === 'seasons') return ok(route, SEASONS
      // v1.29: ?mine=1 → la actual primero y las que ya empezaron (en la API: solo donde tiene o tuvo equipos)
      .filter((x) => url.searchParams.get('mine') !== '1' || x.is_current || x.starts_on <= new Date().toISOString().slice(0, 10))
      .map((x) => ({ ...x, ...cycleOf(x.starts_on, x.ends_on) })))
    // Dashboard: asistencia registrada por coach (pedido al backend)
    if (pc === 'reports/attendance') {
      if (role === 'coach') return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'forbidden', message: 'Sin permiso.' } }) })
      const q = url.searchParams
      const from = q.get('from')!, to = q.get('to')!, type = q.get('type')
      const coachOf: Record<number, { user_id: number; name: string }> = { 1: { user_id: 2, name: 'Carlos Coach' }, 2: { user_id: 4, name: 'Bea Básquet' } }
      const teamName = (id: number) => [team, basket].find((t) => t.id === id)?.name ?? `Equipo ${id}`
      const list = Object.values(events).filter((e: any) => !e.is_draft && e.status !== 'cancelled' && e.starts_at && new Date(e.starts_at).getTime() <= Date.now()
        && e.starts_at.slice(0, 10) >= from && e.starts_at.slice(0, 10) <= to && (!type || e.type === type))
        .map((e: any) => {
          const called = e.callups.filter((c: any) => c.status === 'called').map((c: any) => c.player_id)
          const marked = e.attendance.filter((a: any) => called.includes(a.player_id)).length
          const status = marked === 0 ? 'missing' : marked < called.length ? 'partial' : 'done'
          return { id: e.id, type: e.type, starts_at: e.starts_at, display_title: e.display_title, team: { id: e.team_id, name: teamName(e.team_id) }, coach_ids: coachOf[e.team_id] ? [coachOf[e.team_id].user_id] : [], called: called.length, marked, status }
        })
      const count = (xs: any[], st: string) => xs.filter((x) => x.status === st).length
      const pct = (xs: any[]) => (xs.length ? Math.round((count(xs, 'done') / xs.length) * 100) : 100)
      const coaches = Object.entries(coachOf).map(([tid, c]) => {
        const xs = list.filter((x) => x.team.id === Number(tid))
        return { ...c, teams: [{ id: Number(tid), name: teamName(Number(tid)) }], events: xs.length, done: count(xs, 'done'), partial: count(xs, 'partial'), missing: count(xs, 'missing'), percent: pct(xs) }
      }).filter((c) => c.events > 0)
      return ok(route, { period: { from, to }, totals: { events: list.length, done: count(list, 'done'), partial: count(list, 'partial'), missing: count(list, 'missing'), percent: pct(list) }, coaches, events: list })
    }
    if (pc === 'invitations' && method === 'GET') return ok(route, [])
    if (pc === 'events' && method === 'GET') {
      const list = Object.values(events).map(({ sport: _s, callups, attendance, lineup, actions, player_stats, ...e }) => e)
      const q = url.searchParams
      if (q.get('pending_sheet') !== '1') {
        // Igual que la API: filtra por tipo, equipo y rango de fechas (hora de Guatemala).
        const from = q.get('from'), to = q.get('to')
        if (from && to && (Date.parse(`${to}T23:59:59Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5 > 120) {
          return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'range_too_large', message: 'El rango máximo es de 120 días.' } }) })
        }
        const day = (iso: string) => iso.slice(0, 10)
        const sportOf = (tid: number) => (tid === 2 ? 2 : 1)
        const base = (e: any) => (!q.get('type') || e.type === q.get('type')) && (!q.get('team_id') || String(e.team_id) === q.get('team_id'))
          && (!q.get('sport_id') || (e.team_id !== null && String(sportOf(e.team_id)) === q.get('sport_id')))
        // v1.29: ?season_id= → todos los eventos con fecha de esa temporada (por fechas de la temporada), más recientes primero, en páginas
        if (q.get('season_id')) {
          const se = SEASONS.find((x) => String(x.id) === q.get('season_id'))
          const inSeason = (e: any) => !!e.starts_at && !!se && day(e.starts_at) >= se.starts_on && day(e.starts_at) <= se.ends_on
          const all = list.filter((e: any) => base(e) && inSeason(e)).sort((a: any, b: any) => b.starts_at.localeCompare(a.starts_at))
          return ok(route, all, 200, { page: Number(q.get('page') ?? 1), last_page: 1, total: all.length })
        }
        return ok(route, list.filter((e: any) => base(e) && !!e.starts_at && (!from || day(e.starts_at) >= from) && (!to || day(e.starts_at) <= to)))
      }
      if (q.get('pending_sheet') === '1') {
        return ok(route, list.filter((e: any) => e.type === 'match' && e.status !== 'cancelled' && !e.result_published_at && !!e.starts_at && new Date(e.starts_at) < new Date()))
      }
      return ok(route, list)
    }
    // v1.43: cancelar la serie (de un entreno en adelante o todos los futuros), un solo aviso
    const sc = pc.match(/^events\/series\/(\d+)\/cancel$/)
    if (sc && method === 'POST') {
      const sid = Number(sc[1])
      const all = Object.values(events).filter((e: any) => e.series_id === sid && e.status === 'scheduled').sort((a: any, b: any) => a.starts_at.localeCompare(b.starts_at))
      if (!all.length) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'series_not_found', message: 'No existe la serie.' } }) })
      const from = body?.from_event_id ? events[body.from_event_id]?.starts_at : new Date().toISOString()
      const list = all.filter((e: any) => e.starts_at >= from)
      if (!list.length) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'series_empty', message: 'No quedan entrenos por cancelar.' } }) })
      list.forEach((e: any) => { e.status = 'cancelled' })
      return ok(route, { count: list.length })
    }
    if (pc === 'events/series' && method === 'POST') {
      // Propuesta al backend: crea toda la serie de una vez
      const iso = (d: Date) => d.toISOString().slice(0, 10)
      const seriesId = nextId++
      let n = 0
      for (let d = new Date(`${body.from}T12:00:00Z`); iso(d) <= body.until; d = new Date(d.getTime() + 864e5)) {
        const wd = ((d.getUTCDay() + 6) % 7) + 1
        if (!body.weekdays.includes(wd)) continue
        const id = nextId++
        events[id] = { id, series_id: seriesId, type: 'training', title: body.title, display_title: body.title ?? 'Entrenamiento',
          starts_at: `${iso(d)}T${body.time}:00-06:00`, ends_at: null, location: body.location, opponent_name: null, home_away: null, status: 'scheduled',
          score_us: null, score_them: null, result_published_at: null, notes: body.notes, is_draft: false, published_at: new Date().toISOString(),
          ...openFields(body), callups: (body.callups ?? []).map((c: any) => ({ ...c, player_name: null, guardian_response: 'pending', responded_at: null })), attendance: [], lineup: [], actions: [], player_stats: [] }
        n++
      }
      return ok(route, { series_id: seriesId, count: n }, 201)
    }
    if (pc === 'events' && method === 'POST') {
      const id = nextId++
      const e = {
        id, type: body.type, title: body.title,
        display_title: body.title ?? (body.type === 'match' ? (body.opponent_name ? `${[team, basket].find((t) => t.id === body.team_id)?.name} vs ${body.opponent_name}` : `${[team, basket].find((t) => t.id === body.team_id)?.name} · Partido`) : ({ training: 'Entrenamiento', other: 'Actividad' } as any)[body.type]),
        starts_at: !body.starts_at ? null : body.starts_at.length === 10 ? `${body.starts_at}T00:00:00-06:00` : body.starts_at.replace(' ', 'T') + ':00-06:00',
        time_pending: !!body.time_pending, ends_at: null, location: body.location, opponent_name: body.opponent_name,
        home_away: body.home_away, status: 'scheduled', score_us: null, score_them: null, result_published_at: null, notes: body.notes,
        is_draft: body.publish === false, published_at: body.publish === false ? null : new Date().toISOString(),
        ...openFields(body), callups: (body.callups ?? []).map((c: any) => ({ player_id: c.player_id, player_name: null, status: c.status === 'not_called' ? 'not_called' : 'called', guardian_response: 'pending', responded_at: null })),
        attendance: [], lineup: [], actions: [], player_stats: [],
      }
      events[id] = e
      return ok(route, e, 201)
    }
    // Reportes PDF (API v1.21)
    const rp = pc.match(/^(players|teams)\/(\d+)\/reports$/)
    if (rp) {
      const id = Number(rp[2])
      if (method === 'GET') return ok(route, reports.filter((r) => r.player_id === id).map(({ player_id: _p, ...r }) => r).reverse())
      if (!/^%PDF/.test(body?.file ?? '')) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'validation_failed', message: 'Revise los datos.', fields: { file: ['El archivo debe ser un PDF.'] } } }) })
      const players = rp[1] === 'teams' ? roster.filter((r) => r.active).map((r) => r.id) : [id]
      const teamId = rp[1] === 'teams' ? id : body.team_id ? Number(body.team_id) : null
      for (const pid of players) {
        reports.push({
          id: nextId++, player_id: pid, type: body.type, title: body.title, period: { start: body.period_start, end: body.period_end },
          team: teamId ? { id: teamId, name: team.name, sport: 'Soccer' } : null, size: body.file.length, created_at: new Date().toISOString(),
          url: `https://archivos.ppdguate.com/reportes/${nextId}.pdf?firma=abc`,
        })
      }
      return ok(route, rp[1] === 'teams' ? { count: players.length, batch_id: 'b1' } : reports[reports.length - 1], 201)
    }
    const rd = pc.match(/^reports\/(\d+)$/)
    if (rd && method === 'DELETE') {
      const i = reports.findIndex((r) => r.id === Number(rd[1]))
      if (i >= 0) reports.splice(i, 1)
      return route.fulfill({ status: 204 })
    }
    // Ficha del jugador y evaluación del coach (API v1.20)
    const pl = pc.match(/^players\/(\d+)(?:\/(evaluation))?$/)
    if (pl) {
      const pid = Number(pl[1])
      const r = roster.find((x: any) => x.id === pid)
      if (!r) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not_found', message: 'No encontrado.' } }) })
      if (!pl[2]) return ok(route, { ...r, notes: null, document_number: null, teams: [{ id: 1, name: team.name, sport: 'Soccer', jersey_number: r.jersey_number, sport_position_id: r.position?.id ?? null, active: true }], guardians: [] })
      const catalog = [{ code: 'attitude', name: 'Actitud' }, { code: 'speed', name: 'Velocidad' }, { code: 'technique', name: 'Técnica' }, { code: 'physical', name: 'Físico' }, { code: 'tactics', name: 'Táctica' }]
      const sid = Number(url.searchParams.get('sport_id') ?? body?.sport_id)
      const key = `${pid}:${sid}`
      if (method === 'PUT') {
        const a = body.attributes ?? {}
        const bad = catalog.find((c) => !Number.isInteger(a[c.code]) || a[c.code] < 0 || a[c.code] > 100)
        if (bad) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'validation_failed', message: 'Revise los valores.', fields: { [`attributes.${bad.code}`]: ['Debe ser de 0 a 100.'] } } }) })
        evaluations[key] = { attributes: catalog.map((c) => ({ ...c, value: a[c.code] })), updated_at: new Date().toISOString() }
      }
      const ev = evaluations[key]
      return ok(route, { sport_id: sid, attributes: ev?.attributes ?? null, updated_at: ev?.updated_at ?? null, catalog, can_edit: true })
    }
    // Cambios en vivo y reloj (v1.26)
    const sb = pc.match(/^events\/(\d+)\/(substitutions|kickoff)(?:\/(\d+))?$/)
    if (sb) {
      const e = events[Number(sb[1])]
      const fail = (code: string, message: string) => route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code, message } }) })
      if (sb[2] === 'kickoff') {
        e.clock ??= { periods: [] }
        const prev = e.clock.periods.find((p: any) => p.period === body.period)
        const at = new Date().toISOString()
        if (body.pause) {
          if (!prev) return fail('clock_not_started', 'Ese tiempo no ha empezado.')
          if (e.clock.periods.some((p: any) => p.period > body.period)) return fail('clock_period_closed', 'Ya empezó un tiempo posterior.')
          prev.paused_at ??= at
        } else if (!prev) e.clock.periods.push({ period: body.period, started_at: at, paused_at: null })
        else if (body.restart) { prev.started_at = at; prev.paused_at = null }
        return ok(route, { clock: e.clock })
      }
      if (e.is_draft || e.status === 'cancelled' || e.result_published_at) return fail('substitution_not_allowed', 'El partido no está en juego.')
      if (method === 'DELETE') {
        e.actions = e.actions.filter((a: any) => a.id !== Number(sb[3]))
        return route.fulfill({ status: 204 })
      }
      // En la cancha: titulares (ficha o asistencia) + cambios anteriores
      const starters = e.lineup.length ? e.lineup.filter((l: any) => l.is_starter).map((l: any) => l.player_id) : e.attendance.filter((a: any) => a.is_starter === true).map((a: any) => a.player_id)
      const since = new Map<number, number>(starters.map((id: number) => [id, 0]))
      for (const a of e.actions.filter((x: any) => x.type === 'sub_in')) { since.delete(a.related_player_id); since.set(a.player_id, a.minute ?? 0) }
      if (!since.has(body.out_player_id)) return fail('not_on_field', 'Quien sale no está en la cancha.')
      if (since.has(body.in_player_id)) return fail('already_on_field', 'Quien entra ya está en la cancha.')
      const sub = { id: nextId++, type: 'sub_in', player_id: body.in_player_id, related_player_id: body.out_player_id, minute: body.minute }
      e.actions.push(sub)
      return ok(route, { substitution: { id: sub.id, out_player_id: body.out_player_id, in_player_id: body.in_player_id, minute: body.minute }, notified: 2, minutes_out: body.minute - (since.get(body.out_player_id) ?? 0) }, 201)
    }
    const m = pc.match(/^events\/(\d+)(?:\/(callups|attendance|match-sheet|publish|live-score|live-card|lineup-notify|player-ratings))?$/)
    if (m) {
      const e = events[Number(m[1])]
      if (!e) return ok(route, null, 404)
      // v1.33: evaluación por partido 1–10; en entrenos también (pedido al backend)
      if (!m[2] && method === 'GET') return ok(route, e.type === 'match' || e.type === 'training' ? { ...e, player_ratings: e.player_ratings ?? [] } : e)
      if (m[2] === 'player-ratings' && method === 'PUT') {
        const bad = (body.ratings ?? []).some((r: any) => ['technique', 'tactics', 'physical', 'psychological', 'socio_affective'].some((k) => r[k] != null && (!Number.isInteger(r[k]) || r[k] < 1 || r[k] > 10)))
        if (bad) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'validation_failed', message: 'Cada valor va de 1 a 10.' } }) })
        // v1.42: en entrenos se evalúa a los convocados, ya iniciado
        if (e.type === 'training') {
          if (new Date(e.starts_at) > new Date()) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not_started', message: 'El entreno aún no empieza.' } }) })
          const called = new Set(e.callups.filter((c: any) => c.status === 'called').map((c: any) => c.player_id))
          const out = (body.ratings ?? []).map((r: any) => r.player_id).filter((id: number) => !called.has(id))
          if (out.length) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'player_not_called', message: 'Solo se evalúa a jugadores convocados.', player_ids: out } }) })
        }
        e.player_ratings = body.ratings
        return ok(route, { count: body.ratings.length })
      }
      if (!m[2] && method === 'DELETE') { delete events[e.id]; return ok(route, { ok: true }) }
      if (!m[2] && method === 'PATCH') {
        Object.assign(e, body)
        if (body.starts_at) e.starts_at = body.starts_at.length === 10 ? `${body.starts_at}T00:00:00-06:00` : body.starts_at.replace(' ', 'T') + ':00-06:00'
        if (body.opponent_name !== undefined && e.type === 'match') e.display_title = body.opponent_name ? `${[team, basket].find((t) => t.id === e.team_id)?.name} vs ${body.opponent_name}` : 'Partido'
        return ok(route, e)
      }
      if (m[2] === 'publish' && !e.starts_at) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'validation_failed', message: 'Falta la fecha.' } }) })
      if (m[2] === 'publish') { e.is_draft = false; e.published_at ??= new Date().toISOString(); return ok(route, e) }
      if (m[2] === 'callups') {
        // v1.24: called | not_called (reserve cuenta como called). Rectificación en partidos publicados y por jugarse.
        const prev = new Map<number, string>(e.callups.map((c: any) => [c.player_id, c.status]))
        const norm = (st?: string) => (st === 'not_called' ? 'not_called' : 'called')
        e.callups = body.players.map((p: any) => ({ player_id: p.player_id, player_name: null, status: norm(p.status), guardian_response: 'pending', responded_at: null }))
        const now = new Map<number, string>(e.callups.map((c: any) => [c.player_id, c.status]))
        const newly_called = [...now].filter(([id, st]) => st === 'called' && prev.get(id) !== 'called').map(([id]) => id)
        const newly_not_called = [...now].filter(([id, st]) => st === 'not_called' && prev.get(id) === 'called').map(([id]) => id)
        const removed = [...prev].filter(([id, st]) => st === 'called' && !now.has(id)).length
        const rect = e.type === 'match' && !e.is_draft && new Date(e.starts_at).getTime() > Date.now()
        const corrected = rect ? [...now].filter(([id, st]) => prev.has(id) && prev.get(id) !== st).length + removed : 0
        return ok(route, { count: e.callups.length, called: [...now.values()].filter((st) => st === 'called').length, newly_called, newly_not_called, corrected })
      }
      if (m[2] === 'attendance') {
        // status null = quitar el registro (pedido al backend)
        const bad = body.records.find((r: any) => r.status !== null && !['present', 'absent', 'late', 'excused', 'injured'].includes(r.status))
        if (bad) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'validation_failed', message: 'Estado no válido.' } }) })
        const prevInjured = new Set(e.attendance.filter((a: any) => a.status === 'injured').map((a: any) => a.player_id))
        const keep = e.attendance.filter((a: any) => !body.records.some((r: any) => r.player_id === a.player_id))
        const old = new Map(e.attendance.map((a: any) => [a.player_id, a]))
        e.attendance = [...keep, ...body.records.filter((r: any) => r.status !== null).map((r: any) => ({
          ...r, player_name: null, note: r.note ?? null,
          // La lesión se avisa siempre; si sigue marcada igual, se conserva el «Enterado» del padre
          injury_acked_at: r.status === 'injured' && prevInjured.has(r.player_id) ? (old.get(r.player_id) as any)?.injury_acked_at ?? null : null,
          ...lineupFields(e, old.get(r.player_id) as any, r),
        }))]
        return ok(route, { count: body.records.length })
      }
      if (m[2] === 'lineup-notify') {
        if (e.type !== 'match' || e.is_draft || e.status === 'cancelled' || e.result_published_at) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'lineup_not_allowed', message: 'No se puede avisar la alineación de este partido.' } }) })
        let notified = 0
        let unchanged = 0
        for (const a of e.attendance) {
          if (typeof a.is_starter !== 'boolean') continue
          if (a.lineup_pending) { notified++; a.lineup_pending = false; a.lineup_notified_at = '2026-11-29T09:30:00-06:00'; a.lineup_sent = a.is_starter } else unchanged++
        }
        return ok(route, { notified, unchanged, notified_at: '2026-11-29T09:30:00-06:00' })
      }
      // v1.37: aviso de tarjeta a los padres del jugador
      if (m[2] === 'live-card') {
        if (e.is_draft || e.status === 'cancelled' || e.result_published_at) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'live_not_allowed', message: 'Solo en partidos publicados y sin resultado final.' } }) })
        return ok(route, { notified: 2 })
      }
      if (m[2] === 'live-score') {
        if (e.is_draft || e.status === 'cancelled' || e.result_published_at) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'live_not_allowed', message: 'El marcador en vivo solo se puede notificar en partidos publicados y sin resultado final.' } }) })
        const changed = !e.live || e.live.score_us !== body.score_us || e.live.score_them !== body.score_them
        if (changed) e.live = { score_us: body.score_us, score_them: body.score_them, updated_at: '2026-11-28T16:05:00-06:00' }
        return ok(route, { live: e.live, notified: changed ? e.callups.length : 0, changed })
      }
      if (m[2] === 'match-sheet' && e.is_draft) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'event_draft', message: 'Publique el partido primero.' } }) })
      if (m[2] === 'match-sheet') {
        e.score_us = body.score_us
        e.score_them = body.score_them
        e.lineup = body.lineup
        e.shootout = body.shootout ?? null
        e.forfeit = body.forfeit ?? null
        e.actions = body.actions.map((a: any) => ({ type: 'stat', ...a, ...(a.type === 'sub_in' ? { id: nextId++ } : {}) }))
        if (body.publish) { e.status = 'finished'; e.result_published_at ??= new Date().toISOString(); e.live = null }
        const scored = body.actions.filter((a: any) => a.stat_code === 'goal').reduce((n: number, a: any) => n + (a.value ?? 1), 0)
        const warnings = scored !== body.score_us ? [`La suma de anotaciones de sus jugadores (${scored}) no coincide con el marcador (${body.score_us}).`] : []
        const { sport: _s, callups, attendance, lineup, actions, player_stats, ...payload } = e
        return ok(route, { ...payload, warnings })
      }
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not_found', message: `Sin simular: ${method} ${path}` } }) })
  })

  return { calls }
}

/** Campos de texto de un multipart (el archivo queda como texto: basta para revisar que empiece con %PDF). */
function parseMultipart(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  const boundary = raw.slice(0, raw.indexOf('\r\n'))
  for (const part of raw.split(boundary)) {
    const name = part.match(/name="([^"]+)"/)?.[1]
    if (!name) continue
    const start = part.indexOf('\r\n\r\n')
    out[name] = part.slice(start + 4, part.lastIndexOf('\r\n'))
  }
  return out
}

/** Titular/suplente (v1.23): solo partidos con present/late; si no se envía se conserva; pendiente si cambió desde el último aviso. */
function lineupFields(e: any, old: any, r: any) {
  const allowed = e.type === 'match' && (r.status === 'present' || r.status === 'late')
  const is_starter = !allowed ? null : r.is_starter !== undefined ? r.is_starter : old?.is_starter ?? null
  const lineup_sent = old?.lineup_sent ?? null
  return {
    is_starter, lineup_sent, lineup_notified_at: old?.lineup_notified_at ?? null,
    lineup_pending: typeof is_starter === 'boolean' && is_starter !== lineup_sent,
  }
}
