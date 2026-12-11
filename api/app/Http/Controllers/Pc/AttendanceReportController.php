<?php

namespace App\Http\Controllers\Pc;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\Event;
use App\Models\EventCallup;
use App\Models\Organization;
use App\Models\Team;
use App\Models\TeamStaff;
use App\Models\User;
use App\Support\ApiError;
use App\Support\OrgAccess;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Reporte para el admin (y el director en su alcance): en cuántas actividades ya jugadas cada coach
 * registró la asistencia de los convocados, cuántas faltan y cuáles.
 */
class AttendanceReportController extends Controller
{
    public function __invoke(Request $request, Organization $organization, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->isAdmin() || $access->isDirector());
        $data = $request->validate([
            'from' => ['required', 'date'], 'to' => ['required', 'date', 'after_or_equal:from'],
            'type' => ['nullable', Rule::in(['match', 'training'])],
            'sport_id' => ['nullable', 'integer'],
        ]);
        $from = CarbonImmutable::parse($data['from'])->startOfDay();
        $to = CarbonImmutable::parse($data['to'])->endOfDay();
        if ($from->diffInDays($to) > 400) {
            return ApiError::response('range_too_large', 'El rango máximo es de 400 días.', 422);
        }

        $teams = Team::whereIn('id', $access->teamIds() ?: [0])
            ->when($data['sport_id'] ?? null, fn ($q, $s) => $q->where('sport_id', $s))
            ->get(['id', 'name'])->keyBy('id');
        // Entrenos abiertos (sin equipo): sin filtro de deporte; el coach es quien lo creó.
        $events = Event::with('team:id,name')->where(fn ($q) => $q->whereIn('team_id', $teams->keys()->all() ?: [0])
            ->when(empty($data['sport_id']), fn ($w) => $w->orWhere(fn ($o) => $access->scopeOpenEvents($o))))
            ->published()->where('status', '!=', 'cancelled')
            ->whereNotNull('starts_at')->whereBetween('starts_at', [$from, min($to, CarbonImmutable::now())])
            ->when($data['type'] ?? null, fn ($q, $t) => $q->where('type', $t), fn ($q) => $q->whereIn('type', ['match', 'training']))
            ->orderBy('starts_at')->get();
        $ids = $events->pluck('id')->all() ?: [0];

        $called = EventCallup::whereIn('event_id', $ids)->called()->get(['event_id', 'player_id'])->groupBy('event_id');
        $marked = Attendance::whereIn('event_id', $ids)->get(['event_id', 'player_id'])->groupBy('event_id');
        // Entrenos: ya no llevan asistencia; cuentan como hechos cuando el coach guardó la ficha (≥1 evaluación).
        $rated = \Illuminate\Support\Facades\DB::table('match_player_ratings')->whereIn('event_id', $ids)->pluck('event_id')->countBy()->all();

        // Coach de cada equipo: los head_coach; si no hay, los asistentes.
        $staff = TeamStaff::whereIn('team_id', $teams->keys()->all() ?: [0])->get(['team_id', 'user_id', 'role'])->groupBy('team_id')
            ->map(function ($rows) {
                $head = $rows->where('role', 'head_coach');

                return ($head->isNotEmpty() ? $head : $rows)->pluck('user_id')->map(fn ($i) => (int) $i)->unique()->values()->all();
            });

        $rows = [];
        $byCoach = [];
        $totals = ['events' => 0, 'done' => 0, 'partial' => 0, 'missing' => 0];
        foreach ($events as $e) {
            $calledIds = ($called->get($e->id) ?? collect())->pluck('player_id')->map(fn ($i) => (int) $i)->all();
            if ($e->type === 'training') {
                // Hecho = ficha guardada (≥1 evaluación). Sin «parcial».
                $m = (int) ($rated[$e->id] ?? 0);
                $status = $m > 0 ? 'done' : 'missing';
            } else {
                $markedIds = ($marked->get($e->id) ?? collect())->pluck('player_id')->map(fn ($i) => (int) $i)->all();
                $m = count(array_intersect($calledIds, $markedIds));
                $status = ! $calledIds || $m === count($calledIds) ? 'done' : ($m > 0 ? 'partial' : 'missing');
            }
            $coachIds = $e->isOpen() ? array_filter([(int) $e->created_by]) : $staff->get($e->team_id, []);
            $group = $e->isOpen() ? ['id' => null, 'name' => $e->groupName()] : ['id' => $e->team_id, 'name' => $teams[$e->team_id]->name];

            $totals['events']++;
            $totals[$status]++;
            foreach ($coachIds as $uid) {
                $c = $byCoach[$uid] ??= ['user_id' => $uid, 'teams' => [], 'events' => 0, 'done' => 0, 'partial' => 0, 'missing' => 0];
                $c['events']++;
                $c[$status]++;
                if (! $e->isOpen()) {
                    $c['teams'][$e->team_id] = $group;
                }
                $byCoach[$uid] = $c;
            }
            $rows[] = [
                'id' => $e->id, 'type' => $e->type, 'starts_at' => $e->starts_at?->toIso8601String(),
                'display_title' => $e->displayTitle(), 'team' => $group, 'audience' => $e->audience ?? 'team',
                'coach_ids' => $coachIds, 'called' => count($calledIds), 'marked' => $m, 'status' => $status,
            ];
        }

        $pct = fn (array $x) => $x['events'] ? (int) round($x['done'] / $x['events'] * 100) : 100;
        $names = User::whereIn('id', array_keys($byCoach) ?: [0])->pluck('name', 'id');
        $coaches = collect($byCoach)->map(fn ($c) => ['user_id' => $c['user_id'], 'name' => $names[$c['user_id']] ?? null,
            'teams' => array_values($c['teams'])] + array_intersect_key($c, $totals) + ['percent' => $pct($c)])
            ->sortBy([['percent', 'asc'], ['name', 'asc']])->values();

        return response()->json(['data' => [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'totals' => $totals + ['percent' => $pct($totals)],
            'coaches' => $coaches,
            'events' => $rows,
        ]]);
    }
}
