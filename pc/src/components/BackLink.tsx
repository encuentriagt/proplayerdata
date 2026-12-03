import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'

const SECTION: Record<string, string> = {
  calendario: 'Calendario', partidos: 'Partidos', entrenos: 'Entrenos', equipos: 'Equipos', jugadores: 'Jugadores', eventos: 'Calendario', admin: 'Administración',
}

/**
 * Enlace para regresar, arriba de cada pantalla (en Inicio no aparece).
 * - Secciones (Partidos, Equipos…): "← Inicio".
 * - Detalles (un partido, un equipo, un jugador, un formulario): "← Volver" a la pantalla anterior;
 *   si se entró directo por enlace, a la lista de esa sección.
 */
export function BackLink() {
  const { slug = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const parts = location.pathname.split('/').filter(Boolean).slice(1) // sin el slug
  if (parts.length === 0) return null

  const cls = 'print:hidden mb-2 -ml-1 inline-flex min-h-11 items-center gap-1 rounded-[10px] pr-3 font-semibold text-org-accent hover:underline'
  const isSection = parts.length === 1 || parts[0] === 'admin'
  // Posiciones se abre desde Equipos: vuelve allí.
  if (parts[0] === 'posiciones') {
    return <Link to={`/${slug}/equipos`} className={cls}><ChevronLeft className="size-5" aria-hidden /> Equipos</Link>
  }
  if (isSection) {
    return <Link to={`/${slug}`} className={cls}><ChevronLeft className="size-5" aria-hidden /> Inicio</Link>
  }

  // Formulario de partido o entreno: vuelve a su lista; otro evento, al calendario.
  const tipo = new URLSearchParams(location.search).get('tipo')
  const eventList = tipo === 'match' ? 'partidos' : tipo === 'training' ? 'entrenos' : 'calendario'
  const fallback = parts[0] === 'eventos' ? `/${slug}/${eventList}` : `/${slug}/${parts[0]}`
  // location.key === 'default' significa que es la primera pantalla de la pestaña (no hay a dónde volver).
  const canGoBack = location.key !== 'default'
  return (
    <button type="button" className={cls} onClick={() => (canGoBack ? navigate(-1) : navigate(fallback))}>
      <ChevronLeft className="size-5" aria-hidden /> {canGoBack ? 'Volver' : parts[0] === 'eventos' ? SECTION[eventList] : SECTION[parts[0]] ?? 'Volver'}
    </button>
  )
}
