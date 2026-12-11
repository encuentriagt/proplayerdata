import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Users } from 'lucide-react'
import { ApiError, newIdempotencyKey, request, requestIdempotent } from '../lib/api'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { fromInputValue, nowGt, toInputValue, ymd } from '../lib/dates'
import { EVENT_TYPE } from '../lib/labels'
import { pcPath, useOrg } from '../lib/org'
import { useEvent, usePcMutation, useRoster, useTeams } from '../lib/queries'
import { MAX_SERIES, seriesDates, trainingNoticeText } from '../lib/recurrence'
import { AUDIENCE_NAME, isOpenAudience, useOpenTrainingPlayers } from '../lib/openTraining'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { RecurrenceFields, type Recurrence } from '../components/RecurrenceFields'
import { useSport } from '../lib/sport'
import type { EventType, HomeAway, PcEvent } from '../lib/types'
import { DatePicker, TimePicker } from '../components/DateTimeFields'
import { Avatar, ErrorAlert, PageHeader, SelectField, Spinner, TextAreaField, TextField, fieldError } from '../components/ui'

interface FormState {
  team_id: string
  type: EventType
  starts_at: string
  ends_at: string
  title: string
  location: string
  opponent_name: string
  home_away: HomeAway | ''
  notes: string
}

export function EventFormPage() {
  const { id } = useParams()
  const editing = !!id
  const { slug, can } = useOrg()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const teams = useTeams()
  const sport = useSport()
  const teamOptions = editing ? teams.data ?? [] : sport.teams
  // Si se llega con ?equipo= de otro deporte (p. ej. desde el detalle de un equipo), se cambia a ese deporte.
  const paramTeam = teams.data?.find((t) => String(t.id) === params.get('equipo'))
  useEffect(() => {
    if (!editing && paramTeam && sport.selected && paramTeam.sport.id !== sport.selected.id) sport.select(paramTeam.sport.id)
  }, [editing, paramTeam, sport])
  const existing = useEvent(editing ? Number(id) : undefined)

  // Desde Partidos o Entrenos llega ?tipo=: el formulario es solo de ese tipo. Al editar, el tipo tampoco cambia.
  // El selector de tipo solo aparece en "Nueva actividad" del Calendario (allí se crean las de tipo "Otro").
  const tipoParam = params.get('tipo')
  const presetType = tipoParam && tipoParam in EVENT_TYPE ? (tipoParam as EventType) : null
  const showTypePicker = !editing && !presetType

  const [f, setF] = useState<FormState>(() => ({
    team_id: params.get('equipo') ?? '',
    type: presetType ?? 'match',
    starts_at: params.get('fecha') ? `${params.get('fecha')}T16:00` : '',
    ends_at: '',
    title: '',
    location: '',
    opponent_name: '',
    home_away: '',
    notes: '',
  }))

  useEffect(() => {
    const e = existing.data
    if (!e) return
    setF({
      team_id: isOpenAudience(e.audience) ? e.audience : e.team_id === null ? 'all' : String(e.team_id), type: e.type, starts_at: e.time_pending && e.starts_at ? `${toInputValue(e.starts_at).slice(0, 10)}T` : toInputValue(e.starts_at), ends_at: toInputValue(e.ends_at),
      title: e.title ?? '', location: e.location ?? '', opponent_name: e.opponent_name ?? '', home_away: e.home_away ?? '', notes: e.notes ?? '',
    })
  }, [existing.data])

  useEffect(() => {
    if (!editing && !f.team_id && teamOptions.length === 1) setF((s) => ({ ...s, team_id: String(teamOptions[0].id) }))
  }, [teamOptions, editing, f.team_id])

  const isMatch = f.type === 'match'
  // «Todos los jugadores» / «Sin equipo»: solo entrenos (v1.41).
  const audience = f.type === 'training' && isOpenAudience(f.team_id) ? f.team_id : null
  const showOpen = f.type === 'training' && (editing ? !!audience : can.create_open_trainings !== false)
  const [startDate = '', startTime = ''] = f.starts_at.split('T')
  const startOk = !!startDate && !!startTime
  // Borrador: equipo y fecha. Hora, rival y convocados se agregan después.
  // Publicar: además hora, rival y al menos un convocado (regla del dueño).
  const missingDraft = [!f.team_id && 'equipo', !startDate && 'fecha'].filter(Boolean) as string[]
  // Partido: sin fin, condición ni título (el título es siempre "Equipo vs Rival"). No se envían esos campos,
  // así al editar no se borra lo que tuviera un partido anterior.
  const body = () => ({
    // Entreno abierto (v1.41): sin team_id, con audience «all» o «no_team».
    ...(editing ? {} : audience ? { audience } : { team_id: Number(f.team_id) }),
    type: f.type,
    // "yyyy-MM-ddTHH:mm" → "yyyy-MM-dd HH:mm" (hora de Guatemala). Borrador sin hora: solo la fecha + time_pending.
    starts_at: startTime ? fromInputValue(f.starts_at) : startDate || null,
    ...(startDate && !startTime ? { time_pending: true } : startTime ? { time_pending: false } : {}),
    location: f.location.trim() || null,
    notes: f.notes.trim() || null,
    ...(isMatch
      ? { opponent_name: f.opponent_name.trim() || null }
      : { title: f.title.trim() || null, opponent_name: null, home_away: null }),
  })

  // Convocatoria en el formulario: al crear un partido y al editar un borrador.
  const isDraft = !!existing.data?.is_draft
  const isTraining = f.type === 'training'
  // Convocar en el formulario: al crear partido o entreno, y al editar un borrador de partido.
  const withCallups = (!editing && (isMatch || isTraining)) || (isMatch && isDraft)
  const roster = useRoster(withCallups && f.team_id && !audience ? Number(f.team_id) : undefined)
  const pool = useOpenTrainingPlayers(withCallups ? audience : null, teams.data ?? [])
  const activePlayers = audience ? pool.players : (roster.data ?? []).filter((p) => p.active)
  const playersLoading = audience ? pool.isLoading : roster.isLoading
  const [showCallups, setShowCallups] = useState(false)
  const [called, setCalled] = useState<number[]>([])
  const loadedCallups = useRef(false)
  useEffect(() => {
    // Al editar un borrador se parte de su convocatoria; al cambiar de equipo (creando) se limpia.
    if (editing && existing.data && !loadedCallups.current) {
      loadedCallups.current = true
      setCalled(existing.data.callups.filter((c) => c.status === 'called').map((c) => c.player_id))
    } else if (!editing) setCalled([])
  }, [f.team_id, editing, existing.data])
  const missingPublish = [!f.team_id && 'equipo', !startDate && 'fecha', !startTime && 'hora', !f.opponent_name.trim() && 'rival', called.length === 0 && 'al menos un convocado'].filter(Boolean) as string[]
  const missingTraining = [!f.team_id && 'equipo', !startDate && 'fecha', !startTime && 'hora', called.length === 0 && 'al menos un convocado'].filter(Boolean) as string[]
  const seriesPastNotice = 'La serie debe empezar hoy o después.'
  // Partidos: toda la plantilla activa; sin marcar = No convocado (también se le avisa al publicar). Entrenos: solo convocados.
  const callupsBody = () => isMatch
    ? activePlayers.map((p) => ({ player_id: p.id, status: called.includes(p.id) ? 'called' as const : 'not_called' as const }))
    : called.map((player_id) => ({ player_id, status: 'called' as const }))
  const notCalled = isMatch ? activePlayers.filter((p) => !called.includes(p.id)).length : 0

  const qc = useQueryClient()
  const goToEvent = (ev: { id: number }, publish: boolean) =>
    navigate(`/${slug}/eventos/${ev.id}`, { replace: true, state: { saved: publish ? 'published' : 'draft', called: called.length } })

  // Crear: una sola llamada con los convocados. Borrador (publish:false) no sale en la App ni avisa;
  // publicar avisa a los padres de los convocados. Cada botón tiene su propia Idempotency-Key.
  const createBody = (publish: boolean) => ({ ...body(), publish, ...((isMatch || isTraining) && called.length ? { callups: callupsBody() } : {}) })
  const createDraft = usePcMutation<void, PcEvent>({
    method: 'POST', path: 'events', idempotent: true, body: () => createBody(false), invalidate: [['events']],
    onSuccess: (ev) => goToEvent(ev, false),
  })
  const createPublished = usePcMutation<void, PcEvent>({
    method: 'POST', path: 'events', idempotent: true, body: () => createBody(true), invalidate: [['events']],
    onSuccess: (ev) => goToEvent(ev, true),
  })

  // Editar un borrador: guardar datos, convocatoria y, si se pide, publicar. PUT callups y publish son
  // idempotentes (misma clave en reintentos); PATCH repetido con los mismos datos no cambia nada.
  const draftKeys = useRef<{ callups?: string; publish?: string }>({})
  const [savingDraft, setSavingDraft] = useState<null | 'draft' | 'publish'>(null)
  const [draftError, setDraftError] = useState<unknown>(null)
  const saveDraft = async (publish: boolean) => {
    setSavingDraft(publish ? 'publish' : 'draft')
    setDraftError(null)
    try {
      await request<PcEvent>(pcPath(slug, `events/${id}`), { method: 'PATCH', body: body() })
      draftKeys.current.callups ??= newIdempotencyKey()
      await requestIdempotent(pcPath(slug, `events/${id}/callups`), { method: 'PUT', body: { players: callupsBody() }, idempotencyKey: draftKeys.current.callups })
      if (publish) {
        draftKeys.current.publish ??= newIdempotencyKey()
        await requestIdempotent(pcPath(slug, `events/${id}/publish`), { method: 'POST', idempotencyKey: draftKeys.current.publish })
      }
      draftKeys.current = {}
      void qc.invalidateQueries({ queryKey: [slug, 'events'] })
      void qc.invalidateQueries({ queryKey: [slug, 'event', Number(id)] })
      goToEvent({ id: Number(id) }, publish)
    } catch (e) {
      if (e instanceof ApiError && e.status > 0 && e.status < 500) draftKeys.current = {}
      setDraftError(e)
    } finally {
      setSavingDraft(null)
    }
  }

  const create = usePcMutation<void, PcEvent>({
    method: 'POST', path: 'events', body: () => (isTraining ? { ...createBody(true), notify: true } : { ...body(), publish: true }), // la API pide enviar siempre publish idempotent: true, invalidate: [['events']],
    onSuccess: (ev) => navigate(`/${slug}/eventos/${ev.id}`, { replace: true }),
  })
  const update = usePcMutation<void, PcEvent>({
    method: 'PATCH', path: `events/${id}`, body, invalidate: [['events'], ['event', Number(id)]],
    onSuccess: (ev) => navigate(`/${slug}/eventos/${ev.id}`, { replace: true }),
  })
  // Entreno recurrente (solo al crear): POST events/series crea toda la serie en un paso (pedido al backend).
  const [rec, setRec] = useState<Recurrence>({ repeat: false, weekdays: [], until: '' })
  const isSeries = !editing && f.type === 'training' && rec.repeat
  const seriesUntil = rec.until || null
  const seriesCount = isSeries ? seriesDates(startDate, seriesUntil, rec.weekdays).length : 0
  // La API solo crea series que empiezan hoy o después (hora de Guatemala).
  const seriesInPast = isSeries && !!startDate && startDate < ymd(nowGt())
  const seriesOk = seriesCount > 0 && seriesCount <= MAX_SERIES && !seriesInPast
  // Confirmación antes de crear entrenos: muestra el aviso que recibirán los padres (sin nombres de jugadores).
  const [confirmTraining, setConfirmTraining] = useState(false)
  const teamName = audience ? AUDIENCE_NAME[audience] : teamOptions.find((t) => String(t.id) === f.team_id)?.name ?? 'el equipo'
  const noticeDates = isSeries ? seriesDates(startDate, seriesUntil, rec.weekdays) : startDate ? [startDate] : []
  const notice = startTime && noticeDates.length ? trainingNoticeText({ team: teamName, dates: noticeDates, weekdays: rec.weekdays, time: startTime, open: !!audience }) : ''

  const createSeries = usePcMutation<void, { count: number }>({
    method: 'POST', path: 'events/series', idempotent: true, invalidate: [['events']],
    body: () => ({
      ...(audience ? { audience } : { team_id: Number(f.team_id) }), type: 'training', from: startDate, until: seriesUntil, weekdays: rec.weekdays, time: startTime,
      location: f.location.trim() || null, notes: f.notes.trim() || null, title: f.title.trim() || null,
      callups: callupsBody(), // los mismos convocados en todos los entrenos de la serie
      notify: true, // aviso general a los padres (sin nombres); la API lo usará cuando lo tenga
    }),
    onSuccess: (r) => navigate(`/${slug}/entrenos`, { replace: true, state: { created: r.count ?? seriesCount } }),
  })

  const m = editing ? update : create
  const busy = m.isPending || createSeries.isPending || createDraft.isPending || createPublished.isPending || savingDraft !== null
  const formError = (editing ? (isDraft ? draftError : update.error) : createSeries.error ?? createPublished.error ?? createDraft.error ?? create.error)

  if (teams.isLoading || (editing && existing.isLoading)) return <Spinner />
  if (editing && existing.isError) return <ErrorAlert error={existing.error} />

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }))
  const err = (k: string) => fieldError(formError, k)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!editing && isMatch) { if (called.length) createPublished.mutate() }
    else if (editing && isDraft && isMatch) void saveDraft(false)
    else if (isTraining && !editing) { if (called.length && startOk && (!isSeries || seriesOk)) setConfirmTraining(true) }
    else m.mutate()
  }

  // Fecha y hora por separado (calendario propio + selector de hora). El fin es solo hora, el mismo día.
  const setStartDate = (d: string) => set('starts_at', `${d}T${startTime}`)
  const setStartTime = (t: string) => set('starts_at', `${startDate}T${t}`)

  return (
    <>
      <PageHeader title={editing ? (f.type === 'match' ? (isDraft ? 'Editar borrador' : 'Editar partido') : f.type === 'training' ? 'Editar entreno' : 'Editar actividad') : f.type === 'match' ? 'Nuevo partido' : f.type === 'training' ? 'Nuevo entreno' : 'Nueva actividad'} subtitle={f.type === 'training' ? undefined : 'Las horas son de Guatemala.'} />
      <form onSubmit={submit} className="max-w-2xl space-y-5 sm:card sm:p-7" noValidate>
        <ErrorAlert error={formError} />

        <SelectField label="Equipo" value={f.team_id} onChange={(e) => set('team_id', e.target.value)} disabled={editing} required error={err('team_id')}>
          <option value="">Elija un equipo</option>
          {showOpen && <optgroup label="Entreno abierto">
            <option value="all">Todos los jugadores</option>
            <option value="no_team">Sin equipo (jugadores independientes)</option>
          </optgroup>}
          {showOpen
            ? <optgroup label="Equipos">{teamOptions.map((t) => <option key={t.id} value={t.id}>{t.name}{t.category ? ` · ${t.category}` : ''}</option>)}</optgroup>
            : teamOptions.map((t) => <option key={t.id} value={t.id}>{t.name}{t.category ? ` · ${t.category}` : ''}</option>)}
        </SelectField>

        {showTypePicker && <fieldset>
          <legend className="label">Tipo</legend>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(EVENT_TYPE) as EventType[]).map((t) => (
              <label key={t} className={`btn cursor-pointer ring-1 ${f.type === t ? 'bg-org text-on-org ring-org' : 'bg-white ring-black/15'}`}>
                <input type="radio" name="type" value={t} checked={f.type === t} onChange={() => set('type', t)} className="sr-only" />
                {EVENT_TYPE[t]}
              </label>
            ))}
          </div>
        </fieldset>}

        {/* Fecha y hora lado a lado (diseño); atajos Hoy / Mañana debajo de la fecha */}
        <div className="grid grid-cols-[1.25fr_1fr] gap-3">
          <DatePicker label={isSeries ? 'Fecha de inicio' : 'Fecha'} value={startDate} onChange={setStartDate} error={err('starts_at')} compact quick />
          <TimePicker label="Hora" value={startTime} onChange={setStartTime} />
        </div>

        {!editing && f.type === 'training' && (
          <RecurrenceFields value={rec} onChange={setRec} startDate={startDate} />
        )}

        {isMatch && (
          <TextField label="Rival" value={f.opponent_name} onChange={(e) => set('opponent_name', e.target.value)} maxLength={120} error={err('opponent_name')}
            hint={f.opponent_name.trim() && f.team_id ? `Se verá como: ${teamOptions.find((t) => String(t.id) === f.team_id)?.name ?? 'Equipo'} vs ${f.opponent_name.trim()}` : undefined} />
        )}

        {!isMatch && <TextField label="Título (opcional)" value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={150} error={err('title')} />}
        <TextField label="Lugar" value={f.location} onChange={(e) => set('location', e.target.value)} maxLength={200} error={err('location')} />
        <TextAreaField label="Notas (opcional)" value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} error={err('notes')} />

        {withCallups && f.team_id && (
          <section aria-labelledby="convocar-h" className="rounded-2xl border border-black/10 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="convocar-h" className="font-bold">Convocatoria <span className="font-normal text-black/60">· {called.length} de {activePlayers.length}{isMatch && activePlayers.length > 0 && ` · ${notCalled} no convocado${notCalled === 1 ? '' : 's'}`}</span></h2>
              <button type="button" className="btn-secondary min-h-10" aria-expanded={showCallups} onClick={() => setShowCallups((v) => !v)}>
                <Users className="size-4" aria-hidden /> {showCallups ? 'Ocultar jugadores' : 'Convocar jugadores'}
              </button>
            </div>
            {showCallups && (
              playersLoading ? <Spinner /> : !activePlayers.length ? (
                <p className="mt-2 text-sm text-black/60">{audience === 'no_team' ? 'No hay jugadores sin equipo.' : audience ? 'No hay jugadores activos.' : 'El equipo no tiene jugadores activos.'}</p>
              ) : (
                <>
                  {/* Al crear o editar el evento sí se puede convocar a todos de una vez (pedido del dueño);
                      en la pestaña Convocatoria se convoca jugador por jugador. */}
                  <div className="mt-2">
                    <button type="button" className="btn-ghost min-h-9 text-sm" disabled={called.length === activePlayers.length}
                      onClick={() => setCalled(activePlayers.map((p) => p.id))}>Convocar a todos</button>
                  </div>
                  <div className="mt-1 max-h-96 overflow-y-auto">
                    {/* Entreno abierto: agrupados por equipo y al final «Sin equipo» */}
                    {(audience ? pool.groups : [{ key: 'team', name: '', players: activePlayers }]).map((g) => (
                      <section key={g.key} aria-label={g.name || undefined}>
                        {g.name && <h3 className="sticky top-0 z-[1] bg-white/95 py-1.5 text-xs font-bold uppercase tracking-wide text-black/60">{g.name} <span className="font-normal">({g.players.length})</span></h3>}
                        <ul className="divide-y divide-black/5">
                          {g.players.map((p) => (
                            <li key={p.id}>
                              <label className="flex min-h-12 cursor-pointer items-center gap-3 py-1">
                                <input type="checkbox" className="size-5 accent-[var(--org-accent)]" checked={called.includes(p.id)}
                                  onChange={(e) => setCalled((c) => (e.target.checked ? [...c, p.id] : c.filter((x) => x !== p.id)))} />
                                <Avatar name={p.full_name} url={p.photo_url} size={32} />
                                <span className="min-w-0 flex-1 truncate">
                                  {p.jersey_number !== null && <span className="text-black/50">#{p.jersey_number} </span>}{p.full_name}
                                </span>
                                <span className="text-xs text-black/50">{p.position?.name}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </>
              )
            )}
            <p className="mt-2 text-xs text-black/60">
              {isTraining
                ? `Los padres de los convocados reciben un solo aviso${isSeries ? ' por toda la serie' : ''}; no tienen que confirmar asistencia.${isSeries ? ' Los convocados aplican a todos los entrenos de la serie.' : ''}`
                : 'Sin marcar = No convocado. Al publicar se avisa en la App a los padres de los convocados y también a los de los no convocados. En borrador no se avisa a nadie.'}
            </p>
          </section>
        )}

        {editing && existing.data?.status === 'scheduled' && (
          <p className="text-sm text-black/60">Si cambia la fecha o el lugar, se avisará a los padres de los convocados.</p>
        )}

        {!editing && isTraining && (missingTraining.length > 0) && (
          <p className="text-right text-sm text-amber-900" aria-live="polite">Para crear el entreno falta: {listar(missingTraining)}.</p>
        )}
        {seriesInPast && <p className="text-right text-sm text-warn-ink" aria-live="polite">{seriesPastNotice}</p>}
        {isMatch && (!editing || isDraft) && (missingDraft.length > 0 || missingPublish.length > 0) && (
          <div className="flex gap-2 text-sm text-warn-ink" aria-live="polite">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              {missingDraft.length > 0 && <p>Para guardar el borrador falta: {listar(missingDraft)}.</p>}
              {missingPublish.length > 0 && <p>Para publicar falta: {listar(missingPublish)}.{missingDraft.length === 0 ? ' El borrador se puede guardar ya.' : ''}</p>}
            </div>
          </div>
        )}
        {isMatch && (!editing || isDraft) ? (
          // Diseño: publicar a lo ancho; debajo, Cancelar y Guardar borrador
          <div className="space-y-2.5 pt-1 sm:flex sm:flex-row-reverse sm:items-center sm:gap-2 sm:space-y-0">
            {/* Regla: para publicar un partido hace falta al menos un convocado. */}
            <button type="button" className="btn-primary min-h-12 w-full sm:w-auto" disabled={busy || missingPublish.length > 0}
              title={missingPublish.length ? `Para publicar falta: ${listar(missingPublish)}` : undefined}
              onClick={() => (editing ? void saveDraft(true) : createPublished.mutate())}>
              {createPublished.isPending || savingDraft === 'publish' ? 'Publicando…' : editing ? 'Guardar y publicar' : 'Crear partido y publicar'}
            </button>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <button type="button" className="btn-ghost text-ink" onClick={() => navigate(-1)}>Cancelar</button>
              <button type="button" className="btn-secondary" disabled={busy || missingDraft.length > 0}
                onClick={() => (editing ? void saveDraft(false) : createDraft.mutate())}>
                {createDraft.isPending || savingDraft === 'draft' ? 'Guardando…' : 'Guardar borrador'}
              </button>
            </div>
          </div>
        ) : (
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost text-ink" onClick={() => navigate(-1)}>Cancelar</button>
          {(
            <button className="btn-primary" disabled={busy || !f.team_id || !startOk || (isSeries && !seriesOk) || (isTraining && called.length === 0)}>
              {busy ? 'Guardando…' : editing ? 'Guarde los cambios' : isSeries ? `Crear ${seriesCount || ''} entrenos`.replace('  ', ' ') : f.type === 'training' ? 'Crear entreno' : 'Crear actividad'}
            </button>
          )}
        </div>
        )}
      <ConfirmDialog open={confirmTraining} title={isSeries ? `¿Crear ${seriesCount} entrenos y avisar?` : '¿Crear el entreno y avisar?'}
        confirmLabel={isSeries ? `Crear ${seriesCount} y avisar` : 'Crear y avisar'} busy={createSeries.isPending || create.isPending}
        onConfirm={() => { if (isSeries) createSeries.mutate(); else create.mutate() }} onCancel={() => setConfirmTraining(false)}>
        Se enviará un solo aviso{isSeries ? ' por toda la serie' : ''} a la App de los padres o encargados de los {called.length} convocado{called.length === 1 ? '' : 's'} (es solo informativo: no piden respuesta):
        <blockquote className="mt-2 rounded-xl bg-black/5 p-3 text-ink">«{notice}»</blockquote>
        <ErrorAlert error={createSeries.error ?? create.error} />
      </ConfirmDialog>
      </form>
    </>
  )
}

/** ['fecha', 'hora', 'rival'] → "fecha, hora y rival" */
function listar(xs: string[]): string {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`
}
