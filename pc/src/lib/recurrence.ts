import { addDays, addMonths, format, getISODay, parseISO } from 'date-fns'
import { es } from 'date-fns/locale'

/** Días de la semana en formato ISO: 1 = lunes … 7 = domingo. */
export const WEEKDAYS = [
  { iso: 1, short: 'L', name: 'lunes' },
  { iso: 2, short: 'M', name: 'martes' },
  { iso: 3, short: 'M', name: 'miércoles' },
  { iso: 4, short: 'J', name: 'jueves' },
  { iso: 5, short: 'V', name: 'viernes' },
  { iso: 6, short: 'S', name: 'sábado' },
  { iso: 7, short: 'D', name: 'domingo' },
] as const

/** Máximo de entrenos por serie (la API debe validar lo mismo). */
export const MAX_SERIES = 200

/** Atajos para la fecha final de la serie: N meses después del inicio ("yyyy-MM-dd"). */
export function monthsLater(from: string, months: number): string {
  return format(addMonths(parseISO(from), months), 'yyyy-MM-dd')
}

/** Todas las fechas entre `from` y `until` (inclusive) que caen en los días elegidos. */
export function seriesDates(from: string, until: string | null, weekdays: number[]): string[] {
  if (!from || !until || !weekdays.length || until < from) return []
  const out: string[] = []
  for (let d = parseISO(from); format(d, 'yyyy-MM-dd') <= until; d = addDays(d, 1)) {
    if (weekdays.includes(getISODay(d))) out.push(format(d, 'yyyy-MM-dd'))
    if (out.length > MAX_SERIES) break
  }
  return out
}

/** [1, 3] → "lunes y miércoles" */
export function weekdaysText(weekdays: number[]): string {
  const names = WEEKDAYS.filter((w) => weekdays.includes(w.iso)).map((w) => w.name)
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}

/**
 * Texto del aviso que recibirán los padres al programar entrenos (sin nombres de jugadores).
 * Un solo aviso por creación (uno o toda la serie), kind `trainings`; los entrenos son solo informativos.
 * La API arma el push real; la PC lo muestra en la confirmación para que el coach sepa qué se enviará.
 */
export function trainingNoticeText(opts: { team: string; dates: string[]; weekdays?: number[]; time: string; open?: boolean }): string {
  const { team, dates, weekdays, time, open } = opts
  // Entreno abierto (v1.41): «Se programó un entreno (Todos los jugadores): …»
  const of = open ? ` (${team})` : ` de ${team}`
  const [h, m] = time.split(':').map(Number)
  const hora = `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`
  const d = (iso: string) => format(parseISO(iso), "d 'de' MMMM", { locale: es })
  if (dates.length <= 1) return `Se programó un entreno${of}: ${format(parseISO(dates[0]), "EEEE d 'de' MMMM", { locale: es })}, ${hora} Revise el calendario.`
  return `Se programaron ${dates.length} entrenos${of}: ${weekdaysText(weekdays ?? [])}, ${hora}, del ${d(dates[0])} al ${d(dates[dates.length - 1])}. Revise el calendario.`
}
