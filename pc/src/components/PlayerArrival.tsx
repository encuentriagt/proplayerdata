import { Bus, Car, CircleCheck, CircleHelp, CircleX, LogIn, LogOut, MapPin, type LucideIcon } from 'lucide-react'
import type { GuardianResponse, TransportMode } from '../lib/types'

/** Mismos íconos y colores que la App: Bus oro, Carro cian, Otro verde (v1.25). */
export const TRANSPORT: Record<TransportMode, { label: string; Icon: LucideIcon; cls: string }> = {
  bus: { label: 'en bus', Icon: Bus, cls: 'text-ppd-star' },
  car: { label: 'en carro', Icon: Car, cls: 'text-ppd-cyan' },
  other: { label: 'otro', Icon: MapPin, cls: 'text-ppd-green' },
}

const RESPONSE: Record<GuardianResponse, { label: string; Icon: LucideIcon; cls: string }> = {
  confirmed: { label: 'El padre confirmó que asiste', Icon: CircleCheck, cls: 'text-ok' },
  declined: { label: 'El padre avisó que no asiste', Icon: CircleX, cls: 'text-err' },
  pending: { label: 'El padre no ha confirmado', Icon: CircleHelp, cls: 'text-muted' },
}

export interface Trip { mode?: TransportMode | null; other?: string | null }

/** «en bus», «en carro» o el texto del padre con «Otro» («Con la abuela»). */
function tripText(t: Trip): string | null {
  if (!t.mode) return null
  return t.mode === 'other' ? (t.other?.trim() || 'Otro') : TRANSPORT[t.mode].label
}

/**
 * Solo íconos (informativo; lo responde el padre en la App y el coach no lo cambia):
 * confirmación del padre, cómo va y cómo regresa. El padre puede no confirmar y aun así el niño llegar.
 */
export function PlayerArrival({ response, to, from }: { response?: GuardianResponse | null; to?: Trip; from?: Trip }) {
  const toText = to ? tripText(to) : null
  const fromText = from ? tripText(from) : null
  if (!response && !toText && !fromText) return null
  const r = response ? RESPONSE[response] : null
  const parts = [
    r?.label,
    toText && (to!.mode === 'other' ? `Llega: ${toText}` : `Llega ${toText}`),
    fromText && (from!.mode === 'other' ? `Regresa: ${fromText}` : `Regresa ${fromText}`),
  ].filter(Boolean).join('. ')
  return (
    <span role="img" aria-label={parts} title={parts} className="inline-flex shrink-0 items-center gap-2 text-muted">
      {r && <r.Icon className={`size-5 ${r.cls}`} aria-hidden />}
      {to?.mode && <TripIcon Dir={LogIn} mode={to.mode} />}
      {from?.mode && <TripIcon Dir={LogOut} mode={from.mode} />}
    </span>
  )
}

function TripIcon({ Dir, mode }: { Dir: LucideIcon; mode: TransportMode }) {
  const { Icon, cls } = TRANSPORT[mode]
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-paper px-1.5 py-0.5">
      <Dir className="size-3" aria-hidden />
      <Icon className={`size-4 ${cls}`} aria-hidden />
    </span>
  )
}

/** Leyenda para debajo de la lista. */
export function ArrivalLegend({ transport }: { transport: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      <span className="inline-flex items-center gap-1"><CircleCheck className="size-3.5 text-ok" aria-hidden /> confirmó</span>
      <span className="inline-flex items-center gap-1"><CircleX className="size-3.5 text-err" aria-hidden /> no asiste</span>
      <span className="inline-flex items-center gap-1"><CircleHelp className="size-3.5" aria-hidden /> sin confirmar</span>
      {transport && <>
        <span className="inline-flex items-center gap-1"><LogIn className="size-3.5" aria-hidden /> llega</span>
        <span className="inline-flex items-center gap-1"><LogOut className="size-3.5" aria-hidden /> regresa</span>
        <span className="inline-flex items-center gap-1"><Bus className="size-3.5 text-ppd-star" aria-hidden /> bus</span>
        <span className="inline-flex items-center gap-1"><Car className="size-3.5 text-ppd-cyan" aria-hidden /> carro</span>
        <span className="inline-flex items-center gap-1"><MapPin className="size-3.5 text-ppd-green" aria-hidden /> otro (pase el mouse para ver)</span>
      </>}
      <span>· Lo responde el padre en la App; es solo informativo.</span>
    </p>
  )
}
