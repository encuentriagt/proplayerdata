<?php

namespace App\Http\Controllers\Pc;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\Player;
use App\Models\PlayerReport;
use App\Models\Team;
use App\Models\TeamPlayer;
use App\Services\NotificationService;
use App\Support\ApiError;
use App\Support\Audit;
use App\Support\OrgAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Reportes PDF (semanal o de temporada). Por jugador, o por equipo (el mismo PDF para cada jugador activo).
 * Al publicarse, los padres reciben el aviso "report". El PDF se sirve solo con URL firmada de 15 min.
 */
class ReportController extends Controller
{
    public function __construct(private NotificationService $notifications) {}

    public function index(Organization $organization, Player $player, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canViewPlayer($player));

        return response()->json(['data' => PlayerReport::where('player_id', $player->id)->orderByDesc('period_end')->orderByDesc('id')->get()->map->payload()->values()]);
    }

    public function storeForPlayer(Request $request, Organization $organization, Player $player, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canViewPlayer($player));
        $data = $this->validated($request);
        $teamId = $data['team_id'] ?? null;
        if ($teamId && ! TeamPlayer::where('team_id', $teamId)->where('player_id', $player->id)->exists()) {
            return ApiError::response('validation_failed', 'El jugador no está en ese equipo.', 422, ['fields' => ['team_id' => ['Equipo no válido.']]]);
        }
        if ($bad = $this->checkPdf($request->file('file'))) {
            return $bad;
        }
        $reports = $this->create($organization, [$player->id], $teamId, $data, $request->file('file'), $access);

        return response()->json(['data' => $reports->first()->payload()], 201);
    }

    public function storeForTeam(Request $request, Organization $organization, Team $team, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnTeam($team));
        $data = $this->validated($request);
        if ($bad = $this->checkPdf($request->file('file'))) {
            return $bad;
        }
        $players = TeamPlayer::where('team_id', $team->id)->where('active', true)->pluck('player_id')->all();
        if (! $players) {
            return ApiError::response('validation_failed', 'El equipo no tiene jugadores activos.', 422);
        }
        $reports = $this->create($organization, $players, $team->id, $data, $request->file('file'), $access);

        return response()->json(['data' => ['count' => $reports->count(), 'batch_id' => $reports->first()->batch_id]], 201);
    }

    public function destroy(Organization $organization, int $id, OrgAccess $access): JsonResponse
    {
        $report = PlayerReport::where('organization_id', $organization->id)->findOrFail($id);
        $access->authorize($access->canViewPlayer($report->player));
        $path = $report->path;
        $report->delete();
        if (! PlayerReport::where('path', $path)->exists()) {
            Storage::disk('local')->delete($path);
        }
        Audit::log('report.deleted', $report, [], $organization->id);

        return response()->json(['data' => ['ok' => true]]);
    }

    private function validated(Request $request): array
    {
        return $request->validate([
            'file' => ['required', 'file', 'mimes:pdf', 'mimetypes:application/pdf', 'max:10240'],
            'type' => ['required', Rule::in(['weekly', 'season'])],
            'title' => ['required', 'string', 'min:2', 'max:150'],
            'period_start' => ['required', 'date'],
            'period_end' => ['required', 'date', 'after_or_equal:period_start'],
            'team_id' => ['nullable', 'integer'],
        ]);
    }

    /** Además del tipo declarado, el archivo debe empezar como un PDF real. */
    private function checkPdf(UploadedFile $file): ?JsonResponse
    {
        $h = fopen($file->getRealPath(), 'rb');
        $magic = $h ? fread($h, 5) : '';
        if ($h) {
            fclose($h);
        }

        return $magic === '%PDF-' ? null : ApiError::response('validation_failed', 'El archivo no es un PDF válido.', 422, ['fields' => ['file' => ['No es un PDF.']]]);
    }

    private function create(Organization $organization, array $playerIds, ?int $teamId, array $data, UploadedFile $file, OrgAccess $access)
    {
        $path = $file->storeAs("reports/{$organization->id}", Str::uuid().'.pdf', 'local');
        $batch = count($playerIds) > 1 ? (string) Str::uuid() : null;
        $reports = DB::transaction(fn () => collect($playerIds)->map(fn ($pid) => PlayerReport::create([
            'organization_id' => $organization->id, 'player_id' => $pid, 'team_id' => $teamId, 'type' => $data['type'],
            'title' => trim($data['title']), 'period_start' => $data['period_start'], 'period_end' => $data['period_end'],
            'path' => $path, 'size' => $file->getSize(), 'batch_id' => $batch, 'uploaded_by' => $access->user->id,
        ])));
        foreach ($reports as $r) {
            $guardians = DB::table('guardian_players')->join('users', 'users.id', '=', 'guardian_players.user_id')
                ->where('guardian_players.player_id', $r->player_id)->where('users.status', 'active')->pluck('users.id')->all();
            $name = Player::find($r->player_id)?->first_name;
            $this->notifications->notify($guardians, 'report', "report:{$r->id}", "Nuevo reporte: {$name}",
                "{$organization->name}: {$r->title} ({$r->period_start->format('d/m')} – {$r->period_end->format('d/m/Y')}).",
                ['report_id' => $r->id, 'team_id' => $teamId, 'type' => $r->type], $organization->id, $r->player_id);
        }
        Audit::log('report.created', $reports->first(), ['players' => count($playerIds), 'type' => $data['type']], $organization->id);

        return $reports;
    }
}
