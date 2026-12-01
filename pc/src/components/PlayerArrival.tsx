import { Bus, Car, CircleCheck, CircleHelp, CircleX, Footprints, LogIn, LogOut, Users, type LucideIcon } from 'lucide-react'
import type { GuardianResponse, TransportMode } from '../lib/types'

export const TRANSPORT: Record<TransportMode, { label: string; Icon: LucideIcon }> = {
  family: { label: 'con su familia', Icon: Car },
  bus: { label: 'en el bus del colegio', Icon: Bus },
  carpool: { label: 'con otra familia', Icon: Users },
  own: { label: 'por su cuenta', Icon: Footprints },
}

const RESPONSE: Record<GuardianResponse, { label: string; Icon: LucideIcon; cls: string }> = {
  confirmed: { label: 'El padre confirmó que asiste', Icon: CircleCheck, cls: 'text-ok' },
  declined: { label: 'El padre avisó que no asiste', Icon: CircleX, cls: 'text-err' },
  pending: { label: 'El padre no ha confirmado', Icon: CircleHelp, cls: 'text-muted' },
}

/**
 * Solo íconos (informativo; lo responde el padre en la App y el coach no lo cambia):
 * confirmación del padre, cómo llega y cómo se va. El padre puede no confirmar y aun así el niño llegar.
 */
export function PlayerArrival({ response, arrival, departure }: { response?: GuardianResponse | null; arrival?: TransportMode | null; departure?: TransportMode | null }) {
  if (!response && !arrival && !departure) return null
  const r = response ? RESPONSE[response] : null
  const parts = [r?.label, arrival && `Llega ${TRANSPORT[arrival].label}`, departure && `Se va ${TRANSPORT[departure].label}`].filter(Boolean).join('. ')
  return (
    <span role="img" aria-label={parts} title={parts} className="inline-flex shrink-0 items-center gap-2 text-muted">
      {r && <r.Icon className={`size-5 ${r.cls}`} aria-hidden />}
      {arrival && <Trip In={LogIn} mode={arrival} />}
      {departure && <Trip In={LogOut} mode={departure} />}
    </span>
  )
}

function Trip({ In, mode }: { In: LucideIcon; mode: TransportMode }) {
  const { Icon } = TRANSPORT[mode]
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-paper px-1.5 py-0.5">
      <In className="size-3" aria-hidden />
      <Icon className="size-4 text-ink" aria-hidden />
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
        <span className="inline-flex items-center gap-1"><LogOut className="size-3.5" aria-hidden /> se va</span>
        {Object.values(TRANSPORT).map(({ label, Icon }) => <span key={label} className="inline-flex items-center gap-1"><Icon className="size-3.5" aria-hidden /> {label}</span>)}
      </>}
      <span>· Lo responde el padre en la App; es solo informativo.</span>
    </p>
  )
}
