import { useEffect, useRef, useState } from 'react'
import { Bus, Car, CircleAlert, CircleCheck, CircleHelp, CircleX, type LucideIcon } from 'lucide-react'
import type { GuardianResponse, TransportMode } from '../lib/types'

/** Bus y carro con los colores de la App; «Otro», exclamación amarilla (pedido del dueño). */
const TRANSPORT: Record<TransportMode, { label: string; Icon: LucideIcon; cls: string }> = {
  bus: { label: 'en bus', Icon: Bus, cls: 'text-ppd-star' },
  car: { label: 'en carro', Icon: Car, cls: 'text-ppd-cyan' },
  other: { label: 'otro', Icon: CircleAlert, cls: 'text-amber-500' },
}

const RESPONSE: Record<GuardianResponse, { label: string; Icon: LucideIcon; cls: string }> = {
  confirmed: { label: 'El padre confirmó que asiste', Icon: CircleCheck, cls: 'text-ok' },
  declined: { label: 'El padre avisó que no asiste', Icon: CircleX, cls: 'text-err' },
  pending: { label: 'El padre no ha confirmado', Icon: CircleHelp, cls: 'text-muted' },
}

export interface Trip { mode?: TransportMode | null; other?: string | null }

/** «Se seleccionó ida en bus» · «Se seleccionó regreso en carro» · con «Otro», lo que escribió el padre. */
export function tripMessage(dir: 'ida' | 'regreso', t: Trip): string | null {
  if (!t.mode) return null
  if (t.mode === 'other') return `${dir === 'ida' ? 'Ida' : 'Regreso'}: ${t.other?.trim() || 'otro (sin detalle)'}`
  return `Se seleccionó ${dir} ${TRANSPORT[t.mode].label}`
}

/**
 * Solo íconos junto al nombre (informativo; lo responde el padre en la App y el coach no lo cambia):
 * confirmación, ida y regreso. Al tocar un ícono aparece el mensaje.
 */
export function PlayerArrival({ name, response, to, from }: { name: string; response?: GuardianResponse | null; to?: Trip; from?: Trip }) {
  const [open, setOpen] = useState<number | null>(null)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (open === null) return
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(null) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [open])

  const r = response ? RESPONSE[response] : null
  const items = [
    r && { Icon: r.Icon, cls: r.cls, msg: r.label },
    to?.mode && { Icon: TRANSPORT[to.mode].Icon, cls: TRANSPORT[to.mode].cls, msg: tripMessage('ida', to)! },
    from?.mode && { Icon: TRANSPORT[from.mode].Icon, cls: TRANSPORT[from.mode].cls, msg: tripMessage('regreso', from)! },
  ].filter(Boolean) as { Icon: LucideIcon; cls: string; msg: string }[]
  if (!items.length) return null

  return (
    <span ref={box} className="relative inline-flex shrink-0 items-center gap-1" role="group" aria-label={`Respuesta del padre de ${name}`}>
      {items.map(({ Icon, cls, msg }, i) => (
        <button key={i} type="button" aria-label={msg} aria-expanded={open === i} title={msg}
          onClick={() => setOpen(open === i ? null : i)}
          className="grid size-7 place-items-center rounded-full hover:bg-black/5 focus-visible:outline-2">
          <Icon className={`size-5 ${cls}`} aria-hidden />
        </button>
      ))}
      {open !== null && items[open] && (
        <span role="status" className="absolute top-full left-0 z-30 mt-1 w-max max-w-64 rounded-[10px] bg-ink px-3 py-2 text-xs font-semibold text-white shadow-lg">
          {items[open].msg}
        </span>
      )}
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
        <span className="inline-flex items-center gap-1"><Bus className="size-3.5 text-ppd-star" aria-hidden /> bus</span>
        <span className="inline-flex items-center gap-1"><Car className="size-3.5 text-ppd-cyan" aria-hidden /> carro</span>
        <span className="inline-flex items-center gap-1"><CircleAlert className="size-3.5 text-amber-500" aria-hidden /> otro</span>
        <span>· primero la ida, luego el regreso; toque un ícono para ver el detalle</span>
      </>}
      <span>· Lo responde el padre en la App; es solo informativo.</span>
    </p>
  )
}
