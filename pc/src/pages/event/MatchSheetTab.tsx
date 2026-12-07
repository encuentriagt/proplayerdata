import { RATING_ATTRS, ratingsFromEvent, ratingsPayload, sameRatings, type RatingCode, type RatingsState } from '../../lib/ratings'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, BellRing, Check, ChevronDown, Clock, Flag, Minus, Pause, Pencil, Play, Plus, RotateCcw, Target, Trash2 } from 'lucide-react'
import { useOrg } from '../../lib/org'
import { usePcMutation, useRoster } from '../../lib/queries'
import { ApiError } from '../../lib/api'
import {
  CONCEDED, applyAttendanceStarters, clearDraft, emptyRow, expulsions, goalkeeperFor, isGoalkeeper, isTied, kickCount, kickMinus, kickPlus, loadDraft, matchLength, clockMinute, clockSeconds, mmss, onFieldAt, playTimes, saveSub, savedSubs, subError, shootoutUs, statLabel, rivalScore, saveDraft, setPlayMinute, sheetFromEvent, statCount, subWarnings, tapMinus, tapPlus, toPayload, visibleStatTypes, wentOutBefore, withMinutes,
  type LineupRow, type SheetState,
} from '../../lib/matchSheet'
import { fmt } from '../../lib/dates'
import { CHIP } from '../../lib/labels'
import type { EventDetail, LiveScore, PcEvent, RosterEntry } from '../../lib/types'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Alert, Empty, ErrorAlert, Spinner } from '../../components/ui'

/** Marcador y estadísticas bloqueados hasta «Iniciar partido» (pedido del dueño). */
const ScoringLocked = createContext(false)

export function MatchSheetTab({ event }: { event: EventDetail }) {
  const roster = useRoster(event.team_id)
  if (roster.isLoading) return <Spinner />
  if (roster.isError) return <ErrorAlert error={roster.error} />
  if (event.forfeit) return <ForfeitSheet event={event} />
  return <Sheet event={event} roster={roster.data ?? []} sport={event.sport} />
}

/**
 * Partido ganado o perdido por default: la ficha es nula. Sin alineación, estadísticas, minutos ni evaluación;
 * para las estadísticas del equipo cuenta como 3–0 (o 0–3). A los padres se les avisó «por default».
 */
function ForfeitSheet({ event }: { event: EventDetail }) {
  const win = event.forfeit === 'win'
  return (
    <section aria-labelledby="forfeit-h" className="card flex flex-col items-center gap-3 p-6 text-center">
      <span className={`chip ${win ? CHIP.ok : CHIP.err}`}>{win ? 'Ganado por default' : 'Perdido por default'}</span>
      <h2 id="forfeit-h" className="title text-2xl">Ficha nula</h2>
      <p className="num text-6xl" role="img" aria-label={`Marcador ${event.score_us ?? (win ? 3 : 0)} a ${event.score_them ?? (win ? 0 : 3)}`}>
        {event.score_us ?? (win ? 3 : 0)}–{event.score_them ?? (win ? 0 : 3)}
      </p>
      <p className="max-w-lg text-sm text-muted">
        El partido se {win ? 'ganó' : 'perdió'} por default. En las estadísticas cuenta como {win ? '3–0' : '0–3'}.
        No hay alineación, estadísticas de jugadores, minutos ni evaluación. A los padres se les avisó que se {win ? 'ganó' : 'perdió'} por default.
      </p>
    </section>
  )
}

function Sheet({ event, roster, sport }: { event: EventDetail; roster: RosterEntry[]; sport: EventDetail['sport'] }) {
  const { slug } = useOrg()
  // Sin ficha guardada, los minutos de titulares y cambios se calculan desde el inicio.
  const serverState = useMemo(() => { const st = sheetFromEvent(event, roster); return event.lineup.length ? st : withMinutes(st) }, [event, roster])
  const [draft] = useState(() => loadDraft(slug, event.id))
  const [state, setState] = useState<SheetState>(serverState)
  const [draftOffer, setDraftOffer] = useState(!!draft)
  const [result, setResult] = useState<{ published: boolean; correction: boolean; warnings: string[] } | null>(null)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const clock = useMatchClock(event)
  // En vivo (v1.26): partido publicado, no cancelado y sin resultado final. Los cambios y el reloj se guardan en la API.
  const live = !event.is_draft && event.status !== 'cancelled' && !event.result_published_at
  // Con el reloj en marcha, el minuto de los cambios y la duración salen del reloj (no se escriben).
  const clockOn = live && clock.starts.length > 0 && !!sport.period_minutes
  const playAt = () => {
    const c = clockMinute(clock.starts, sport.period_minutes, clock.pausedAt ?? Date.now())
    return c ? { minute: c.minute, period: c.period } : { minute: null, period: null }
  }
  const liveMinute = () => clockMinute(clock.starts, sport.period_minutes, clock.pausedAt ?? Date.now())?.minute ?? null
  const withMinuteAt = (s: SheetState, i: number, minute: number | null): SheetState => ({ ...s, subs: s.subs.map((y, j) => (j === i ? { ...y, minute } : y)) })
  /**
   * Duración del partido = lo que marca el cronómetro, redondeado al minuto más cercano (pedido del dueño:
   * 45:20 → 45', 45:50 → 46'). Ya no se usa la reglamentaria (90') si el reloj marcó menos.
   */
  const clockDuration = () => clock.starts.length > 0 && sport.period_minutes
    ? Math.round((clockSeconds(clock.starts, sport.period_minutes, clock.pausedAt ?? Date.now()) ?? 0) / 60)
    : null
  const openFinish = () => {
    const d = clockOn ? clockDuration() : null
    if (d !== null) update((s) => withMinutes({ ...s, duration: d }))
    save.reset()
    setConfirmPublish(true)
  }
  // «Fin del partido» detiene el reloj (pausa del último tiempo) y abre la publicación.
  const finish = () => {
    if (clockOn && !clock.pausedAt) clock.pause()
    setEnded(true)
    openFinish()
  }
  const [subNotice, setSubNotice] = useState<string | null>(null)
  const [subFail, setSubFail] = useState<{ i: number; msg: string } | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)
  const touched = useRef(false)

  // Guardar en el navegador mientras se edita (por si se pierde la señal).
  useEffect(() => {
    if (touched.current) saveDraft(slug, event.id, state)
  }, [state, slug, event.id])

  // Al guardar la ficha, la API reemplaza las acciones y los cambios reciben id nuevos: se vuelven a tomar.
  useEffect(() => {
    const live = event.actions.filter((x) => x.type === 'sub_in' && x.id)
    if (!live.length) return
    setState((s) => {
      let changed = false
      const subs = s.subs.map((x) => {
        if (x.saved === false) return x
        const m = live.find((y) => y.player_id === x.in_id && y.related_player_id === x.out_id && (y.minute ?? null) === x.minute)
        if (m?.id && m.id !== x.id) { changed = true; return { ...x, id: m.id } }
        return x
      })
      return changed ? { ...s, subs } : s
    })
  }, [event.actions])

  const update = (fn: (s: SheetState) => SheetState) => {
    touched.current = true
    setResult(null)
    setDraftOffer(false)
    setState(fn)
  }

  const published = !!event.result_published_at
  // «Guardar borrador» y «Publicar resultado» solo con el partido terminado: con reloj, detenido en el último tiempo
  // («Fin del partido»); sin reloj, después de la hora de inicio + la duración reglamentaria.
  const clockUsed = clock.starts.length > 0
  const clockStopped = clockUsed && clock.pausedAt !== null && clock.starts.length >= (sport.periods ?? 1)
  const scheduledEnd = event.starts_at ? Date.parse(event.starts_at) + (matchLength(sport) ?? 0) * 60_000 : 0
  const [ended, setEnded] = useState(false)
  // «Notificar» solo con el partido iniciado: reloj en marcha (o, en deportes sin reloj, ya pasó la hora de inicio).
  // Partido concluido para «Minutos jugados»: resultado publicado, «Fin del partido» o reloj detenido en el último tiempo.
  const concluded = published || ended || clockStopped
  // Salieron de la cancha: por cambio o expulsados (roja o 2.ª amarilla). Salen en «Minutos jugados» durante el partido.
  const expelled = expulsions(state)
  const wentOut = new Set([...savedSubs(state).map((x) => x.out_id).filter((id): id is number => id !== null), ...expelled.keys()])
  const matchStarted = clockUsed || (!sport.period_minutes && !!event.starts_at && Date.now() >= Date.parse(event.starts_at))
  // Marcador y estadísticas: solo con el partido iniciado (o ya terminado/publicado, para corregir).
  const scoringLocked = !(published || ended || matchStarted)
  // Sin partido iniciado no hay ficha: con reloj, solo al finalizarlo (no basta que pase la hora programada).
  // Deportes sin reloj (p. ej. voleibol): después de la hora de inicio + la duración reglamentaria.
  const matchOver = published || ended || (sport.period_minutes ? clockStopped : Date.now() >= scheduledEnd)
  // Con el reloj ya detenido (al volver a entrar o al corregir), la duración es la del reloj.
  const stoppedDuration = clockStopped ? clockDuration() : null
  useEffect(() => {
    if (stoppedDuration !== null) setState((s) => (s.duration === stoppedDuration ? s : { ...s, duration: stoppedDuration }))
  }, [stoppedDuration])
  const save = usePcMutation<boolean, PcEvent & { warnings: string[] }>({
    method: 'PUT', path: `events/${event.id}/match-sheet`, idempotent: true,
    // Si el partido se ganó o perdió por default, se conserva al corregir (sin `forfeit` la API lo borra).
    body: (publish) => ({ ...toPayload(state, publish), forfeit: event.forfeit ?? null }),
    invalidate: [['event', event.id], ['events']],
    onSuccess: (r, publish) => {
      if (ratingsDirty) saveRatings.mutate()
      clearDraft(slug, event.id)
      touched.current = false
      setConfirmPublish(false)
      setResult({ published: publish, correction: published, warnings: r.warnings ?? [] })
    },
  })

  // Evaluación por partido (1–10): la API la publica en la App con el resultado. Solo si la API ya manda `player_ratings`.
  const ratingsOn = Array.isArray(event.player_ratings)
  const initialRatings = useMemo(() => ratingsFromEvent(event.player_ratings), [event.player_ratings])
  const [ratings, setRatings] = useState<RatingsState>(initialRatings)
  useEffect(() => setRatings(initialRatings), [initialRatings])
  const ratingsDirty = ratingsOn && !sameRatings(ratings, initialRatings)
  // Ya publicada: el botón se habilita solo si el coach cambió algo (ficha o evaluación) → «Enviar corrección».
  // Tras guardar una ficha publicada (sin cambios locales), se toma lo que devolvió la API para comparar con eso.
  useEffect(() => {
    if (event.result_published_at && !touched.current) setState((s) => ({ ...serverState, duration: s.duration }))
  }, [serverState, event.result_published_at])
  const sheetDirty = useMemo(() => sheetKey(state) !== sheetKey(serverState), [state, serverState])
  const dirty = sheetDirty || ratingsDirty
  const rate = (id: number, code: RatingCode, v: number | null) => { setResult(null); setRatings((m) => ({ ...m, [id]: { ...m[id], [code]: v } })) }
  const saveRatings = usePcMutation<void, unknown>({
    method: 'PUT', path: `events/${event.id}/player-ratings`, idempotent: true,
    body: () => ratingsPayload(ratings, new Set(Object.entries(state.lineup).filter(([, r]) => r.played).map(([id]) => Number(id)))),
    invalidate: [['event', event.id]],
  })

  const rosterById = new Map(roster.map((r) => [r.id, r]))
  const first = (id: number | null) => (id !== null ? rosterById.get(id)?.first_name : undefined) ?? 'el jugador'

  type SubVars = { i: number; out_id: number; in_id: number; minute: number }
  const postSub = usePcMutation<SubVars, { substitution: { id: number }; notified: number; minutes_out: number | null }>({
    method: 'POST', path: `events/${event.id}/substitutions`, idempotent: true,
    body: (v) => ({ out_player_id: v.out_id, in_player_id: v.in_id, minute: v.minute }),
    onSuccess: (r, v) => {
      update((s) => saveSub(withMinuteAt(s, v.i, v.minute), v.i, r.substitution.id))
      setSubNotice(`Cambio guardado. Se avisó a los padres de ${first(v.in_id)} (entró al ${v.minute}') y de ${first(v.out_id)} (salió${r.minutes_out !== null && r.minutes_out !== undefined ? ` · jugó ${r.minutes_out} minutos` : ''}).`)
    },
  })
  const delSub = usePcMutation<{ i: number; id: number; reopen: boolean }>({
    method: 'DELETE', path: (v) => `events/${event.id}/substitutions/${v.id}`, body: () => undefined,
    onSuccess: (_r, v) => {
      updateSubs((s) => ({ ...s, subs: v.reopen ? s.subs.map((x, j) => (j === v.i ? { ...x, saved: false, id: undefined } : x)) : s.subs.filter((_, j) => j !== v.i) }))
    },
  })
  const subErrorText = (e: unknown) => {
    if (!(e instanceof ApiError)) return 'No se pudo guardar el cambio. Intente de nuevo.'
    if (e.code === 'not_on_field') return 'Quien sale no está en la cancha. Revise que esté marcado como Titular en Asistencia (o que haya entrado en un cambio guardado).'
    if (e.code === 'already_on_field') return 'Quien entra ya está en la cancha.'
    return e.message
  }
  /** «Guardar cambio»: en vivo se registra en la API (avisa a los padres); si no, solo en la ficha. */
  const saveSubAt = (i: number) => {
    const x = state.subs[i]
    setSubNotice(null); setSubFail(null)
    // Con reloj, el minuto es el del reloj en este momento (salvo un cambio reabierto que ya tenía minuto).
    const minute = x.minute ?? (clockOn ? liveMinute() : null)
    if (!live || x.out_id === null || x.in_id === null || minute === null) return update((s) => saveSub(withMinuteAt(s, i, minute), i))
    const vars = { i, out_id: x.out_id, in_id: x.in_id, minute }
    // La API sabe quién está en la cancha por la ficha guardada: si hay titulares u otros datos sin guardar, se guardan antes.
    const before = touched.current ? save.mutateAsync(false).then(() => setResult(null)) : Promise.resolve()
    before.then(() => postSub.mutate(vars, {
      onError: (e) => {
        // Ya no se puede en vivo (p. ej. se publicó el resultado en otro dispositivo): queda solo en la ficha.
        if (e instanceof ApiError && e.code === 'substitution_not_allowed') update((s) => saveSub(withMinuteAt(s, i, minute), i))
        else setSubFail({ i, msg: subErrorText(e) })
      },
    })).catch((e) => setSubFail({ i, msg: subErrorText(e) }))
  }
  /** «Quitar» o «Editar» un cambio guardado en la API (sin aviso a los padres). */
  const dropSub = (i: number, reopen: boolean) => {
    const x = state.subs[i]
    setSubNotice(null); setSubFail(null)
    if (live && x.id) return delSub.mutate({ i, id: x.id, reopen }, { onError: (e) => setSubFail({ i, msg: e instanceof ApiError ? e.message : 'No se pudo quitar el cambio.' }) })
    updateSubs((s) => ({ ...s, subs: reopen ? s.subs.map((y, j) => (j === i ? { ...y, saved: false } : y)) : s.subs.filter((_, j) => j !== i) }))
  }
  // Jugadores de la ficha: solo los disponibles, es decir los que llegaron (Asiste o Llegó tarde en Asistencia).
  // No asiste, Lesión y No justificado no salen. Sin asistencia guardada: la plantilla activa.
  // Siempre se incluye quien ya esté en la alineación guardada.
  const arrived = new Set(event.attendance.filter((a) => a.status === 'present' || a.status === 'late').map((a) => a.player_id))
  const players = roster.filter((r) => state.lineup[r.id]?.played || (event.attendance.length ? arrived.has(r.id) : r.active))
  // Todas cuentan para el marcador; en pantalla solo las visibles (sin asistencia, autogol ni atajada).
  const allStatTypes = sport.stat_types
  // Orden: Gol, Asistencia de gol y luego las demás (pedido del dueño). Los minutos salen del cronómetro y de los cambios.
  const STAT_ORDER: Record<string, number> = { goal: 0, assist: 1 }
  const statTypes = visibleStatTypes(allStatTypes).filter((t) => t.code !== CONCEDED)
    .sort((a, b) => (STAT_ORDER[a.code] ?? 2) - (STAT_ORDER[b.code] ?? 2))
  // "Gol en contra" solo existe si el catálogo lo trae, y solo se muestra en el portero.
  const conceded = allStatTypes.find((t) => t.code === CONCEDED)
  const isGk = (id: number) => isGoalkeeper(row(id).sport_position_id, sport.positions)
  const statsFor = (id: number) => (conceded && isGk(id) ? [...statTypes, conceded] : statTypes)
  const gkMissing = !!conceded && goalkeeperFor(state, sport.positions) === null
  // Último goleador marcado: es el que se anuncia al pulsar «Notificar».
  const [lastScorer, setLastScorer] = useState<number | null>(null)
  // Tarjetas en vivo (v1.37): cada tarjeta marcada con el partido en curso se puede avisar a los padres de ese jugador.
  const [pendingCards, setPendingCards] = useState<PendingCard[]>([])
  const plus = (id: number, code: string) => {
    if ((allStatTypes.find((t) => t.code === code)?.scores ?? 0) > 0) setLastScorer(id)
    // Minuto del cronómetro (22:40 → 23) y tiempo; con el reloj detenido, donde quedó. Sin reloj: sin minuto.
    const at = playAt()
    const card = CARD_COLOR[code]
    if (card && live && matchStarted) {
      // El aviso lleva el mismo minuto que la jugada (coincide con «Minuto a minuto» de la App).
      setPendingCards((c) => [...c, { key: `${id}-${code}-${Date.now()}`, player_id: id, card, minute: at.minute }])
    }
    // Tarjetas: una roja o la 2.ª amarilla es expulsión → recalcula los minutos (sale en ese minuto).
    update((s) => (card ? withMinutes(tapPlus(s, id, code, allStatTypes, at)) : tapPlus(s, id, code, allStatTypes, at)))
  }
  const minus = (id: number, code: string) => {
    // Si se quita la tarjeta, se quita también su aviso pendiente (el más reciente de ese jugador y color).
    const card = CARD_COLOR[code]
    if (card) setPendingCards((c) => { let i = c.length - 1; while (i >= 0 && !(c[i].player_id === id && c[i].card === card && !c[i].sent)) i--; return i < 0 ? c : c.filter((_, j) => j !== i) })
    update((s) => (card ? withMinutes(tapMinus(s, id, code, allStatTypes)) : tapMinus(s, id, code, allStatTypes)))
  }
  const playing = players.filter((p) => state.lineup[p.id]?.played)

  if (!players.length) return <Empty>{event.attendance.length ? 'Nadie llegó al partido según la asistencia.' : 'El equipo no tiene jugadores activos.'}</Empty>

  const row = (id: number): LineupRow => state.lineup[id] ?? emptyRow(rosterById.get(id))
  // Cambiar titulares (o quién jugó) recalcula los minutos; escribir minutos a mano los fija para ese jugador.
  const setRow = (id: number, patch: Partial<LineupRow>) =>
    update((s) => {
      const next = { ...s, lineup: { ...s.lineup, [id]: { ...row(id), ...patch } } }
      return 'is_starter' in patch || 'played' in patch ? withMinutes(next) : next
    })
  const updateSubs = (fn: (s: SheetState) => SheetState) => update((s) => withMinutes(fn(s)))
  const times = playTimes(state)
  const starters = players.filter((p) => state.lineup[p.id]?.played && state.lineup[p.id]?.is_starter)
  // Mientras el partido no concluya, la lista muestra solo a los que están en la cancha:
  // titulares y quienes entraron de cambio; el que sale desaparece (sus estadísticas se conservan).
  // Al concluir (o publicado) se ven todos para revisar. Sin titulares marcados, se ven todos.
  const field = onFieldAt(state, state.subs.length)
  const fieldOnly = !concluded && field.size > 0 && !showAll
  const listed = fieldOnly ? players.filter((p) => field.has(p.id)) : players
  const warnings = [
    ...subWarnings(state),
    ...[...expelled].filter(([, m]) => m === null).map(([id]) =>
      `${rosterById.get(id)?.full_name ?? 'Un jugador'} fue expulsado, pero la tarjeta no tiene minuto: póngalo en «Minuto a minuto» para calcular sus minutos.`),
  ]

  return (
    <ScoringLocked.Provider value={scoringLocked}>
    <div className="flex flex-col gap-4 pb-28 lg:pb-0">
      {draftOffer && draft && (
        <Alert tone="warning" title="Hay un borrador sin enviar en este dispositivo">
          Guardado el {fmt(draft.savedAt, "d 'de' MMM, HH:mm")}.
          <div className="mt-2 flex gap-2">
            <button className="btn-primary min-h-9 text-sm" onClick={() => { touched.current = true; setState(withMinutes({ ...draft.state, lineup: applyAttendanceStarters(structuredClone(draft.state.lineup), event), duration: draft.state.duration ?? matchLength(sport) })); setDraftOffer(false) }}>Recuperar borrador</button>
            <button className="btn-secondary min-h-9 text-sm" onClick={() => { clearDraft(slug, event.id); setDraftOffer(false) }}>Descartar</button>
          </div>
        </Alert>
      )}
      {result && (
        <Alert tone="success">
          {result.published ? (result.correction ? 'Ficha corregida y publicada.' : 'Resultado publicado. Se avisó a los padres.') : 'Borrador guardado.'}
        </Alert>
      )}
      {result?.warnings.map((w) => <Alert key={w} tone="warning">{w}</Alert>)}
      <ErrorAlert error={save.error} />
      <ErrorAlert error={saveRatings.error} />
      {published && !result && (
        <Alert tone="info">El resultado ya está publicado. Cada corrección queda publicada: si cambia el marcador se avisa a todos los padres; si no, solo a los padres de los jugadores con cambios.</Alert>
      )}

      {/* Cronómetro: Iniciar → Pausa / Reanudar → Fin del partido. El minuto de los cambios se llena solo. */}
      {live && !!sport.period_minutes && (
        <div className="space-y-1">
          <MatchClockCard starts={clock.starts} periods={sport.periods ?? 1} periodMinutes={sport.period_minutes} pausedAt={clock.pausedAt}
            onStart={clock.next} onPause={clock.pause} onResume={clock.next} busy={clock.busy} error={clock.error} />
          {clock.starts.length > 0 && (
            <div className="flex justify-end">
              <button className="btn-ghost min-h-9 text-sm" disabled={clock.busy} onClick={clock.restart}><RotateCcw className="size-4" aria-hidden /> Reiniciar reloj</button>
            </div>
          )}
        </div>
      )}

      {/* Marcador */}
      <section aria-labelledby="score-h" className="card px-4 py-5">
        <h2 id="score-h" className="sr-only">Marcador</h2>
        {scoringLocked && (
          <p className="mb-3 rounded-[10px] bg-warn-bg px-3 py-2 text-center text-sm font-semibold text-warn-ink" role="status">
            Inicie el partido (botón «Iniciar partido» del reloj) para cambiar el marcador y las estadísticas.
          </p>
        )}
        <div className="flex items-start justify-center gap-2 sm:gap-10">
          <ScoreAuto label="Nosotros" value={state.score_us} />
          <span className="num mt-10 text-3xl text-muted" aria-hidden>–</span>
          <ScoreInput label={event.opponent_name || 'Rival'} value={state.score_them}
            onStep={(d) => update((s) => rivalScore(s, d, allStatTypes, sport.positions, playAt()))} />
        </div>
        <p className="mt-3 text-center text-xs text-muted">
          El marcador de su equipo se suma solo con los goles que marque a sus jugadores.
          {conceded && ' Cada gol del rival se le suma como gol en contra a su portero.'}
        </p>
        {gkMissing && state.score_them > 0 && (
          <p className="mt-1 text-center text-sm text-warn-ink">Marque quién jugó de Portero para sumarle los goles en contra.</p>
        )}
        {canNotifyLive(event) && (
          <LiveNotify event={event} us={state.score_us} them={state.score_them} started={matchStarted}
            scorer={lastScorer && state.lineup[lastScorer]?.played ? rosterById.get(lastScorer) ?? null : null} />
        )}
      </section>

      {/* Jugadores: alineación + estadísticas */}
      <section aria-labelledby="players-h" className="space-y-2">
        <div className="flex items-end justify-between">
          <h2 id="players-h" className="title text-2xl">Jugadores</h2>
          <p className="text-sm text-muted">{fieldOnly ? `${listed.length} en la cancha` : `${playing.length} jugaron · ${playing.filter((p) => row(p.id).is_starter).length} titulares`}</p>
        </div>
        {!concluded && field.size > 0 && field.size < players.length && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>{showAll ? 'Mostrando a todos los disponibles.' : 'Solo los que están en la cancha. Los cambios actualizan esta lista.'}</span>
            <button className="btn-ghost min-h-9 text-sm" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Ver solo en la cancha' : `Ver todos (${players.length})`}
            </button>
          </div>
        )}
        {pendingCards.length > 0 && (
          <div className="space-y-2" aria-label="Tarjetas para avisar">
            {pendingCards.map((c) => (
              <CardNotify key={c.key} event={event} item={c} player={rosterById.get(c.player_id) ?? null}
                onSent={() => setPendingCards((all) => all.map((x) => (x.key === c.key ? { ...x, sent: true } : x)))}
                onDismiss={() => setPendingCards((all) => all.filter((x) => x.key !== c.key))} />
            ))}
          </div>
        )}
        {/* Celular: filas que se expanden (diseño) */}
        <ul className="space-y-2 lg:hidden">
          {listed.map((p) => {
            const r = row(p.id)
            const expanded = open === p.id
            const summary = [
              r.played ? (r.is_starter ? 'Titular' : 'Suplente') : 'No jugó',
              r.minutes_played !== null ? `${r.minutes_played}'` : null,
              ...statsFor(p.id).filter((t) => statCount(state, p.id, t.code)).map((t) => `${statCount(state, p.id, t.code)} ${statLabel(t).toLowerCase()}`),
            ].filter(Boolean).join(' · ')
            return (
              <li key={p.id} className={`card overflow-hidden ${r.played ? '' : 'opacity-70'}`}>
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <input type="checkbox" className="size-6 shrink-0 accent-[var(--org-primary)]" checked={r.played}
                    aria-label={`${p.full_name} jugó`} onChange={(e) => setRow(p.id, { played: e.target.checked, ...(e.target.checked ? {} : { is_starter: false }) })} />
                  <span className="num w-7 shrink-0 text-center text-2xl">{r.jersey_number ?? '–'}</span>
                  <button className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.id)}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{p.full_name}</span>
                      <span className="block truncate text-xs text-muted">{summary}</span>
                    </span>
                    <ChevronDown className={`size-5 shrink-0 transition ${expanded ? 'rotate-180' : ''}`} aria-hidden />
                  </button>
                </div>

                {expanded && (
                  <div className="grid grid-cols-2 gap-3 border-t border-line bg-paper/60 p-3">
                    <label className="col-span-2 text-sm">
                      <span className="label">Posición</span>
                      <select className="input" value={r.sport_position_id ?? ''} onChange={(e) => setRow(p.id, { sport_position_id: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">—</option>
                        {sport.positions.map((pos) => <option key={pos.id} value={pos.id}>{pos.name}</option>)}
                      </select>
                    </label>
                    <NumberInput label="Dorsal" value={r.jersey_number} max={999} onChange={(v) => setRow(p.id, { jersey_number: v })} />
                  </div>
                )}

                {/* Estadísticas a la vista: en la cancha se anota sin abrir al jugador */}
                {statsFor(p.id).length > 0 && (
                  <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-line px-3 py-2.5">
                    {statsFor(p.id).map((t) => (
                      <StatStepper key={t.code} label={statLabel(t)} card={CARD_COLOR[t.code]} player={p.full_name} value={statCount(state, p.id, t.code)}
                        onMinus={() => minus(p.id, t.code)} onPlus={() => plus(p.id, t.code)} />
                    ))}
                  </div>
                )}
              </li>
            )
          })}
        </ul>

        {/* Escritorio: tabla (diseño) */}
        <div className="card hidden overflow-x-auto lg:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <th className="caps px-3 py-3 font-semibold">Jugó</th>
                <th className="caps px-1 py-3 font-semibold">#</th>
                <th className="caps px-3 py-3 font-semibold">Jugador · {playing.length} jugaron</th>
                {statTypes.map((t) => (
                  <th key={t.code} className="caps px-2 py-3 text-center font-semibold">
                    {CARD_COLOR[t.code] && <CardIcon color={CARD_COLOR[t.code]} className="mr-1.5" />}{statLabel(t)}
                  </th>
                ))}
                {conceded && <th className="caps px-2 py-3 text-center font-semibold">{conceded.name} <span className="normal-case tracking-normal">(portero)</span></th>}
              </tr>
            </thead>
            <tbody>
              {listed.map((p) => {
                const r = row(p.id)
                return (
                  <tr key={p.id} className={`border-b border-line last:border-0 ${r.played ? '' : 'opacity-60'}`}>
                    <td className="px-3 py-2">
                      <input type="checkbox" className="size-5 accent-[var(--org-primary)]" checked={r.played}
                        aria-label={`${p.full_name} jugó`} onChange={(e) => setRow(p.id, { played: e.target.checked, ...(e.target.checked ? {} : { is_starter: false }) })} />
                    </td>
                    <td className="px-1 py-2"><span className="num text-xl">{r.jersey_number ?? '–'}</span></td>
                    <td className="px-3 py-2">
                      <p className="font-semibold">{p.full_name}</p>
                      <select className="-ml-1 bg-transparent text-xs text-muted focus:outline-none" aria-label={`Posición de ${p.full_name}`}
                        value={r.sport_position_id ?? ''} onChange={(e) => setRow(p.id, { sport_position_id: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">Sin posición</option>
                        {sport.positions.map((pos) => <option key={pos.id} value={pos.id}>{pos.name}</option>)}
                      </select>
                    </td>
                    {statTypes.map((t) => (
                      <td key={t.code} className="px-2 py-2">
                        <StatStepper label={statLabel(t)} card={CARD_COLOR[t.code]} player={p.full_name} value={statCount(state, p.id, t.code)} hideLabel
                          onMinus={() => minus(p.id, t.code)} onPlus={() => plus(p.id, t.code)} />
                      </td>
                    ))}
                    {conceded && (
                      <td className="px-2 py-2 text-center">
                        {isGk(p.id) ? (
                          <StatStepper label={conceded.name} player={p.full_name} value={statCount(state, p.id, CONCEDED)} hideLabel
                            onMinus={() => minus(p.id, CONCEDED)} onPlus={() => plus(p.id, CONCEDED)} />
                        ) : <span className="text-muted" aria-hidden>—</span>}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Penales: aparte, solo si el partido terminó empatado */}
      {isTied(state) && !state.shootout.on && !scoringLocked && (
        <button type="button" className="btn-secondary w-full"
          onClick={() => update((s) => ({ ...s, shootout: { ...s.shootout, on: true } }))}>
          <Target className="size-5" aria-hidden /> Se fueron a penales
        </button>
      )}
      {state.shootout.on && (
        <section aria-labelledby="pen-h" className="card p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="pen-h" className="title text-2xl">Penales</h2>
            <button type="button" className="btn-ghost text-sm text-err"
              onClick={() => update((s) => ({ ...s, shootout: { on: false, them: 0, kicks: [] } }))}>
              <Trash2 className="size-4" aria-hidden /> Quitar penales
            </button>
          </div>
          {!isTied(state) ? (
            <Alert tone="warning">El marcador ya no está empatado: los penales no se guardarán. Vuelva a empatar el marcador o quite los penales.</Alert>
          ) : (
            <>
              <div className="flex items-start justify-center gap-2 sm:gap-10">
                <ScoreAuto label="Nosotros" value={shootoutUs(state)} name="Penales de Nosotros" />
                <span className="num mt-10 text-3xl text-muted" aria-hidden>–</span>
                <ScoreInput label={event.opponent_name || 'Rival'} prefix="Penales" value={state.shootout.them}
                  onStep={(d) => update((s) => ({ ...s, shootout: { ...s.shootout, them: Math.max(0, Math.min(99, s.shootout.them + d)) } }))} />
              </div>
              <p className="mt-2 mb-3 text-center text-xs text-muted">Los penales de su equipo se suman solos con los que marque como anotados.</p>
              {playing.length === 0 ? <p className="text-sm text-muted">Marque arriba quién jugó para anotar sus penales.</p> : (
                <ul className="divide-y divide-line">
                  {playing.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                      <span className="num w-7 shrink-0 text-center text-2xl">{row(p.id).jersey_number ?? '–'}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold">{p.full_name}</span>
                      <div className="flex gap-4">
                        <StatStepper label="Anotó" player={p.full_name} value={kickCount(state, p.id, true)}
                          onMinus={() => update((s) => kickMinus(s, p.id, true))} onPlus={() => update((s) => kickPlus(s, p.id, true))} />
                        <StatStepper label="Falló" player={p.full_name} value={kickCount(state, p.id, false)}
                          onMinus={() => update((s) => kickMinus(s, p.id, false))} onPlus={() => update((s) => kickPlus(s, p.id, false))} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}

      {/* Minuto a minuto: cada jugada con su minuto (del cronómetro); se puede corregir o dejar vacío. */}
      {state.stats.length > 0 && (
        <PlaysList stats={state.stats} statTypes={allStatTypes} rosterById={rosterById}
          onMinute={(i, m) => update((s) => (CARD_COLOR[s.stats[i]?.stat_code] ? withMinutes(setPlayMinute(s, i, m)) : setPlayMinute(s, i, m)))} />
      )}

      {/* Cambios: «Sale» solo quien está en la cancha; «Entra», el resto. Los minutos se calculan solos. */}
      <section aria-labelledby="subs-h" className="card p-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 id="subs-h" className="title text-xl">Cambios <span className="text-sm font-normal normal-case not-italic text-black/50">(opcional)</span></h2>
          <div className="flex items-end gap-2">
            {/* Sin campo de duración: sale del reloj al finalizar o, sin reloj, es la reglamentaria del deporte. */}
            <button className="btn-ghost text-sm" disabled={scoringLocked} onClick={() => updateSubs((s) => ({ ...s, subs: [...s.subs, { in_id: null, out_id: null, minute: null, saved: false }] }))}>
              <Plus className="size-4" aria-hidden /> Agregar cambio
            </button>
          </div>
        </div>
        {scoringLocked && (
          <p className="mb-2 text-sm text-warn-ink">Inicie el partido (botón «Iniciar partido» del reloj) para registrar cambios.</p>
        )}
        {!starters.length && (
          <p className="mb-2 text-sm text-warn-ink">Marque los titulares en la pestaña Asistencia: son los que pueden salir en el primer cambio.</p>
        )}
        {state.subs.length === 0 ? <p className="text-sm text-black/60">Sin cambios registrados.</p> : (
          <ol className="space-y-2">
            {state.subs.map((sub, i) => {
              const remove = () => dropSub(i, false)
              const rowError = subFail?.i === i ? <p className="w-full text-sm text-err">{subFail.msg}</p> : null
              const name = (id: number | null) => { const p = id !== null ? rosterById.get(id) : undefined; return p ? `${p.jersey_number !== null ? `#${p.jersey_number} ` : ''}${p.full_name}` : '—' }
              if (sub.saved !== false) {
                // Guardado: cuenta para los minutos. «Editar» lo vuelve a abrir (deja de contar hasta guardarlo otra vez).
                return (
                  <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] bg-paper px-3 py-2.5" aria-label={`Cambio ${i + 1}: sale ${name(sub.out_id)}, entra ${name(sub.in_id)}, minuto ${sub.minute ?? '?'}`}>
                    <span className="num w-12 shrink-0 text-2xl">{sub.minute ?? '?'}'</span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="text-muted">Sale </span><strong>{name(sub.out_id)}</strong>
                      <ArrowRight className="mx-1.5 inline size-4 text-muted" aria-hidden />
                      <span className="text-muted">Entra </span><strong>{name(sub.in_id)}</strong>
                    </span>
                    <span className="flex items-center gap-1 text-xs font-semibold text-ok" title="Guardado"><Check className="size-4" aria-hidden /><span className="sr-only sm:not-sr-only">Guardado</span></span>
                    <button className="btn-ghost min-h-9 px-2 text-sm" aria-label={`Editar cambio ${i + 1}`} disabled={delSub.isPending} onClick={() => dropSub(i, true)}>
                      <Pencil className="size-4" aria-hidden />
                    </button>
                    <button className="btn-ghost min-h-9 px-2 text-red-700" aria-label={`Quitar cambio ${i + 1}`} disabled={delSub.isPending} onClick={remove}><Trash2 className="size-5" aria-hidden /></button>
                    {rowError}
                  </li>
                )
              }
              const setSub = (patch: Partial<typeof sub>) => update((s) => ({ ...s, subs: s.subs.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
              // Opciones según la cancha actual (titulares + cambios guardados)
              const field = onFieldAt(state, state.subs.length)
              const out = wentOutBefore(state, state.subs.length)
              const canOut = players.filter((p) => field.has(p.id) || p.id === sub.out_id)
              const canIn = players.filter((p) => p.id === sub.in_id || (!field.has(p.id) && (sport.unlimited_substitutions || !out.has(p.id))))
              // Con reloj se valida con el minuto actual del reloj y sin tope de duración (puede haber reposición).
              const fromClock = clockOn && sub.minute === null
              const check = clockOn ? { ...(fromClock ? withMinuteAt(state, i, liveMinute()) : state), duration: null } : state
              const err = subError(check, i, !!sport.unlimited_substitutions)
              const complete = sub.out_id !== null && sub.in_id !== null && (sub.minute !== null || fromClock)
              return (
                <li key={i} className="space-y-2 rounded-[12px] border border-dashed border-line p-3">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 sm:grid-cols-[1fr_auto_1fr_5rem]">
                    <PlayerSelect label="Sale" players={canOut} value={sub.out_id} onChange={(v) => setSub({ out_id: v })}
                      empty={canOut.length ? '—' : 'Nadie en la cancha'} />
                    <ArrowRight className="mb-3.5 size-5 text-muted" aria-hidden />
                    <PlayerSelect label="Entra" players={canIn} value={sub.in_id} onChange={(v) => setSub({ in_id: v })} />
                    <div className="col-span-3 sm:col-span-1">
                      {fromClock
                        ? <div className="text-sm"><span className="label">Minuto</span><LiveMinute starts={clock.starts} periodMinutes={sport.period_minutes!} pausedAt={clock.pausedAt} /></div>
                        : <NumberInput label="Minuto" value={sub.minute} max={600} onChange={(v) => setSub({ minute: v })} />}
                    </div>
                  </div>
                  {complete && err && <p className="text-sm text-warn-ink">{err}</p>}
                  {rowError}
                  <div className="flex items-center justify-end gap-2">
                    <button className="btn-ghost text-sm text-red-700" onClick={remove}><Trash2 className="size-4" aria-hidden /> Quitar</button>
                    <button className="btn-primary min-h-10 text-sm" disabled={!!err || postSub.isPending} onClick={() => saveSubAt(i)}>
                      <Check className="size-4" aria-hidden /> {postSub.isPending && postSub.variables?.i === i ? 'Guardando…' : 'Guardar cambio'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
        {subNotice && <div className="mt-2"><Alert tone="success">{subNotice}</Alert></div>}
        {live && <p className="mt-2 text-xs text-muted">Al guardar cada cambio se avisa a los padres de quien entra y de quien sale (con sus minutos).</p>}
        {state.subs.some((x) => x.saved === false) && (
          <p className="mt-2 text-xs text-muted">Los cambios sin guardar no cuentan para los minutos jugados ni se envían con la ficha.</p>
        )}
        {warnings.map((w) => <p key={w} className="mt-2 text-sm text-warn-ink">{w}</p>)}
      </section>

      {/* Minutos jugados: resumen para el coach (se guardan con la ficha y la App se los muestra a los padres) */}
      {/* Minutos jugados: no sale hasta que haya cambios o termine el partido. Durante el partido, solo los que salieron;
          al terminar, todos. */}
      {(concluded || savedSubs(state).length > 0 || [...expelled.values()].some((m) => m !== null)) && (
        <MinutesSummary
          players={players.filter((p) => (times.has(p.id) || state.lineup[p.id]?.minutes_manual) && (concluded || wentOut.has(p.id)))}
          lineup={state.lineup} times={times} duration={state.duration} finished={published} hasSubs={savedSubs(state).length > 0}
          ratings={ratingsOn && concluded ? ratings : null} onRate={rate} />
      )}

      {/* Al final de la ficha: «Finalizar partido» (publica el resultado; quien sigue en la cancha suma hasta el final) */}
      {!published && (
        <section aria-labelledby="finish-h" className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 id="finish-h" className="title text-xl">Fin del partido</h2>
            <p className="text-sm text-muted">Publica el resultado y los minutos. Se avisa a los padres.</p>
          </div>
          <button className="btn-danger" disabled={save.isPending || scoringLocked || state.subs.some((x) => x.saved === false)} onClick={finish}>
            <Flag className="size-5" aria-hidden /> Finalizar partido
          </button>
          {scoringLocked && <p className="w-full text-sm text-warn-ink">Inicie el partido (botón «Iniciar partido» del reloj) antes de finalizarlo.</p>}
          {state.subs.some((x) => x.saved === false) && <p className="w-full text-sm text-warn-ink">Guarde o quite los cambios pendientes antes de finalizar.</p>}
        </section>
      )}

      {/* Acciones fijas abajo para el celular */}
      {/* Celular: barra fija abajo. Escritorio: al final, debajo de «Finalizar partido» (pedido del dueño). */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 p-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0">
        <div className="mx-auto flex max-w-6xl gap-2 lg:justify-end">
          {!published && (
            <button className="btn-secondary flex-1 sm:flex-none" disabled={save.isPending || !matchOver} onClick={() => save.mutate(false)}>
              {save.isPending && !confirmPublish ? 'Guardando…' : 'Guardar borrador'}
            </button>
          )}
          <button className="btn-primary flex-1 sm:flex-none" disabled={save.isPending || !matchOver || (published && !dirty)} onClick={() => (published ? setConfirmPublish(true) : openFinish())}>
            {published ? 'Enviar corrección' : 'Guardar y publicar resultado del partido'}
          </button>
        </div>
        {published && !dirty && (
          <p className="mx-auto mt-1.5 max-w-6xl text-center text-xs text-muted lg:text-right">Resultado publicado. Si cambia algo de la ficha o de la evaluación, se habilita «Enviar corrección».</p>
        )}
        {!matchOver && (
          <p className="mx-auto mt-1.5 max-w-6xl text-center text-xs text-muted lg:text-right">
            {sport.period_minutes
              ? (clockUsed ? 'Se habilitan al terminar el partido: toque «Finalizar partido» (abajo) para detener el reloj.' : 'Sin partido iniciado no hay ficha: toque «Iniciar partido» en el reloj y, al terminar, «Finalizar partido».')
              : 'Se habilitan cuando termine el partido.'}
          </p>
        )}
      </div>

      <ConfirmDialog open={confirmPublish} title={published ? '¿Enviar la corrección?' : '¿Finalizar el partido y publicar el resultado?'}
        confirmLabel={published ? 'Enviar corrección' : 'Publicar'} busy={save.isPending}
        onConfirm={() => save.mutate(true)} onCancel={() => setConfirmPublish(false)}>
        {published
          ? <>
              {/* v1.39: la API decide los avisos de la corrección */}
              {state.score_us !== serverState.score_us || state.score_them !== serverState.score_them
                ? 'Cambió el marcador: se avisará «Resultado corregido» a todos los padres.'
                : sheetDirty ? 'Se avisará solo a los padres de los jugadores con cambios.' : null}
              {ratingsDirty && <> La evaluación se publica en la App; si cambia una ya avisada, sus padres reciben «Se actualizó la evaluación».</>}
            </>
          : `Se enviará el resultado a los padres. ¿Desea continuar?${state.duration ? ` Quien sigue en la cancha suma hasta el minuto ${state.duration}.` : ''}`}
        <p className="mt-2 font-display text-3xl font-extrabold italic text-ink">{state.score_us}–{state.score_them}</p>
        {state.shootout.on && isTied(state) && (
          <p className="font-semibold text-ink">Penales: {shootoutUs(state)}–{state.shootout.them}</p>
        )}
        {/* Si la API rechaza, el error se ve aquí mismo (el popup tapa el aviso de la página). */}
        <div className="mt-2"><ErrorAlert error={save.error} /></div>
      </ConfirmDialog>
    </div>
    </ScoringLocked.Provider>
  )
}

/** Reloj del partido en la API (v1.26–v1.27): inicio y pausa de cada tiempo; se ve igual en cualquier dispositivo. */
function useMatchClock(event: EventDetail) {
  type Clock = NonNullable<EventDetail['clock']>
  const { slug } = useOrg()
  const qc = useQueryClient()
  // Respuesta del último kickoff mientras llega el evento actualizado; después manda lo que diga la API.
  const [local, setLocal] = useState<Clock | null>(null)
  useEffect(() => setLocal(null), [event.clock])
  const periods = [...((local ?? event.clock)?.periods ?? [])].sort((a, b) => a.period - b.period)
  const starts = periods.map((p) => p.started_at)
  const last = periods.at(-1)
  const pausedAt = last?.paused_at ? new Date(last.paused_at).getTime() : null
  const kickoff = usePcMutation<{ period: number; restart?: boolean; pause?: boolean }, { clock: Clock }>({
    method: 'POST', path: `events/${event.id}/kickoff`, idempotent: true, body: (v) => v,
    invalidate: [['event', event.id]],
    onSuccess: (r) => setLocal(r.clock),
  })
  // Con el reloj en marcha se revisa cada 30 s por si otro dispositivo pausó o reanudó.
  useEffect(() => {
    if (!starts.length) return
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: [slug, 'event', event.id] }), 30_000)
    return () => clearInterval(t)
  }, [starts.length, qc, slug, event.id])
  return {
    starts, pausedAt, busy: kickoff.isPending, error: kickoff.error,
    next: () => kickoff.mutate({ period: starts.length + 1 }),
    pause: () => kickoff.mutate({ period: starts.length, pause: true }),
    restart: () => kickoff.mutate({ period: Math.max(1, starts.length), restart: true }),
  }
}

/** Minuto del reloj (solo lectura) en un cambio nuevo: se toma al tocar «Guardar cambio». */
function LiveMinute({ starts, periodMinutes, pausedAt }: { starts: string[]; periodMinutes: number; pausedAt: number | null }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (pausedAt) return
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [pausedAt])
  const m = clockMinute(starts, periodMinutes, pausedAt ?? now)?.minute
  return (
    <p className="flex min-h-12 items-center gap-1.5 rounded-[10px] bg-paper px-3" aria-label={`Minuto ${m} (del reloj)`}>
      <Clock className="size-4 text-muted" aria-hidden /><span className="num text-xl">{m}'</span><span className="text-xs text-muted">reloj</span>
    </p>
  )
}

/** Cronómetro del partido: Iniciar partido → Pausa (medio tiempo) → Reanudar → Fin del partido. */
function MatchClockCard({ starts, periods, periodMinutes, pausedAt, onStart, onPause, onResume, busy, error }: {
  starts: string[]; periods: number; periodMinutes: number; pausedAt: number | null
  onStart: () => void; onPause: () => void; onResume: () => void; busy: boolean; error: unknown
}) {
  const [now, setNow] = useState(() => Date.now())
  const running = starts.length > 0 && !pausedAt
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [running, starts.length])
  const secs = clockSeconds(starts, periodMinutes, pausedAt ?? now)
  const green = 'btn bg-ok text-white hover:brightness-110 active:brightness-95 disabled:opacity-60'
  return (
    <section aria-labelledby="clock-h" className="card flex flex-wrap items-center justify-between gap-3 p-4">
      <h2 id="clock-h" className="sr-only">Reloj del partido</h2>
      <p className="flex items-center gap-3">
        <span role="timer" aria-label={`Cronómetro ${mmss(secs ?? 0)}`} className={`num text-5xl tabular-nums ${pausedAt ? 'text-muted' : ''}`}>{mmss(secs ?? 0)}</span>
        {pausedAt && <span className="chip bg-warn-bg px-2.5 py-1 text-[13px] text-warn-ink">En pausa</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        {/* «Iniciar partido» queda a la vista pero deshabilitado una vez iniciado; el partido se termina con
            «Finalizar partido» (abajo de la ficha). */}
        {starts.length > 0 && (pausedAt ? (
          starts.length < periods && <button className={green} disabled={busy} onClick={onResume}><Play className="size-5" aria-hidden /> Reanudar</button>
        ) : (
          starts.length < periods && <button className="btn-secondary" disabled={busy} onClick={onPause}><Pause className="size-5" aria-hidden /> Pausa</button>
        ))}
        <button className={green} disabled={busy || starts.length > 0} onClick={onStart}><Play className="size-5" aria-hidden /> Iniciar partido</button>
      </div>
      {error != null && <div className="w-full"><ErrorAlert error={error} /></div>}
    </section>
  )
}

/**
 * Cuánto jugó cada uno. Solo cuentan los cambios guardados. Quien sigue en la cancha suma hasta el final:
 * mientras no se publique el resultado se muestra «En la cancha»; al publicarlo, «Jugó todo el partido».
 */
function MinutesSummary({ players, lineup, times, duration, finished, hasSubs, ratings, onRate }: {
  players: RosterEntry[]; lineup: SheetState['lineup']; times: ReturnType<typeof playTimes>; duration: number | null; finished: boolean; hasSubs: boolean
  /** Evaluación del partido (1–10) por jugador; null = no se muestra. */
  ratings: RatingsState | null; onRate: (id: number, code: RatingCode, v: number | null) => void
}) {
  if (!players.length) return null
  const rows = players.map((p) => {
    const r = lineup[p.id]
    const t = times.get(p.id)
    const segs = t?.segments ?? []
    const last = segs.at(-1)
    const onField = !!last && t?.expelledAt === undefined && (last.to === null || (duration !== null && last.to >= duration))
    const detail = segs.map((g, k) => {
      // Expulsado (roja o 2.ª amarilla): su último tramo termina en la expulsión.
      if (k === segs.length - 1 && t?.expelledAt !== undefined) return `${g.from === 0 ? 'Titular' : `Entró al ${g.from}'`}, expulsado al ${t.expelledAt}'`
      const end = g.to === null || (duration !== null && g.to >= duration)
      if (g.from === 0 && end) return finished ? 'Jugó todo el partido' : 'Titular · en la cancha'
      const start = g.from === 0 ? 'Titular' : `Entró al ${g.from}'`
      return end ? `${start}${finished ? ', hasta el final' : ' · en la cancha'}` : `${start}, salió al ${g.to}'`
    }).join(' · ')
    return { p, minutes: r?.minutes_played ?? null, manual: !!r?.minutes_manual, onField, detail: detail || (r?.is_starter ? 'Titular' : 'Suplente') }
  }).sort((a, b) => (b.minutes ?? -1) - (a.minutes ?? -1))
  return (
    <section aria-labelledby="minutes-h" className="card p-4">
      <h2 id="minutes-h" className="title mb-1 flex items-center gap-2 text-xl"><Clock className="size-5" aria-hidden /> Minutos jugados</h2>
      <p className="mb-3 text-sm text-muted">
        {hasSubs ? 'Cuentan los titulares y los cambios guardados' : 'Cuentan los titulares; los cambios se suman al guardarlos'}{duration ? `, con la duración del partido (${duration}')` : ''}.
        {!finished && ' Quien sigue en la cancha suma hasta el final al publicar el resultado.'} Los padres los ven en la App.
        {ratings && ' Evalúe a cada jugador de 1 a 10: se publica en la App con el resultado del partido.'}
      </p>
      <ul className="divide-y divide-line">
        {rows.map(({ p, minutes, manual, onField, detail }) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
            <span className="num w-7 shrink-0 text-center text-lg">{p.jersey_number ?? '–'}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{p.full_name}</span>
              <span className="block truncate text-xs text-muted">{detail}{manual && ' · escrito a mano'}</span>
            </span>
            <span className={`num text-2xl ${onField && !finished && !manual ? 'text-muted' : ''}`} aria-label={`${p.full_name}: ${minutes ?? 'sin'} minutos${onField && !finished && !manual ? ' al final' : ''}`}>
              {minutes ?? '–'}<span className="text-base text-muted">'</span>
              {onField && !finished && !manual && minutes !== null && <span className="ml-1 align-middle font-sans text-[11px] not-italic text-muted">al final</span>}
            </span>
            {ratings && (minutes ?? 0) > 0 && (
              <div role="group" aria-label={`Evaluación del partido de ${p.full_name}`} className="grid w-full grid-cols-3 gap-1.5 sm:grid-cols-5 sm:pl-10">
                {RATING_ATTRS.map((a) => (
                  <label key={a.code} className="flex min-w-0 flex-col gap-0.5 text-[11px] font-semibold text-muted">
                    <span className="break-words">{a.name}</span>
                    <select className="input min-h-10 px-2 text-sm text-ink" aria-label={`${a.name} de ${p.full_name}`}
                      value={ratings[p.id]?.[a.code] ?? ''} onChange={(e) => onRate(p.id, a.code, e.target.value ? Number(e.target.value) : null)}>
                      <option value="">—</option>
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** «Notificar» en vivo: solo partidos publicados, no cancelados y sin resultado final. */
function canNotifyLive(e: EventDetail): boolean {
  return e.type === 'match' && !e.is_draft && e.status !== 'cancelled' && !e.result_published_at
}

/** Botón «Notificar» junto al marcador: avisa a los padres de los convocados con el marcador actual. */
/** Huella de la ficha (lo que se envía a la API, en orden estable): para saber si el coach cambió algo. */
function sheetKey(s: SheetState): string {
  const p = toPayload(s, true)
  return JSON.stringify({
    ...p,
    lineup: [...p.lineup].sort((a, b) => a.player_id - b.player_id),
    actions: p.actions.map((a) => JSON.stringify(a)).sort(),
  })
}

/**
 * «Minuto a minuto» de la ficha: jugadas ordenadas por minuto (sin minuto, al final). Tocar el minuto permite
 * corregirlo o borrarlo. El «−» de cada jugador quita su última jugada de ese tipo (con su minuto).
 */
function PlaysList({ stats, statTypes, rosterById, onMinute }: {
  stats: SheetState['stats']; statTypes: { code: string; name: string }[]; rosterById: Map<number, RosterEntry>
  onMinute: (index: number, minute: number | null) => void
}) {
  const rows = stats.map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.minute ?? Infinity) - (b.t.minute ?? Infinity) || a.i - b.i)
  const nameOf = (code: string) => { const t = statTypes.find((x) => x.code === code); return t ? statLabel(t) : code }
  return (
    <section aria-labelledby="plays-h" className="card p-4">
      <h2 id="plays-h" className="title mb-1 text-xl">Minuto a minuto</h2>
      <p className="mb-3 text-sm text-muted">El minuto sale del cronómetro. Si quedó mal, corríjalo o déjelo vacío.</p>
      <ul className="divide-y divide-line">
        {rows.map(({ t, i }) => {
          const player = rosterById.get(t.player_id)?.full_name ?? 'Jugador'
          const label = `${nameOf(t.stat_code)} de ${player}`
          return (
            <li key={i} className="flex items-center gap-3 py-2">
              <label className="flex shrink-0 items-center gap-1">
                <input type="number" inputMode="numeric" min={0} max={300} className="input w-20 text-center" placeholder="—"
                  aria-label={`Minuto: ${label}`} value={t.minute ?? ''}
                  onChange={(e) => onMinute(i, e.target.value === '' ? null : Math.min(300, Math.max(0, Math.round(Number(e.target.value)))))} />
                <span aria-hidden className="text-muted">'</span>
              </label>
              {CARD_COLOR[t.stat_code] && <CardIcon color={CARD_COLOR[t.stat_code]} />}
              <span className="min-w-0 flex-1 truncate text-sm"><strong>{nameOf(t.stat_code)}</strong> · {player}{t.value > 1 ? ` (×${t.value})` : ''}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

interface PendingCard { key: string; player_id: number; card: 'yellow' | 'red'; minute: number | null; sent?: boolean }

/**
 * Aviso de tarjeta (v1.37, `POST events/{id}/live-card`): solo a los padres de ese jugador.
 * Cada aviso tiene su clave de idempotencia: reintentar no lo duplica.
 */
function CardNotify({ event, item, player, onSent, onDismiss }: {
  event: EventDetail; item: PendingCard; player: RosterEntry | null; onSent: () => void; onDismiss: () => void
}) {
  const [notified, setNotified] = useState<number | null>(null)
  const notify = usePcMutation<void, { notified: number }>({
    method: 'POST', path: `events/${event.id}/live-card`, idempotent: true,
    body: () => ({ player_id: item.player_id, card: item.card, minute: item.minute }),
    onSuccess: (r) => { setNotified(r.notified); onSent() },
  })
  const name = player?.full_name ?? 'el jugador'
  const label = `Tarjeta ${item.card === 'yellow' ? 'amarilla' : 'roja'} para ${name}${item.minute !== null ? ` (min. ${item.minute})` : ''}`
  return (
    <div role="group" aria-label={label} className={`card flex flex-wrap items-center gap-3 p-3 ring-2 ${item.card === 'yellow' ? 'ring-yellow-400' : 'ring-red-600'}`}>
      <CardIcon color={item.card} />
      <p className="min-w-0 flex-1 text-sm font-semibold">{label}</p>
      {notified !== null ? (
        <>
          <p className="text-sm text-muted" aria-live="polite">
            {notified ? `Se avisó a ${notified === 1 ? '1 padre' : `${notified} padres`}.` : 'No hay padres con la App para avisar.'}
          </p>
          <button className="btn-ghost min-h-9 text-sm" onClick={onDismiss}>Cerrar</button>
        </>
      ) : (
        <>
          <button className="btn-primary min-h-10 text-sm" disabled={notify.isPending} onClick={() => notify.mutate()}>
            <BellRing className="size-4" aria-hidden /> {notify.isPending ? 'Notificando…' : 'Notificar a sus padres'}
          </button>
          <button className="btn-ghost min-h-9 text-sm" disabled={notify.isPending} onClick={onDismiss}>No avisar</button>
        </>
      )}
      {notify.error != null && <div className="w-full"><ErrorAlert error={notify.error} /></div>}
    </div>
  )
}

function LiveNotify({ event, us, them, scorer, started }: { event: EventDetail; us: number; them: number; scorer: RosterEntry | null; started: boolean }) {
  const [sent, setSent] = useState<{ live: LiveScore; changed: boolean } | null>(null)
  const live = sent?.live ?? event.live ?? null
  const dUs = us - (live?.score_us ?? 0)
  const dThem = them - (live?.score_them ?? 0)
  const side: 'us' | 'them' = dUs > 0 ? 'us' : dThem > 0 ? 'them' : dUs !== 0 ? 'us' : 'them'
  const same = dUs === 0 && dThem === 0 && (!!live || (us === 0 && them === 0))
  const scorerId = side === 'us' && dUs > 0 ? scorer?.id ?? null : null
  const team = event.team_name || 'Nosotros'
  const rival = event.opponent_name || 'Rival'
  const headline = side === 'us'
    ? (dUs > 0 ? (scorerId ? `¡Gol de ${scorer!.first_name}!` : `¡Gol de ${team}!`) : 'Marcador corregido')
    : (dThem > 0 ? `Gol de ${rival}.` : 'Marcador corregido')

  const notify = usePcMutation<void, { live: LiveScore; notified: number | boolean; changed: boolean }>({
    method: 'POST', path: `events/${event.id}/live-score`, idempotent: true,
    body: () => ({ score_us: us, score_them: them, side, ...(scorerId ? { scorer_player_id: scorerId } : {}) }),
    invalidate: [['event', event.id], ['events']],
    onSuccess: (r) => setSent({ live: r.live, changed: r.changed }),
  })

  return (
    <div className="mt-4 flex flex-col items-center gap-2 border-t border-line pt-4">
      <button type="button" className="btn-primary" disabled={!started || same || notify.isPending} onClick={() => notify.mutate()}>
        <BellRing className="size-5" aria-hidden /> {notify.isPending ? 'Notificando…' : 'Notificar'}
      </button>
      <p className="text-center text-sm text-muted" aria-live="polite">
        {!started ? '«Notificar» se habilita al iniciar el partido.' : same
          ? (live ? <>Notificado a las <strong className="text-ink">{fmt(live.updated_at, 'HH:mm')}</strong> · {live.score_us} – {live.score_them}</> : 'Use «Notificar» cuando haya un gol para avisar a los padres de los convocados.')
          : <>Se avisará a los padres de los convocados: <strong className="text-ink">{headline}</strong> {team} {us} – {them} {rival}</>}
      </p>
      {sent && !sent.changed && same && <p className="text-center text-xs text-muted">Ese marcador ya se había notificado; no se reenvió.</p>}
      <ErrorAlert error={notify.error} />
    </div>
  )
}

/** Marcador de nuestro equipo: solo lectura, se calcula con los goles de los jugadores. */
function ScoreAuto({ label, value, name }: { label: string; value: number; name?: string }) {
  return (
    <div className="flex flex-col items-center">
      <span className="caps mb-2 max-w-36 truncate">{label}</span>
      <output aria-label={name ?? `Marcador de ${label}`} aria-live="polite" className="num grid h-16 min-w-14 place-items-center text-6xl sm:min-w-20">{value}</output>
    </div>
  )
}

/** Marcador del rival: solo con − y + (no se escribe: cada gol del rival suma el gol en contra del portero). */
function ScoreInput({ label, value, onStep, primary = false, prefix }: { label: string; value: number; onStep: (d: 1 | -1) => void; primary?: boolean; prefix?: string }) {
  const locked = useContext(ScoringLocked)
  const id = `score-${prefix ?? ''}${label}`
  const aria = prefix ? `${prefix} de ${label}` : label
  return (
    <div className="flex flex-col items-center">
      <span id={id} className="caps mb-2 max-w-36 truncate">{label}</span>
      <div className="flex items-center gap-2 sm:gap-3">
        <RoundButton kind="minus" label={`Restar a ${aria}`} disabled={locked || value <= 0} onClick={() => onStep(-1)} size="lg" />
        <output aria-labelledby={id} aria-label={`${aria}: ${value}`} aria-live="polite"
          className="num grid h-16 w-14 place-items-center text-center text-6xl sm:w-20">{value}</output>
        <RoundButton kind="plus" label={`Sumar a ${aria}`} filled={primary} disabled={locked} onClick={() => onStep(1)} size="lg" />
      </div>
    </div>
  )
}

/** Botón redondo − / + del diseño: − con borde; + relleno con el color del colegio (o con borde). */
function RoundButton({ kind, label, onClick, disabled, filled = true, size = 'md' }: { kind: 'plus' | 'minus'; label: string; onClick: () => void; disabled?: boolean; filled?: boolean; size?: 'md' | 'lg' }) {
  const dim = size === 'lg' ? 'size-11' : 'size-8'
  const Icon = kind === 'plus' ? Plus : Minus
  const look = kind === 'plus' && filled ? 'bg-org text-on-org hover:brightness-110' : 'border border-line bg-surface text-ink hover:bg-black/5'
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick}
      className={`grid ${dim} shrink-0 place-items-center rounded-full disabled:opacity-35 ${look}`}>
      <Icon className={size === 'lg' ? 'size-5' : 'size-4'} aria-hidden />
    </button>
  )
}

function NumberInput({ label, value, max, onChange }: { label: string; value: number | null; max: number; onChange: (v: number | null) => void }) {
  return (
    <label className="text-sm">
      <span className="label">{label}</span>
      <input type="number" inputMode="numeric" min={0} max={max} className="input" value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Math.min(max, Math.max(0, Number(e.target.value))))} />
    </label>
  )
}

function PlayerSelect({ label, players, value, onChange, empty = '—' }: { label: string; players: RosterEntry[]; value: number | null; onChange: (v: number | null) => void; empty?: string }) {
  return (
    <label className="min-w-0 text-sm">
      <span className="label">{label}</span>
      <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">{empty}</option>
        {players.map((p) => <option key={p.id} value={p.id}>{p.jersey_number !== null ? `#${p.jersey_number} ` : ''}{p.full_name}</option>)}
      </select>
    </label>
  )
}

/** Estadística: − número + (diseño). Las etiquetas accesibles se mantienen ("Agregar Gol a Ana López"). */
/** Tarjetas a color: amarilla y roja. */
const CARD_COLOR: Record<string, 'yellow' | 'red'> = { yellow_card: 'yellow', red_card: 'red' }

function CardIcon({ color, className = '' }: { color: 'yellow' | 'red'; className?: string }) {
  return <span aria-hidden className={`inline-block h-4 w-3 shrink-0 -rotate-6 rounded-[2px] align-[-2px] shadow-sm ring-1 ring-black/10 ${color === 'yellow' ? 'bg-yellow-400' : 'bg-red-600'} ${className}`} />
}

function StatStepper({ label, player, value, onMinus, onPlus, hideLabel = false, card }: { label: string; player: string; value: number; onMinus: () => void; onPlus: () => void; hideLabel?: boolean; card?: 'yellow' | 'red' }) {
  const locked = useContext(ScoringLocked)
  // Con tarjeta marcada, el número se resalta en amarillo o rojo.
  const tone = card && value > 0 ? (card === 'yellow' ? 'rounded-md bg-yellow-400 text-black' : 'rounded-md bg-red-600 text-white') : ''
  return (
    <div className="flex items-center justify-center gap-1.5">
      {!hideLabel && <span className="mr-0.5 flex items-center gap-1 text-xs font-semibold text-muted">{card && <CardIcon color={card} />}{label}</span>}
      <RoundButton kind="minus" label={`Quitar ${label} a ${player}`} disabled={locked || !value} onClick={onMinus} />
      <span className={`num w-7 text-center text-xl ${tone}`} aria-live="polite">{value}</span>
      <RoundButton kind="plus" label={`Agregar ${label} a ${player}`} disabled={locked} onClick={onPlus} />
    </div>
  )
}

