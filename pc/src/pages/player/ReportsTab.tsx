import { useState } from 'react'
import { ExternalLink, FileText, Trash2, Upload } from 'lucide-react'
import { fmt } from '../../lib/dates'
import { usePcMutation, usePlayerReports } from '../../lib/queries'
import type { PlayerDetail, PlayerReport } from '../../lib/types'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { REPORT_TYPE, ReportUploadDialog, fileSize } from '../../components/ReportUpload'
import { Alert, Empty, ErrorAlert, Spinner } from '../../components/ui'

const day = (d: string) => fmt(`${d}T12:00:00-06:00`, "d 'de' MMM yyyy")

/** Reportes PDF del jugador: los que se subieron a él o a su equipo. Los padres los ven en la App. */
export function ReportsTab({ player }: { player: PlayerDetail }) {
  const reports = usePlayerReports(player.id)
  const [uploading, setUploading] = useState(false)
  const [done, setDone] = useState(false)
  const [deleting, setDeleting] = useState<PlayerReport | null>(null)
  const remove = usePcMutation<number>({
    method: 'DELETE', path: (id) => `reports/${id}`, body: () => undefined,
    invalidate: [['reports']], onSuccess: () => setDeleting(null),
  })

  return (
    <section aria-labelledby="reports-h" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="reports-h" className="title text-2xl">Reportes</h2>
        <button className="btn-primary" onClick={() => { setDone(false); setUploading(true) }}><Upload className="size-5" aria-hidden /> Subir reporte</button>
      </div>
      {done && <Alert tone="success">Reporte subido. Se avisó a los padres en la App.</Alert>}
      {reports.isLoading ? <Spinner /> : reports.isError ? <ErrorAlert error={reports.error} /> : !reports.data?.length ? (
        <Empty>Aún no hay reportes. Suba un PDF semanal o de temporada; los padres lo verán en la App.</Empty>
      ) : (
        <ul className="card divide-y divide-black/5">
          {reports.data.map((r) => (
            <li key={r.id} className="flex items-center gap-3 p-3">
              <FileText className="size-7 shrink-0 text-org" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{r.title}</p>
                <p className="text-xs text-muted">
                  <span className="chip mr-1.5 bg-paper px-2 py-0.5 text-[11px] text-ink">{REPORT_TYPE[r.type]}</span>
                  {day(r.period.start)} – {day(r.period.end)}
                  {r.team && ` · ${r.team.name}`} · {fileSize(r.size)} · subido el {fmt(r.created_at, "d 'de' MMM")}
                </p>
              </div>
              <a href={r.url} target="_blank" rel="noreferrer" className="btn-secondary min-h-9 text-sm" aria-label={`Ver ${r.title}`}>
                <ExternalLink className="size-4" aria-hidden /> <span className="hidden sm:inline">Ver</span>
              </a>
              <button className="btn-ghost min-h-9 text-sm text-red-700" aria-label={`Borrar ${r.title}`} onClick={() => setDeleting(r)}>
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {uploading && (
        <ReportUploadDialog
          target={{ kind: 'player', id: player.id, name: player.first_name, teams: player.teams.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name })) }}
          onClose={() => setUploading(false)} onDone={() => setDone(true)} />
      )}
      <ConfirmDialog open={!!deleting} title={`¿Borrar «${deleting?.title ?? ''}»?`} confirmLabel="Borrar" danger busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)} onCancel={() => setDeleting(null)}>
        Se quita de la ficha de {player.first_name} y los padres ya no lo verán en la App.
        <ErrorAlert error={remove.error} />
      </ConfirmDialog>
    </section>
  )
}
