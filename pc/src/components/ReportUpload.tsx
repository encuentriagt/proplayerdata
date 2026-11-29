import { useRef, useState, type FormEvent } from 'react'
import { FileText, Upload } from 'lucide-react'
import { addDays, startOfWeek } from 'date-fns'
import { nowGt, ymd } from '../lib/dates'
import { usePcMutation } from '../lib/queries'
import type { ReportType } from '../lib/types'
import { Modal } from './Modal'
import { Alert, ErrorAlert, SelectField, TextField, fieldError } from './ui'

export const REPORT_TYPE: Record<ReportType, string> = { weekly: 'Semanal', season: 'De temporada' }
export const MAX_REPORT_BYTES = 10 * 1024 * 1024

/** Tamaño legible: "850 KB", "2.4 MB". */
export function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function thisWeek(): { start: string; end: string } {
  const monday = startOfWeek(nowGt(), { weekStartsOn: 1 })
  return { start: ymd(monday), end: ymd(addDays(monday, 6)) }
}

type Target =
  | { kind: 'player'; id: number; name: string; teams: { id: number; name: string }[] }
  | { kind: 'team'; id: number; name: string }

/** Subir un reporte PDF a un jugador o a todo un equipo (el mismo PDF a cada jugador activo). */
export function ReportUploadDialog({ target, onClose, onDone }: { target: Target; onClose: () => void; onDone?: (count: number) => void }) {
  const week = thisWeek()
  const fileInput = useRef<HTMLInputElement>(null)
  const [type, setType] = useState<ReportType>('weekly')
  const [title, setTitle] = useState('')
  const [start, setStart] = useState(week.start)
  const [end, setEnd] = useState(week.end)
  const [teamId, setTeamId] = useState(target.kind === 'player' && target.teams.length === 1 ? String(target.teams[0].id) : '')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string>()

  const path = target.kind === 'player' ? `players/${target.id}/reports` : `teams/${target.id}/reports`
  const upload = usePcMutation<void, { count?: number }>({
    method: 'POST', path, idempotent: true,
    body: () => {
      const fd = new FormData()
      fd.append('file', file!, file!.name)
      fd.append('type', type)
      fd.append('title', title.trim())
      fd.append('period_start', start)
      fd.append('period_end', end)
      if (target.kind === 'player' && teamId) fd.append('team_id', teamId)
      return fd
    },
    invalidate: [['reports']],
    onSuccess: (r) => { onDone?.(r?.count ?? 1); onClose() },
  })

  const pick = (f?: File) => {
    setError(undefined)
    if (!f) return
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    if (!isPdf) { setFile(null); return setError('El archivo debe ser un PDF.') }
    if (f.size > MAX_REPORT_BYTES) { setFile(null); return setError(`El PDF pesa ${fileSize(f.size)}; el máximo es 10 MB.`) }
    setFile(f)
    if (!title.trim()) setTitle(f.name.replace(/\.pdf$/i, ''))
  }

  const changeType = (t: ReportType) => {
    setType(t)
    if (t === 'weekly') { setStart(week.start); setEnd(week.end) }
  }

  const invalidDates = !!start && !!end && end < start
  const ready = !!file && !!title.trim() && !!start && !!end && !invalidDates
  const submit = (e: FormEvent) => { e.preventDefault(); if (ready && !upload.isPending) upload.mutate() }

  return (
    <Modal title={target.kind === 'player' ? `Subir reporte de ${target.name}` : `Subir reporte a ${target.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        {target.kind === 'team' && (
          <Alert tone="info">El mismo PDF se guarda en la ficha de cada jugador activo del equipo y se avisa a sus padres en la App.</Alert>
        )}
        <div>
          <span className="label">Archivo PDF</span>
          <input ref={fileInput} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Elegir PDF"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
          <button type="button" onClick={() => fileInput.current?.click()}
            className="flex w-full items-center gap-3 rounded-[12px] border-2 border-dashed border-line bg-paper p-3 text-left hover:border-black/30">
            {file ? <FileText className="size-6 shrink-0 text-org" aria-hidden /> : <Upload className="size-6 shrink-0 text-muted" aria-hidden />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{file ? file.name : 'Elegir PDF'}</span>
              <span className="text-xs text-muted">{file ? fileSize(file.size) : 'Máximo 10 MB'}</span>
            </span>
          </button>
          {(error || fieldError(upload.error, 'file')) && <p className="mt-1 text-sm text-red-700">{error ?? fieldError(upload.error, 'file')}</p>}
        </div>
        <SelectField label="Tipo de reporte" value={type} onChange={(e) => changeType(e.target.value as ReportType)} error={fieldError(upload.error, 'type')}>
          <option value="weekly">{REPORT_TYPE.weekly}</option>
          <option value="season">{REPORT_TYPE.season}</option>
        </SelectField>
        <TextField label="Título" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} required
          placeholder={type === 'weekly' ? 'Ej.: Reporte semana 48' : 'Ej.: Reporte de temporada 2026'} error={fieldError(upload.error, 'title')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Desde" type="date" value={start} onChange={(e) => setStart(e.target.value)} required error={fieldError(upload.error, 'period_start')} />
          <TextField label="Hasta" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} required
            error={invalidDates ? 'Debe ser igual o posterior a «Desde».' : fieldError(upload.error, 'period_end')} />
        </div>
        {target.kind === 'player' && target.teams.length > 0 && (
          <SelectField label="Equipo" value={teamId} onChange={(e) => setTeamId(e.target.value)} error={fieldError(upload.error, 'team_id')}>
            <option value="">Sin equipo</option>
            {target.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SelectField>
        )}
        {upload.error != null && !fieldError(upload.error, 'file') && <ErrorAlert error={upload.error} />}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={!ready || upload.isPending}>{upload.isPending ? 'Subiendo…' : 'Subir reporte'}</button>
        </div>
      </form>
    </Modal>
  )
}
