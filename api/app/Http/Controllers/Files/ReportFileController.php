<?php

namespace App\Http\Controllers\Files;

use App\Http\Controllers\Controller;
use App\Models\PlayerReport;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

/** GET /api/files/reports/{report} — solo con URL firmada vigente (15 min). Se muestra en línea, sin caché compartida. */
class ReportFileController extends Controller
{
    public function __invoke(PlayerReport $report): Response
    {
        if (! Storage::disk('local')->exists($report->path)) {
            abort(404);
        }

        return Storage::disk('local')->response($report->path, 'reporte.pdf', [
            'Content-Type' => 'application/pdf',
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Disposition' => 'inline; filename="reporte.pdf"',
        ]);
    }
}
