<?php

namespace App\Http\Controllers\Pc;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\Event;
use App\Models\EventCallup;
use App\Models\MatchAction;
use App\Models\MatchLineup;
use App\Models\Organization;
use App\Models\Season;
use App\Models\Team;
use App\Models\TeamPlayer;
use App\Services\EventNotifier;
use App\Services\MatchSheetService;
use App\Support\ApiError;
use App\Support\Audit;
use App\Support\OrgAccess;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Calendario: partidos, entrenamientos y otras actividades; convocatorias, asistencia y ficha del partido. */
class EventController extends Controller
{
    public function __construct(private EventNotifier $notifier) {}

    /** ?from=YYYY-MM-DD&to=YYYY-MM-DD (máx. 120 días) &team_id= &type= */
    public function index(Request $request, Organization $organization, OrgAccess $access): JsonResponse
    {
        $data = $request->validate([
            'from' => ['nullable', 'date'], 'to' => ['nullable', 'date', 'after_or_equal:from'],
            'team_id' => ['nullable', 'integer'], 'type' => ['nullable', Rule::in(['match', 'training', 'other'])],
            'pending_sheet' => ['nullable', 'boolean'],
            'sport_id' => ['nullable', 'integer'],
            'undated_drafts' => ['nullable', 'boolean'],
            'season_id' => ['nullable', 'integer'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $pending = $request->boolean('pending_sheet');
        $seasonId = isset($data['season_id']) ? (int) $data['season_id'] : null;
        if ($seasonId) {
            // Toda la temporada (sin límite de días); fichas pendientes: solo lo ya jugado.
            $from = null;
            $to = $pending ? CarbonImmutable::now() : null;
        } elseif ($pending) {
            // Partidos ya jugados (últimos 120 días), no cancelados y sin resultado publicado.
            $from = CarbonImmutable::now()->subDays(120)->startOfDay();
            $to = CarbonImmutable::now();
        } else {
            $from = CarbonImmutable::parse($data['from'] ?? now()->startOfMonth())->startOfDay();
            $to = CarbonImmutable::parse($data['to'] ?? $from->addDays(41))->endOfDay();
            // Hasta 120 días entre from y to (to completo): p. ej. 2026-01-01 a 2026-05-01.
            if ($from->diffInDays($to->startOfDay()) > 120) {
                return ApiError::response('range_too_large', 'El rango máximo es de 120 días.', 422);
            }
        }

        $teamIds = $access->teamIds();
        if (! empty($data['team_id'])) {
            $access->authorize(in_array((int) $data['team_id'], $teamIds, true));
            $teamIds = [(int) $data['team_id']];
        }
        if (! empty($data['sport_id'])) {
            $teamIds = \App\Models\Team::whereIn('id', $teamIds ?: [0])->where('sport_id', (int) $data['sport_id'])->pluck('id')->all();
        }
        if ($seasonId) {
            $teamIds = Team::whereIn('id', $teamIds ?: [0])->where('season_id', $seasonId)->pluck('id')->all();
        } elseif ($pending) {
            // En Inicio: sin fichas de temporadas anteriores (equipos sin temporada sí cuentan).
            $teamIds = Team::whereIn('id', $teamIds ?: [0])
                ->where(fn ($q) => $q->whereNull('season_id')->orWhereIn('season_id', Season::where('organization_id', $organization->id)->where('is_current', true)->select('id')))
                ->pluck('id')->all();
        }

        // Entrenos abiertos (sin equipo): solo sin filtro de equipo/deporte; por temporada, los de sus fechas.
        $withOpen = empty($data['team_id']) && empty($data['sport_id']) && ! $pending;
        $season = $seasonId ? Season::where('organization_id', $organization->id)->find($seasonId) : null;
        $scope = fn ($q) => $q->where(fn ($w) => $w->whereIn('team_id', $teamIds ?: [0])
            ->when($withOpen && (! $seasonId || ($season && $season->starts_on && $season->ends_on)), fn ($w) => $w->orWhere(fn ($o) => $access->scopeOpenEvents($o)
                ->when($season, fn ($o) => $o->whereBetween('starts_at', [$season->starts_on->copy()->startOfDay(), $season->ends_on->copy()->endOfDay()])))));

        if ($request->boolean('undated_drafts')) {
            $drafts = Event::with('team:id,name')->where($scope)->whereNull('published_at')->whereNull('starts_at')
                ->when($data['type'] ?? null, fn ($q, $t) => $q->where('type', $t))->orderByDesc('updated_at')->limit(200)->get();

            return response()->json(['data' => $drafts->map->payload()->values()]);
        }

        $query = Event::with('team:id,name')
            ->where($scope)
            ->when($from && $to, fn ($q) => $q->whereBetween('starts_at', [$from, $to]))
            ->when(! $from && $to, fn ($q) => $q->where('starts_at', '<=', $to))
            ->when(! $from && ! $to, fn ($q) => $q->whereNotNull('starts_at'))
            ->when($data['type'] ?? null, fn ($q, $t) => $q->where('type', $t))
            ->when($pending, fn ($q) => $q->published()->where('type', 'match')->where('status', '!=', 'cancelled')->whereNull('result_published_at'));

        if ($seasonId) {
            // Por temporada: más recientes primero, 500 por página.
            $page = $query->orderByDesc('starts_at')->orderByDesc('id')->paginate(500, ['*'], 'page', $data['page'] ?? 1);

            return response()->json(['data' => collect($page->items())->map->payload()->values(),
                'meta' => ['page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'total' => $page->total()]]);
        }

        return response()->json(['data' => $query->orderBy('starts_at')->get()->map->payload()->values()]);
    }

    public function show(Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        $event->load(['team.sport', 'callups.player', 'attendances.player', 'lineup.player', 'lineup.position', 'actions.statType', 'playerStats']);

        if ($sport = $event->team?->sport) {
            $sport->load('statTypes');
            \App\Support\Positions::apply($sport, $organization->id);
        }
        $data = $event->payload();
        $data['sport'] = $sport?->payload(); // null en entrenos abiertos (sin equipo)
        $data['callups'] = $event->callups->map(fn ($c) => [
            'player_id' => $c->player_id, 'player_name' => $c->player?->fullName(), 'status' => $c->status,
            'guardian_response' => $c->guardian_response, 'responded_at' => $c->responded_at?->toIso8601String(),
            'transport_to' => $c->transport_to, 'transport_to_other' => $c->transport_to_other,
            'transport_from' => $c->transport_from, 'transport_from_other' => $c->transport_from_other,
        ])->values();
        // Lesión: si algún padre ya tocó "Enterado" en la App.
        $acks = \App\Models\UserNotification::withTrashed()->where('kind', 'injury')->where('data->event_id', (string) $event->id)
            ->whereNotNull('acked_at')->get(['player_id', 'acked_at'])->groupBy('player_id');
        $data['attendance'] = $event->attendances->map(fn ($a) => [
            'player_id' => $a->player_id, 'player_name' => $a->player?->fullName(), 'status' => $a->status, 'note' => $a->note,
            'injury_acked_at' => $a->status === 'injured' ? $acks->get($a->player_id)?->min('acked_at')?->toIso8601String() : null,
            'is_starter' => $a->is_starter, 'lineup_notified_at' => $a->lineup_notified_at?->toIso8601String(),
            'lineup_pending' => $a->is_starter !== null && $a->is_starter !== $a->lineup_notified_starter,
        ])->values();
        $data['lineup'] = $event->lineup->map(fn ($l) => [
            'player_id' => $l->player_id, 'player_name' => $l->player?->fullName(), 'is_starter' => $l->is_starter,
            'sport_position_id' => $l->sport_position_id, 'position_name' => $l->position?->name, 'jersey_number' => $l->jersey_number, 'minutes_played' => $l->minutes_played,
        ])->values();
        if ($event->type === 'match' || $event->type === 'training') {
            $data['player_ratings'] = DB::table('match_player_ratings')->where('event_id', $event->id)->orderBy('player_id')
                ->get(['player_id', ...self::RATING_KEYS])->map(fn ($r) => (array) $r)->values();
        }
        $data['clock'] = ['periods' => collect($event->clock['periods'] ?? [])->map(fn ($p) => $p + ['paused_at' => null])->values()->all()];
        $data['actions'] = $event->actions->map(fn ($a) => [
            'id' => $a->id, 'type' => $a->type, 'stat_code' => $a->statType?->code, 'player_id' => $a->player_id,
            'related_player_id' => $a->related_player_id, 'period' => $a->period, 'minute' => $a->minute,
            'value' => $a->value, 'note' => $a->note,
        ])->values();
        $data['player_stats'] = $event->playerStats->map(fn ($s) => [
            'player_id' => $s->player_id, 'minutes_played' => $s->minutes_played, 'stats' => (object) ($s->stats ?? []),
        ])->values();

        return response()->json(['data' => $data]);
    }

    public function store(Request $request, Organization $organization, OrgAccess $access): JsonResponse
    {
        $audience = $request->input('audience', 'team');
        $data = $request->validate(array_merge($this->rules($organization, false, $audience), [
            'publish' => ['sometimes', 'boolean'],
            'callups' => ['sometimes', 'array', 'max:80'],
            'callups.*.player_id' => ['required', 'integer', 'distinct'],
            'callups.*.status' => ['sometimes', Rule::in([...EventCallup::STATUSES, 'reserve'])],
            'notify' => ['sometimes', 'boolean'],
        ]));
        $team = $audience === 'team' ? Team::where('organization_id', $organization->id)->findOrFail($data['team_id']) : null;
        $access->authorize($team ? $access->canWorkOnTeam($team) : $access->permissions()['create_open_trainings']);
        if ($team && ($closed = $this->seasonClosedError($team))) {
            return $closed;
        }
        $data['team_id'] = $team?->id;
        $data['audience'] = $audience;
        $publish = $data['publish'] ?? true;
        $callups = isset($data['callups']) ? EventCallup::normalize($data['callups']) : null;
        unset($data['publish'], $data['callups'], $data['notify']);
        if ($callups !== null && ($bad = $team ? $this->notOnRoster($team->id, $callups) : $this->notCallable($access, $audience, $callups))) {
            return $bad;
        }
        if ($publish) {
            // Sin publish explícito (flujo anterior: crear y luego convocar) solo se exige la fecha.
            $explicit = $request->has('publish');
            if ($bad = $this->publishProblems($data['type'], $data['starts_at'] ?? null, $explicit ? ($data['opponent_name'] ?? null) : 'x', $explicit ? count(array_filter($callups ?? [], fn ($p) => ($p['status'] ?? 'called') === 'called')) : 1, (bool) ($data['time_pending'] ?? false))) {
                return $bad;
            }
        }

        $event = DB::transaction(function () use ($data, $organization, $access, $publish, $callups) {
            $event = Event::create(array_merge($data, [
                'organization_id' => $organization->id, 'status' => 'scheduled', 'created_by' => $access->user->id,
                'published_at' => $publish ? now() : null,
            ]));
            foreach ($callups ?? [] as $p) {
                EventCallup::create(['event_id' => $event->id, 'player_id' => $p['player_id'], 'status' => $p['status'] ?? 'called']);
            }

            return $event;
        });
        if ($publish && $callups && $event->starts_at->isFuture()) {
            $ids = array_map(fn ($p) => (int) $p['player_id'], array_filter($callups, fn ($p) => ($p['status'] ?? 'called') === 'called'));
            $notIds = array_map(fn ($p) => (int) $p['player_id'], array_filter($callups, fn ($p) => ($p['status'] ?? 'called') === 'not_called'));
            if ($notIds && $event->type === 'match') {
                $this->notifier->notCalled($event, $notIds);
            }
            // Entreno: siempre un solo aviso informativo por padre, sin nombres ni convocatoria. Partido: convocatoria.
            $event->type === 'training'
                ? $this->notifier->trainingsScheduled(collect([$event]), $ids, "event:{$event->id}")
                : $this->notifier->callups($event, $ids);
        }
        if ($publish && $event->type === 'match') {
            $this->notifier->matchPublished($event, $access->user->id);
        }
        Audit::log('event.created', $event, ['type' => $event->type, 'team_id' => $team?->id, 'audience' => $audience, 'draft' => ! $publish], $organization->id);

        return response()->json(['data' => $event->load('team:id,name')->payload()], 201);
    }

    /**
     * Marcador en vivo: el coach lo envía al pulsar "Notificar". Guarda el marcador y la hora y avisa a los
     * padres de los convocados. El mismo marcador otra vez no reenvía nada. Termina al publicar el resultado.
     */
    /** Tarjeta en vivo: aviso a los padres de ese jugador («Ana recibió tarjeta amarilla (min. 23)»). */
    public function liveCard(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        $data = $request->validate([
            'player_id' => ['required', 'integer'],
            'card' => ['required', Rule::in(['yellow', 'red'])],
            'minute' => ['nullable', 'integer', 'min:0', 'max:300'],
        ]);
        if ($event->type !== 'match' || $event->isDraft() || $event->status === 'cancelled' || $event->result_published_at) {
            return ApiError::response('live_not_allowed', 'Los avisos en vivo son solo para partidos publicados, no cancelados y sin resultado final.', 422);
        }
        if (! TeamPlayer::where('team_id', $event->team_id)->where('player_id', $data['player_id'])->exists()) {
            return ApiError::response('validation_failed', 'El jugador no es del equipo.', 422, ['fields' => ['player_id' => ['No es del equipo.']]]);
        }
        $notified = $this->notifier->liveCard($event, (int) $data['player_id'], $data['card'], isset($data['minute']) ? (int) $data['minute'] : null);
        Audit::log('event.live_card', $event, ['player_id' => (int) $data['player_id'], 'card' => $data['card'], 'minute' => $data['minute'] ?? null], $organization->id);

        return response()->json(['data' => ['notified' => $notified]]);
    }

    public function liveScore(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        $data = $request->validate([
            'score_us' => ['required', 'integer', 'min:0', 'max:99'],
            'score_them' => ['required', 'integer', 'min:0', 'max:99'],
            'side' => ['required', Rule::in(['us', 'them'])],
            'scorer_player_id' => ['nullable', 'integer'],
        ]);
        if ($event->type !== 'match' || $event->isDraft() || $event->status === 'cancelled' || $event->result_published_at) {
            return ApiError::response('live_not_allowed', 'El marcador en vivo es solo para partidos publicados, no cancelados y sin resultado final.', 422);
        }
        $scorer = $data['side'] === 'us' ? ($data['scorer_player_id'] ?? null) : null;
        if ($scorer && ! TeamPlayer::where('team_id', $event->team_id)->where('player_id', $scorer)->exists()) {
            return ApiError::response('validation_failed', 'El goleador no es del equipo.', 422, ['fields' => ['scorer_player_id' => ['No es del equipo.']]]);
        }
        $same = $event->live_updated_at && $event->live_score_us === (int) $data['score_us'] && $event->live_score_them === (int) $data['score_them'];
        $notified = 0;
        if (! $same) {
            $event->update(['live_score_us' => $data['score_us'], 'live_score_them' => $data['score_them'], 'live_updated_at' => now()]);
            $notified = $this->notifier->liveScore($event, $data['side'], $scorer ? (int) $scorer : null);
            Audit::log('event.live_score', $event, ['score' => $data['score_us'].'-'.$data['score_them']], $organization->id);
        }

        return response()->json(['data' => ['live' => $event->fresh()->livePayload(), 'notified' => $notified, 'changed' => ! $same]]);
    }

    /**
     * Entrenos recurrentes: crea todos (publicados) en una transacción con un series_id común.
     * Con notify, un solo aviso por padre de los convocados para toda la serie.
     */
    public function series(Request $request, Organization $organization, OrgAccess $access): JsonResponse
    {
        $audience = $request->input('audience', 'team');
        $data = $request->validate([
            'audience' => ['sometimes', Rule::in(['team', 'all', 'no_team'])],
            'team_id' => $audience === 'team'
                ? ['required', 'integer', Rule::exists('teams', 'id')->where('organization_id', $organization->id)->whereNull('deleted_at')]
                : ['nullable', 'prohibited'],
            'type' => ['required', Rule::in(['training'])],
            'from' => ['required', 'date_format:Y-m-d', 'after_or_equal:today'],
            'until' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
            'weekdays' => ['required', 'array', 'min:1', 'max:7'],
            'weekdays.*' => ['integer', 'distinct', 'between:1,7'],
            'time' => ['required', 'date_format:H:i'],
            'title' => ['nullable', 'string', 'max:150'],
            'location' => ['nullable', 'string', 'max:200'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'callups' => ['required', 'array', 'min:1', 'max:80'],
            'callups.*.player_id' => ['required', 'integer', 'distinct'],
            'callups.*.status' => ['sometimes', Rule::in([...EventCallup::STATUSES, 'reserve'])],
            'notify' => ['sometimes', 'boolean'],
        ]);
        $team = $audience === 'team' ? Team::where('organization_id', $organization->id)->findOrFail($data['team_id']) : null;
        $access->authorize($team ? $access->canWorkOnTeam($team) : $access->permissions()['create_open_trainings']);
        if ($team && ($closed = $this->seasonClosedError($team))) {
            return $closed;
        }
        $data['callups'] = EventCallup::normalize($data['callups']);
        if ($bad = $team ? $this->notOnRoster($team->id, $data['callups']) : $this->notCallable($access, $audience, $data['callups'])) {
            return $bad;
        }
        $from = \Carbon\CarbonImmutable::parse($data['from']);
        $until = \Carbon\CarbonImmutable::parse($data['until']);
        if ($until->gt($from->addYear())) {
            return ApiError::response('validation_failed', '"Hasta" debe estar dentro de un año.', 422, ['fields' => ['until' => ['Máximo un año.']]]);
        }
        [$h, $m] = array_map('intval', explode(':', $data['time']));
        $dates = [];
        for ($d = $from; $d->lte($until); $d = $d->addDay()) {
            if (in_array($d->isoWeekday(), $data['weekdays'], true)) {
                $at = $d->setTime($h, $m);
                if ($at->isFuture()) {
                    $dates[] = $at;
                }
            }
            if (count($dates) > 200) {
                return ApiError::response('series_too_large', 'Una serie puede tener como máximo 200 entrenos.', 422);
            }
        }
        if (! $dates) {
            return ApiError::response('series_empty', 'Con esos días y fechas no queda ningún entreno por crear.', 422);
        }

        $seriesId = (string) \Illuminate\Support\Str::uuid();
        $events = DB::transaction(function () use ($dates, $data, $team, $audience, $organization, $access, $seriesId) {
            $now = now();
            $created = collect();
            foreach ($dates as $at) {
                $e = Event::create([
                    'organization_id' => $organization->id, 'team_id' => $team?->id, 'audience' => $audience, 'series_id' => $seriesId, 'type' => 'training',
                    'title' => $data['title'] ?? null, 'location' => $data['location'] ?? null, 'notes' => $data['notes'] ?? null,
                    'starts_at' => $at, 'status' => 'scheduled', 'created_by' => $access->user->id, 'published_at' => $now,
                ]);
                $rows = array_map(fn ($p) => ['event_id' => $e->id, 'player_id' => (int) $p['player_id'], 'status' => $p['status'] ?? 'called', 'created_at' => $now, 'updated_at' => $now], $data['callups']);
                EventCallup::insert($rows);
                $created->push($e);
            }

            return $created;
        });

        // Entrenos informativos: siempre un solo aviso por padre para toda la serie (sin depender de notify).
        $notified = $this->notifier->trainingsScheduled($events, array_map(fn ($p) => (int) $p['player_id'], array_filter($data['callups'], fn ($p) => ($p['status'] ?? 'called') === 'called')), "series:{$seriesId}");
        Audit::log('event.series_created', $events->first(), ['series_id' => $seriesId, 'count' => $events->count(), 'team_id' => $team?->id, 'audience' => $audience], $organization->id);

        return response()->json(['data' => ['series_id' => $seriesId, 'count' => $events->count(), 'notified' => $notified]], 201);
    }

    /**
     * Cancela una serie de entrenos de una vez. Con from_event_id, ese entreno y los siguientes;
     * sin él, todos los futuros de la serie. Un solo aviso por padre (event_cancelled).
     */
    public function cancelSeries(Request $request, Organization $organization, string $seriesId, OrgAccess $access): JsonResponse
    {
        $data = $request->validate(['from_event_id' => ['nullable', 'integer']]);
        $series = Event::with('team')->where('organization_id', $organization->id)->where('series_id', $seriesId)
            ->where('type', 'training')->whereNotNull('published_at')->orderBy('starts_at')->get();
        if ($series->isEmpty()) {
            return ApiError::response('series_not_found', 'No se encontró la serie de entrenos.', 404);
        }
        $access->authorize($access->canWorkOnEvent($series->first()));

        if ($data['from_event_id'] ?? null) {
            $desde = $series->firstWhere('id', (int) $data['from_event_id']);
            if (! $desde) {
                return ApiError::response('validation_failed', 'Ese entreno no es de la serie.', 422);
            }
            // Ese entreno y los siguientes (por fecha), aún programados.
            $target = $series->filter(fn ($e) => $e->status === 'scheduled' && $e->starts_at >= $desde->starts_at);
        } else {
            // Todos los futuros aún programados.
            $target = $series->filter(fn ($e) => $e->status === 'scheduled' && $e->starts_at->isFuture());
        }
        if ($target->isEmpty()) {
            return ApiError::response('series_empty', 'No quedan entrenos por cancelar en la serie.', 422);
        }

        DB::transaction(fn () => Event::whereIn('id', $target->pluck('id'))->update(['status' => 'cancelled']));
        $called = EventCallup::whereIn('event_id', $target->pluck('id'))->called()->pluck('player_id')->map(fn ($i) => (int) $i)->unique()->values()->all();
        $this->notifier->seriesCancelled($target->values(), $called, $seriesId);
        Audit::log('event.series_cancelled', $target->first(), ['series_id' => $seriesId, 'count' => $target->count()], $organization->id);

        return response()->json(['data' => ['count' => $target->count()]]);
    }

    /**
     * Publica un borrador: aparece en la App y avisa a los padres de los convocados.
     * Si ya estaba publicado responde igual sin volver a avisar (idempotente).
     */
    public function publish(Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        if ($event->status === 'cancelled') {
            return ApiError::response('event_closed', 'La actividad está cancelada.', 422);
        }
        if ($event->isDraft() && ($bad = $this->publishProblems($event->type, $event->starts_at, $event->opponent_name, EventCallup::where('event_id', $event->id)->called()->count(), (bool) $event->time_pending))) {
            return $bad;
        }
        $published = DB::transaction(function () use ($event) {
            $locked = Event::whereKey($event->id)->lockForUpdate()->first();
            if (! $locked->isDraft()) {
                return false;
            }
            $locked->update(['published_at' => now()]);

            return true;
        });
        $event->refresh();
        if ($published) {
            $called = EventCallup::where('event_id', $event->id)->called()->pluck('player_id')->map(fn ($i) => (int) $i)->all();
            if ($called && $event->starts_at->isFuture()) {
                // Entreno: aviso informativo (sin convocatoria). Partido: convocatoria.
                $event->type === 'training'
                    ? $this->notifier->trainingsScheduled(collect([$event]), $called, "event:{$event->id}")
                    : $this->notifier->callups($event, $called);
            }
            $notCalled = EventCallup::where('event_id', $event->id)->where('status', 'not_called')->pluck('player_id')->map(fn ($i) => (int) $i)->all();
            if ($notCalled && $event->type === 'match' && $event->starts_at->isFuture()) {
                $this->notifier->notCalled($event, $notCalled);
            }
            // Si ya había asistencia guardada en el borrador, se avisa ahora.
            $withAttendance = Attendance::where('event_id', $event->id)->pluck('player_id')->map(fn ($i) => (int) $i)->all();
            if ($withAttendance && $event->type === 'match') {
                $this->notifier->attendance($event, $withAttendance);
            }
            if ($event->type === 'match') {
                $this->notifier->matchPublished($event, $access->user->id);
            }
            Audit::log('event.published', $event, ['callups' => count($called)], $organization->id);
        }

        return response()->json(['data' => $event->load('team:id,name')->payload()]);
    }

    public function update(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        $data = $request->validate(array_merge($this->rules($organization, true, $event->audience ?? 'team'), [
            'status' => ['sometimes', Rule::in(['scheduled', 'cancelled'])],
        ]));
        unset($data['team_id'], $data['audience']); // no se mueve de equipo ni de grupo
        if (array_key_exists('starts_at', $data) && $data['starts_at'] === null && ! $event->isDraft()) {
            return ApiError::response('validation_failed', 'Una actividad publicada necesita fecha.', 422, ['fields' => ['starts_at' => ['La fecha es obligatoria.']]]);
        }
        if (! empty($data['time_pending']) && ! $event->isDraft()) {
            return ApiError::response('validation_failed', 'Una actividad publicada necesita hora.', 422, ['fields' => ['starts_at' => ['La hora es obligatoria.']]]);
        }
        if (array_key_exists('opponent_name', $data) && blank($data['opponent_name']) && $event->type === 'match' && ! $event->isDraft()) {
            return ApiError::response('validation_failed', 'Un partido publicado necesita rival.', 422, ['fields' => ['opponent_name' => ['El rival es obligatorio.']]]);
        }

        $before = [$event->starts_at?->format('YmdHi'), $event->location, $event->status];
        $event->update($data);
        $after = [$event->starts_at?->format('YmdHi'), $event->location, $event->status];

        $cancelled = $event->status === 'cancelled' && $before[2] !== 'cancelled';
        $moved = ! $cancelled && $event->status === 'scheduled' && ($before[0] !== $after[0] || $before[1] !== $after[1]) && $event->starts_at?->isFuture();
        if (($cancelled || $moved) && ! $event->isDraft()) {
            $this->notifier->changed($event, $cancelled);
        }
        Audit::log('event.updated', $event, ['fields' => array_keys($data)], $organization->id);

        return response()->json(['data' => $event->fresh('team:id,name')->payload()]);
    }

    public function destroy(Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        // Solo el admin borra (también borradores y cancelados); coach y director cancelan.
        $access->authorize($access->isAdmin());
        if ($event->result_published_at) {
            return ApiError::response('event_has_result', 'No se puede borrar un partido con resultado publicado.', 422);
        }
        // Lo publicado y programado ya lo vieron los padres: primero se cancela (y se les avisa).
        if (! $event->isDraft() && $event->status === 'scheduled') {
            return ApiError::response('event_must_cancel', 'Cancele la actividad antes de borrarla: los padres ya la ven en la App.', 422);
        }
        $event->delete();
        Audit::log('event.deleted', $event, [], $organization->id);

        return response()->json(['data' => ['ok' => true]]);
    }

    /** Reemplaza la lista de convocados. Avisa a los padres de los recién convocados. */
    public function callups(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        if ($event->status !== 'scheduled') {
            return ApiError::response('event_closed', 'Solo se convoca a actividades programadas.', 422);
        }
        $data = $request->validate([
            'players' => ['present', 'array', 'max:80'],
            'players.*.player_id' => ['required', 'integer', 'distinct'],
            'players.*.status' => ['sometimes', Rule::in([...EventCallup::STATUSES, 'reserve'])],
            'notify' => ['sometimes', 'boolean'],
        ]);
        $ids = array_map(fn ($p) => (int) $p['player_id'], $data['players']);
        if ($event->isOpen()) {
            // Entreno abierto: los que puede convocar más los que ya estaban convocados.
            $pool = array_merge($access->openCallablePlayerIds($event->audience), EventCallup::where('event_id', $event->id)->pluck('player_id')->map(fn ($i) => (int) $i)->all());
            if (array_diff($ids, $pool)) {
                return ApiError::response('validation_failed', $event->audience === 'no_team' ? 'Hay jugadores que tienen equipo: este entreno es solo para jugadores sin equipo.' : 'Hay jugadores que no puede convocar.', 422);
            }
        } else {
            $roster = TeamPlayer::where('team_id', $event->team_id)->where('active', true)->pluck('player_id')->map(fn ($i) => (int) $i)->all();
            if (array_diff($ids, $roster)) {
                return ApiError::response('validation_failed', 'Hay jugadores que no están activos en el equipo.', 422);
            }
        }

        $before = EventCallup::where('event_id', $event->id)->pluck('status', 'player_id')->mapWithKeys(fn ($st, $pid) => [(int) $pid => $st])->all();
        $after = [];
        foreach (EventCallup::normalize($data['players']) as $p) {
            $after[(int) $p['player_id']] = $p['status'];
        }
        DB::transaction(function () use ($event, $after, $ids) {
            EventCallup::where('event_id', $event->id)->whereNotIn('player_id', $ids ?: [0])->delete();
            foreach ($after as $pid => $status) {
                EventCallup::updateOrCreate(['event_id' => $event->id, 'player_id' => $pid], ['status' => $status]);
            }
        });

        $new = $newNot = $toCalled = $toNotCalled = [];
        foreach ($after as $pid => $status) {
            $prev = $before[$pid] ?? null;
            if ($status === 'called' && $prev !== 'called') {
                $prev === 'not_called' ? $toCalled[] = $pid : $new[] = $pid;
            } elseif ($status === 'not_called' && $prev !== 'not_called') {
                $prev === 'called' ? $toNotCalled[] = $pid : $newNot[] = $pid;
            }
        }
        // Convocado antes y ahora quitado de la lista: también es «ya no está convocado».
        foreach ($before as $pid => $prev) {
            if ($prev === 'called' && ! isset($after[$pid])) {
                $toNotCalled[] = $pid;
            }
        }

        $corrected = 0;
        // En borrador se guarda sin avisar: el aviso sale al publicar.
        if (! $event->isDraft() && ($data['notify'] ?? true) && $event->starts_at->isFuture()) {
            if ($new && $event->type === 'match') {
                $this->notifier->callups($event, $new);
            }
            // Entrenos informativos: convocar/descartar en un entreno no genera avisos (el aviso único salió al crearlo).
            if ($event->type === 'match') {
                if ($newNot) {
                    $this->notifier->notCalled($event, $newNot);
                }
                $corrected = $this->notifier->callupCorrection($event, $toCalled, true) + $this->notifier->callupCorrection($event, $toNotCalled, false);
            }
        }
        Audit::log('event.callups_saved', $event, ['count' => count($ids), 'corrected' => $corrected], $organization->id);

        return response()->json(['data' => [
            'count' => count($ids), 'called' => count(array_keys($after, 'called', true)),
            'newly_called' => array_values(array_merge($new, $toCalled)), 'newly_not_called' => array_values(array_merge($newNot, $toNotCalled)),
            'corrected' => $corrected,
        ]]);
    }

    /**
     * Guarda asistencia de los jugadores enviados (status null = quitar la marca).
     * En un partido publicado avisa a los padres de cada jugador cuyo estado cambió.
     */
    public function attendance(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        $data = $request->validate([
            'records' => ['required', 'array', 'max:80'],
            'records.*.player_id' => ['required', 'integer', 'distinct'],
            'records.*.status' => ['present', 'nullable', Rule::in(Attendance::STATUSES)],
            'records.*.note' => ['nullable', 'string', 'max:200'],
            'records.*.is_starter' => ['sometimes', 'nullable', 'boolean'],
        ]);
        // Entreno abierto: la asistencia es de los convocados.
        $roster = ($event->isOpen() ? EventCallup::where('event_id', $event->id) : TeamPlayer::where('team_id', $event->team_id))
            ->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        foreach ($data['records'] as $r) {
            if (! in_array((int) $r['player_id'], $roster, true)) {
                return ApiError::response('validation_failed', $event->isOpen() ? 'Hay jugadores que no están convocados.' : 'Hay jugadores que no pertenecen al equipo.', 422);
            }
        }

        $changed = DB::transaction(function () use ($event, $data, $access) {
            $before = Attendance::where('event_id', $event->id)->lockForUpdate()->pluck('status', 'player_id');
            $changed = [];
            foreach ($data['records'] as $r) {
                $pid = (int) $r['player_id'];
                if ($r['status'] === null) {
                    Attendance::where('event_id', $event->id)->where('player_id', $pid)->delete();

                    continue;
                }
                $values = ['status' => $r['status'], 'note' => $r['note'] ?? null, 'recorded_by' => $access->user->id];
                // Titular/suplente: solo partidos y solo si asiste o llegó tarde; con otro estado se limpia solo.
                if ($event->type !== 'match' || ! in_array($r['status'], Attendance::ON_FIELD, true)) {
                    $values['is_starter'] = null;
                } elseif (array_key_exists('is_starter', $r)) {
                    $values['is_starter'] = $r['is_starter'];
                }
                $prevStarter = Attendance::where('event_id', $event->id)->where('player_id', $pid)->value('is_starter');
                $row = Attendance::updateOrCreate(['event_id' => $event->id, 'player_id' => $pid], $values);
                // Cambió el estado, o (en partidos) solo titular/suplente: también se avisa.
                $starterChanged = $event->type === 'match' && $row->is_starter !== ($prevStarter === null ? null : (bool) $prevStarter);
                if (($before[$pid] ?? null) !== $r['status'] || $starterChanged) {
                    $changed[] = $pid;
                }
            }

            return $changed;
        });

        $notified = 0;
        if ($changed) {
            // Solo en partidos publicados («Lesión» es un aviso normal: no asiste por estar lesionado).
            $notified = $this->notifier->attendance($event, $changed, ! ($event->type === 'match' && ! $event->isDraft()));
        }
        Audit::log('event.attendance_saved', $event, ['count' => count($data['records']), 'changed' => count($changed)], $organization->id);

        return response()->json(['data' => ['count' => count($data['records']), 'changed' => count($changed), 'notified' => $notified]]);
    }

    /**
     * «Avisar alineación»: a los padres de cada jugador marcado titular o suplente en la asistencia.
     * Repetirlo avisa solo a quien cambió desde el último aviso.
     */
    public function lineupNotify(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        if ($event->type !== 'match' || $event->isDraft() || $event->status === 'cancelled' || $event->result_published_at !== null) {
            return ApiError::response('lineup_not_allowed', 'Solo se avisa la alineación de partidos publicados, no cancelados y sin resultado final.', 422);
        }
        [$notified, $unchanged] = $this->notifier->lineup($event);
        $at = now();
        Audit::log('event.lineup_notified', $event, ['notified' => $notified, 'unchanged' => $unchanged], $organization->id);

        return response()->json(['data' => ['notified' => $notified, 'unchanged' => $unchanged, 'notified_at' => $at->toIso8601String()]]);
    }

    /**
     * Cambio de jugadores durante el partido: lo guarda (acción sub_in: entra player_id, sale related_player_id)
     * y avisa a los padres de quien entra y de quien sale (con los minutos que jugó).
     */
    public function substitution(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        if ($err = $this->liveMatchError($event, 'substitution_not_allowed', 'Solo se registran cambios en partidos publicados, no cancelados y sin resultado final.')) {
            return $err;
        }
        $data = $request->validate([
            'out_player_id' => ['required', 'integer', 'different:in_player_id'],
            'in_player_id' => ['required', 'integer'],
            'minute' => ['required', 'integer', 'min:0', 'max:300'],
        ]);
        $out = (int) $data['out_player_id'];
        $in = (int) $data['in_player_id'];
        $roster = TeamPlayer::where('team_id', $event->team_id)->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        if (array_diff([$out, $in], $roster)) {
            return ApiError::response('validation_failed', 'Hay jugadores que no pertenecen al equipo.', 422);
        }

        [$onField, $entered] = $this->fieldState($event);
        if ($onField && ! in_array($out, $onField, true)) {
            return ApiError::response('not_on_field', 'El jugador que sale no está en la cancha.', 422);
        }
        if (in_array($in, $onField, true)) {
            return ApiError::response('already_on_field', 'El jugador que entra ya está en la cancha.', 422);
        }
        $minutesOut = max(0, (int) $data['minute'] - ($entered[$out] ?? 0));

        $sub = MatchAction::create(['event_id' => $event->id, 'type' => 'sub_in', 'player_id' => $in, 'related_player_id' => $out,
            'minute' => (int) $data['minute'], 'value' => 1, 'recorded_by' => $access->user->id]);
        $notified = $this->notifier->substitution($event, $sub->id, $in, $out, (int) $data['minute'], $minutesOut);
        Audit::log('event.substitution', $event, ['in' => $in, 'out' => $out, 'minute' => (int) $data['minute']], $organization->id);

        return response()->json(['data' => [
            'substitution' => ['id' => $sub->id, 'out_player_id' => $out, 'in_player_id' => $in, 'minute' => (int) $data['minute']],
            'notified' => $notified, 'minutes_out' => $minutesOut,
        ]], 201);
    }

    /** «Quitar» un cambio registrado por error (sin aviso a los padres). */
    public function destroySubstitution(Request $request, Organization $organization, Event $event, int $subId, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        if ($event->result_published_at !== null) {
            return ApiError::response('substitution_not_allowed', 'El resultado ya se publicó: corrija los cambios en la ficha del partido.', 422);
        }
        $sub = MatchAction::where('event_id', $event->id)->where('type', 'sub_in')->findOrFail($subId);
        $sub->delete();
        Audit::log('event.substitution_removed', $event, ['id' => $subId], $organization->id);

        return response()->json(['data' => ['ok' => true]]);
    }

    /** «Iniciar partido» / inicio de cada tiempo: la hora queda guardada para que el reloj sea igual en todos los dispositivos. */
    public function kickoff(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        if ($err = $this->liveMatchError($event, 'kickoff_not_allowed', 'Solo se inicia el reloj en partidos publicados, no cancelados y sin resultado final.')) {
            return $err;
        }
        $data = $request->validate(['period' => ['required', 'integer', 'min:1', 'max:10'], 'restart' => ['sometimes', 'boolean'], 'pause' => ['sometimes', 'boolean']]);
        $pause = (bool) ($data['pause'] ?? false);
        $clock = DB::transaction(function () use ($event, $data, $pause) {
            $locked = Event::whereKey($event->id)->lockForUpdate()->first();
            $periods = collect($locked->clock['periods'] ?? [])->keyBy('period')
                ->map(fn ($p) => $p + ['paused_at' => null]);
            if ($pause) {
                // Pausa (fin de ese tiempo): se guarda una vez; «Reanudar» es kickoff del tiempo siguiente.
                if (! $periods->has($data['period'])) {
                    return 'clock_not_started';
                }
                if ($periods->keys()->contains(fn ($k) => (int) $k > (int) $data['period'])) {
                    return 'clock_period_closed';
                }
                $p = $periods[$data['period']];
                $p['paused_at'] ??= now()->toIso8601String();
                $periods[$data['period']] = $p;
            } elseif (! $periods->has($data['period']) || ($data['restart'] ?? false)) {
                $periods[$data['period']] = ['period' => (int) $data['period'], 'started_at' => now()->toIso8601String(), 'paused_at' => null];
            }
            $clock = ['periods' => $periods->sortKeys()->values()->all()];
            $locked->forceFill(['clock' => $clock])->save();

            return $clock;
        });
        if (is_string($clock)) {
            return ApiError::response($clock, $clock === 'clock_not_started' ? 'Ese tiempo no se ha iniciado.' : 'Ya empezó un tiempo posterior: no se puede pausar este.', 422);
        }

        return response()->json(['data' => ['clock' => $clock]]);
    }

    /** No se crean eventos en equipos de una temporada ya terminada. */
    private function seasonClosedError(Team $team): ?JsonResponse
    {
        $season = $team->season;
        if ($season !== null && ! $season->is_current && $season->ends_on !== null && $season->ends_on->lt(today())) {
            return ApiError::response('season_closed', 'La temporada de este equipo ya terminó: no se pueden crear eventos nuevos.', 422);
        }

        return null;
    }

    private function liveMatchError(Event $event, string $code, string $message): ?JsonResponse
    {
        if ($event->type !== 'match' || $event->isDraft() || $event->status === 'cancelled' || $event->result_published_at !== null) {
            return ApiError::response($code, $message, 422);
        }

        return null;
    }

    /**
     * Quiénes están en la cancha ahora (titulares + cambios registrados) y en qué minuto entró cada uno.
     * Titulares: los de la ficha guardada o, si no hay, los marcados «Titular» en la asistencia.
     *
     * @return array{0: int[], 1: array<int, int>}
     */
    private function fieldState(Event $event): array
    {
        $starters = MatchLineup::where('event_id', $event->id)->where('is_starter', true)->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        if (! $starters) {
            $starters = Attendance::where('event_id', $event->id)->where('is_starter', true)->whereIn('status', Attendance::ON_FIELD)
                ->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        }
        $on = array_fill_keys($starters, 0);
        foreach (MatchAction::where('event_id', $event->id)->where('type', 'sub_in')->orderBy('minute')->orderBy('id')->get() as $s) {
            unset($on[(int) $s->related_player_id]);
            $on[(int) $s->player_id] = (int) $s->minute;
        }

        return [array_keys($on), $on];
    }

    /** Criterios de la evaluación por partido, en orden (v1.40). attitude/speed quedaron en la base sin uso. */
    private const RATING_KEYS = ['technique', 'tactics', 'physical', 'psychological', 'socio_affective'];



    /**
     * Evaluación del jugador en este partido (1–10). Reemplaza la del partido: quien no viene queda sin evaluación.
     * Solo con el partido terminado («Fin del partido» o resultado publicado) y a jugadores que jugaron.
     */
    public function playerRatings(Request $request, Organization $organization, Event $event, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        $rules = ['ratings' => ['present', 'array', 'max:80'], 'ratings.*.player_id' => ['required', 'integer', 'distinct']];
        foreach (self::RATING_KEYS as $k) {
            $rules["ratings.*.$k"] = ['nullable', 'integer', 'min:1', 'max:10'];
        }
        $rules['ratings.*.attitude'] = ['prohibited'];
        $rules['ratings.*.speed'] = ['prohibited'];
        $data = $request->validate($rules);
        $training = $event->type === 'training';
        if (! $training && $event->forfeit !== null) {
            return ApiError::response('forfeit_match', 'Un partido por default no lleva evaluación de jugadores.', 422);
        }
        if ($training) {
            // Entreno: se evalúa a los convocados, desde que empezó. Sin asistencia.
            if ($event->status === 'cancelled' || $event->isDraft() || $event->starts_at === null || $event->starts_at->isFuture()) {
                return ApiError::response('not_started', 'Se evalúa cuando el entreno ya empezó.', 422);
            }
            $evaluable = EventCallup::where('event_id', $event->id)->called()->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        } else {
            if (! $this->matchFinished($event)) {
                return ApiError::response('not_finished', 'Se evalúa cuando el partido terminó («Fin del partido») o con el resultado publicado.', 422);
            }
            $evaluable = $this->playedIds($event);
        }
        $bad = array_values(array_diff(array_map(fn ($r) => (int) $r['player_id'], $data['ratings']), $evaluable));
        if ($bad) {
            return ApiError::response($training ? 'player_not_called' : 'player_not_played', 'Solo se evalúa a jugadores '.($training ? 'convocados al entreno.' : 'que jugaron el partido.'), 422, ['player_ids' => $bad]);
        }

        [$newlyRated, $updated] = DB::transaction(function () use ($event, $data, $access) {
            $prev = DB::table('match_player_ratings')->where('event_id', $event->id)->get()->keyBy('player_id');
            DB::table('match_player_ratings')->where('event_id', $event->id)
                ->whereNotIn('player_id', array_map(fn ($r) => (int) $r['player_id'], $data['ratings']) ?: [0])->delete();
            $new = $upd = [];
            foreach ($data['ratings'] as $r) {
                $vals = [];
                foreach (self::RATING_KEYS as $k) {
                    $vals[$k] = isset($r[$k]) ? (int) $r[$k] : null;
                }
                $pid = (int) $r['player_id'];
                $old = $prev->get($pid);
                DB::table('match_player_ratings')->updateOrInsert(['event_id' => $event->id, 'player_id' => $pid],
                    $vals + ['rated_by' => $access->user->id, 'updated_at' => now(), 'created_at' => $old->created_at ?? now(), 'notified_at' => $old->notified_at ?? null]);
                if (! ($old->notified_at ?? null) && array_filter($vals, fn ($v) => $v !== null)) {
                    $new[] = $pid;
                } elseif (($old->notified_at ?? null) && array_map(fn ($k) => $old->$k === null ? null : (int) $old->$k, self::RATING_KEYS) !== array_values($vals)) {
                    $upd[] = $pid; // ya se le había avisado y cambió
                }
            }

            return [$new, $upd];
        });

        // Aviso (una vez por niño): en partidos, solo con el resultado publicado; en entrenos, en cuanto se evalúa.
        $canNotify = $training || $event->result_published_at !== null;
        if ($canNotify && $newlyRated) {
            $this->notifier->ratingAvailable($event, $newlyRated);
            DB::table('match_player_ratings')->where('event_id', $event->id)->whereIn('player_id', $newlyRated)->update(['notified_at' => now()]);
        }
        if ($canNotify && $updated) {
            $this->notifier->ratingAvailable($event, $updated, true);
        }
        Audit::log('event.player_ratings', $event, ['count' => count($data['ratings'])], $organization->id);

        return response()->json(['data' => ['count' => count($data['ratings'])]]);
    }

    /** Terminado: resultado publicado o el último tiempo reglamentario en pausa («Fin del partido»). */
    private function matchFinished(Event $event): bool
    {
        if ($event->result_published_at !== null) {
            return true;
        }
        $periods = collect($event->clock['periods'] ?? []);
        $last = (int) ($event->team->sport->periods ?? 0);
        $end = $periods->firstWhere('period', $last ?: $periods->max('period'));

        return $end !== null && ! empty($end['paused_at']);
    }

    /** Jugaron: en la alineación de la ficha (con minutos distintos de 0); sin ficha, los que llegaron. */
    private function playedIds(Event $event): array
    {
        $lineup = MatchLineup::where('event_id', $event->id)->get(['player_id', 'minutes_played']);
        if ($lineup->isNotEmpty()) {
            return $lineup->filter(fn ($l) => $l->minutes_played === null || (int) $l->minutes_played > 0)->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        }

        return Attendance::where('event_id', $event->id)->whereIn('status', Attendance::ON_FIELD)->pluck('player_id')->map(fn ($i) => (int) $i)->all();
    }

    /** Ficha del partido al final. publish=true marca el partido como finalizado y avisa a los padres. */
    public function matchSheet(Request $request, Organization $organization, Event $event, OrgAccess $access, MatchSheetService $sheets): JsonResponse
    {
        $access->authorize($access->canWorkOnEvent($event));
        if ($event->type !== 'match') {
            return ApiError::response('not_a_match', 'La ficha solo aplica a partidos.', 422);
        }
        if ($event->status === 'cancelled') {
            return ApiError::response('event_closed', 'El partido está cancelado.', 422);
        }
        if ($event->isDraft()) {
            return ApiError::response('event_draft', 'Publique el partido antes de llenar la ficha.', 422);
        }

        $data = $request->validate([
            'score_us' => ['required', 'integer', 'min:0', 'max:999'],
            'score_them' => ['required', 'integer', 'min:0', 'max:999'],
            'publish' => ['sometimes', 'boolean'],
            'lineup' => ['present', 'array', 'max:80'],
            'lineup.*.player_id' => ['required', 'integer'],
            'lineup.*.is_starter' => ['sometimes', 'boolean'],
            'lineup.*.sport_position_id' => ['nullable', 'integer'],
            'lineup.*.jersey_number' => ['nullable', 'integer', 'min:0', 'max:999'],
            'lineup.*.minutes_played' => ['nullable', 'integer', 'min:0', 'max:600'],
            'actions' => ['present', 'array', 'max:500'],
            'actions.*.type' => ['sometimes', Rule::in(['stat', 'sub_in', 'sub_out', 'note'])],
            'actions.*.stat_code' => ['required_without:actions.*.type', 'nullable', 'string', 'max:30'],
            'actions.*.player_id' => ['nullable', 'integer'],
            'actions.*.related_player_id' => ['nullable', 'integer'],
            'actions.*.period' => ['nullable', 'integer', 'min:1', 'max:20'],
            'actions.*.minute' => ['nullable', 'integer', 'min:0', 'max:600'],
            'actions.*.value' => ['nullable', 'integer', 'min:1', 'max:99'],
            'actions.*.note' => ['nullable', 'string', 'max:200'],
            'forfeit' => ['sometimes', 'nullable', Rule::in(['win', 'loss'])],
            'duration_minutes' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:600'],
            'shootout' => ['sometimes', 'nullable', 'array'],
            'shootout.score_us' => ['required_with:shootout', 'integer', 'min:0', 'max:99'],
            'shootout.score_them' => ['required_with:shootout', 'integer', 'min:0', 'max:99'],
            'shootout.kicks' => ['required_with:shootout', 'array', 'max:60'],
            'shootout.kicks.*.player_id' => ['required', 'integer'],
            'shootout.kicks.*.scored' => ['required', 'boolean'],
        ]);

        $result = $sheets->save($event, $data, $access->user);
        $event = $result['event'];

        if ($result['first_publish'] || $result['score_changed']) {
            $this->notifier->result($event, $result['score_changed']);
        } elseif ($result['changed_players']) {
            // Mismo marcador, pero cambió la ficha de algunos niños: solo a sus padres.
            $this->notifier->sheetCorrected($event, $result['changed_players']);
        }
        Audit::log('event.match_sheet_saved', $event, [
            'score' => "{$event->score_us}-{$event->score_them}", 'published' => (bool) $event->result_published_at,
        ], $organization->id);

        return response()->json(['data' => array_merge($event->payload(), ['warnings' => $result['warnings']])]);
    }

    /** Para publicar: fecha y hora siempre; en partidos además rival; en partidos y entrenos al menos un convocado. */
    private function publishProblems(string $type, $startsAt, ?string $opponent, int $callups, bool $timePending = false): ?JsonResponse
    {
        $fields = [];
        if (! $startsAt) {
            $fields['starts_at'] = ['La fecha es obligatoria para publicar.'];
        } elseif ($timePending) {
            $fields['starts_at'] = ['La hora es obligatoria para publicar.'];
        }
        if ($type === 'match' && blank($opponent)) {
            $fields['opponent_name'] = ['El rival es obligatorio para publicar.'];
        }
        if ($fields) {
            return ApiError::response('publish_incomplete', 'Para publicar complete: '.implode(' y ', array_map(fn ($f) => $f === 'starts_at' ? ($timePending && $startsAt ? 'la hora' : 'la fecha') : 'el rival', array_keys($fields))).'.', 422, ['fields' => $fields]);
        }
        if (in_array($type, ['match', 'training'], true) && $callups < 1) {
            return ApiError::response('callups_required', 'Para publicar convoque al menos a un jugador.', 422);
        }

        return null;
    }

    private function notOnRoster(int $teamId, array $players): ?JsonResponse
    {
        $roster = TeamPlayer::where('team_id', $teamId)->where('active', true)->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        $ids = array_map(fn ($p) => (int) $p['player_id'], $players);

        return array_diff($ids, $roster) ? ApiError::response('validation_failed', 'Hay jugadores que no están activos en el equipo.', 422) : null;
    }

    /** Entreno abierto: solo jugadores que puede convocar (con no_team, solo los sin equipo). */
    private function notCallable(OrgAccess $access, string $audience, array $players): ?JsonResponse
    {
        $ids = array_map(fn ($p) => (int) $p['player_id'], $players);
        if (! array_diff($ids, $access->openCallablePlayerIds($audience))) {
            return null;
        }

        return ApiError::response('validation_failed', $audience === 'no_team' ? 'Hay jugadores que tienen equipo: este entreno es solo para jugadores sin equipo.' : 'Hay jugadores que no puede convocar.', 422);
    }

    private function rules(Organization $organization, bool $partial = false, string $audience = 'team'): array
    {
        $req = $partial ? 'sometimes' : 'required';
        $open = $audience !== 'team';

        return [
            'audience' => ['sometimes', Rule::in(['team', 'all', 'no_team'])],
            // Entrenos abiertos («Todos los jugadores» / «Sin equipo»): sin equipo y solo entrenos.
            'team_id' => $open ? ['nullable', 'prohibited'] : [$req, 'integer', Rule::exists('teams', 'id')->where('organization_id', $organization->id)->whereNull('deleted_at')],
            'type' => $open ? [$req, Rule::in(['training'])] : [$req, Rule::in(['match', 'training', 'other'])],
            'title' => ['nullable', 'string', 'max:150'],
            'starts_at' => ['sometimes', 'nullable', 'date'],
            'time_pending' => ['sometimes', 'boolean'],
            'ends_at' => ['nullable', 'date', 'after:starts_at'],
            'location' => ['nullable', 'string', 'max:200'],
            'opponent_name' => ['nullable', 'string', 'max:120'],
            'home_away' => ['nullable', Rule::in(['home', 'away', 'neutral'])],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }
}
