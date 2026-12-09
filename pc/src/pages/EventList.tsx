import { useState } from 'react'
import { seasonTitle } from '../lib/seasons'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useQueries } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { es } from 'date-fns/locale'
import { Plus } from 'lucide-react'
import { request } from '../lib/api'
import { capitalize, nowGt, toGt, ymd } from '../lib/dates'
import { pcPath, useOrg } from '../lib/org'
import { useSport } from '../lib/sport'
import { SportSwitcher } from '../components/SportSwitcher'
import { SeasonSwitcher } from '../components/SeasonSwitcher'
import { useSeasonEvents } from '../lib/queries'
import type { PcEvent } from '../lib/types'
import { EventCard } from '../components/EventCard'
import { Alert, Empty, ErrorAlert, PageHeader, Spinner } from '../components/ui'
import { inTeams } from '../lib/openTraining'

type Kind = 'match' | 'training'
type Tab = 'proximos' | 'anteriores'

const TEXT: Record<Kind, { title: string; nuevo: string; ninguno: string; ningunoAntes: string }> = {
  match: { title: 'Partidos', nuevo: 'Nuevo partido', ninguno: 'No hay partidos programados.', ningunoAntes: 'No hay partidos anteriores en este periodo.' },
  training: { title: 'Entrenos', nuevo: 'Nuevo entreno', ninguno: 'No hay entrenos programados.', ningunoAntes: 'No hay entrenos anteriores en este periodo.' },
}

// La API acepta hasta 120 días por llamada, contando el último día completo (hasta las 23:59):
// "hoy + 120" ya se pasa. Se piden bloques de 119 días para quedar dentro del límite.
const WINDOW = 119

/** Lista de partidos o de entrenos (próximos y anteriores) con botón para agregar uno nuevo. */
export function EventList({ type }: { type: Kind }) {
  const { slug } = useOrg()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('ver') === 'anteriores' ? 'anteriores' : 'proximos'
  const teamId = Number(params.get('equipo')) || undefined
  const [blocks, setBlocks] = useState(1)
  const created = (useLocation().state as { created?: number } | null)?.created
  const sport = useSport()
  const t = TEXT[type]

  const set = (k: string, v?: string) => {
    const n = new URLSearchParams(params)
    v ? n.set(k, v) : n.delete(k)
    setParams(n, { replace: true })
    setBlocks(1)
  }

  const today = nowGt()
  const ranges = tab === 'proximos'
    ? [[today, addDays(today, WINDOW)]]
    : Array.from({ length: blocks }, (_, i) => [addDays(today, -WINDOW * (i + 1)), addDays(today, -WINDOW * i - 1)])

  // Entrenos: sin sport_id para que vengan también los abiertos (sin equipo ni deporte, v1.41); se filtra por equipos abajo.
  const sportParam = !sport.selected ? -1 : type === 'training' && !teamId ? undefined : sport.selected.id
  const base = { type, team_id: teamId, sport_id: sportParam }
  const queries = ranges.map(([from, to]) => ({ ...base, from: ymd(from), to: ymd(to) }))
  const results = useQueries({
    queries: queries.map((query) => ({
      queryKey: [slug, 'events', query],
      queryFn: async () => (await request<PcEvent[]>(pcPath(slug, 'events'), { query })).data,
    })),
  })

  // Temporada pasada: todo lo de esa temporada (sus equipos y sus fechas), el más reciente primero.
  const past = sport.pastSeason
  const seasonQ = useSeasonEvents(sport.season, { type, sport_id: sportParam }, teamId ? new Set([teamId]) : sport.teamIds, past)
  const loading = past ? seasonQ.isLoading : results.some((r) => r.isLoading)
  const error = past ? seasonQ.error : results.find((r) => r.isError)?.error
  // Próximos: de hoy en adelante (incluye lo de hoy aunque ya haya pasado la hora). Anteriores: hasta ayer, el más reciente primero.
  const seen = new Set<number>()
  const all = past ? seasonQ.data : results.flatMap((r) => r.data ?? []).filter((e) => inTeams(sport.teamIds, e) && !seen.has(e.id) && seen.add(e.id))
  const list = tab === 'proximos' && !past ? all : [...all].sort((a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))

  // Agrupar por mes para que la lista se lea fácil; los borradores sin fecha, en "Sin fecha" (primero).
  const groups = new Map<string, { title: string; items: PcEvent[] }>()
  list.forEach((e) => {
    const k = e.starts_at ? format(toGt(e.starts_at), 'yyyy-MM') : '0000-sin-fecha'
    const title = e.starts_at ? capitalize(format(toGt(e.starts_at), 'MMMM yyyy', { locale: es })) : 'Sin fecha'
    const g = groups.get(k) ?? { title, items: [] }
    g.items.push(e)
    groups.set(k, g)
  })
  const ordered = [...groups.entries()].sort(([a], [b]) => (tab === 'proximos' && !past ? a.localeCompare(b) : a === '0000-sin-fecha' ? -1 : b.localeCompare(a)))

  const nuevoHref = `/${slug}/eventos/nuevo?tipo=${type}${teamId ? `&equipo=${teamId}` : ''}`

  return (
    <>
      <PageHeader title={t.title} subtitle={past && sport.season ? seasonTitle(sport.season) : undefined} actions={
        <>
          <SeasonSwitcher />
          <SportSwitcher />
          {!past && <Link to={nuevoHref} className="btn-primary"><Plus className="size-5" aria-hidden /> {t.nuevo}</Link>}
        </>
      } />

      {created ? <div className="mb-4"><Alert tone="success">Se crearon {created} entrenos.</Alert></div> : null}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {!past && <div role="tablist" aria-label="Periodo" className="grid w-full grid-cols-2 rounded-[12px] bg-[#e4e2e1] p-1 sm:w-80">
          {([['proximos', 'Próximos'], ['anteriores', 'Anteriores']] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => set('ver', k === 'proximos' ? undefined : k)}
              className={`min-h-10 rounded-[9px] px-4 font-semibold ${tab === k ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>{label}</button>
          ))}
        </div>}
        <select className="input min-h-11 w-full sm:ml-auto sm:w-64" aria-label="Filtrar por equipo" value={teamId ?? ''}
          onChange={(e) => set('equipo', e.target.value || undefined)}>
          <option value="">Todos los equipos</option>
          {sport.teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </div>

      {error ? <ErrorAlert error={error} /> : loading && !all.length ? <Spinner /> : !list.length ? (
        <Empty>
          {past ? `No hay ${t.title.toLowerCase()} en ${sport.season ? seasonTitle(sport.season) : 'esa temporada'}.` : tab === 'proximos' ? t.ninguno : t.ningunoAntes}{' '}
          {tab === 'proximos' && !past && <Link to={nuevoHref} className="font-semibold text-org-accent underline">{t.nuevo}</Link>}
        </Empty>
      ) : (
        <div className="space-y-5">
          {ordered.map(([key, { title, items }]) => (
            <section key={key} aria-label={title}>
              <h2 className="caps mb-2.5">{title}</h2>
              <div className="space-y-3">{items.map((e) => <EventCard key={e.id} ev={e} showType={false} />)}</div>
            </section>
          ))}
        </div>
      )}

      {tab === 'anteriores' && !past && !error && (
        <div className="mt-4 text-center">
          <button className="btn-secondary" disabled={loading} onClick={() => setBlocks((b) => b + 1)}>
            {loading ? 'Cargando…' : 'Ver más antiguos'}
          </button>
        </div>
      )}
    </>
  )
}
