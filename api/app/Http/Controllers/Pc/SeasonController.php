<?php

namespace App\Http\Controllers\Pc;

use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Models\Season;
use App\Support\Audit;
use App\Support\OrgAccess;
use App\Support\SeasonAuto;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SeasonController extends Controller
{
    /** ?mine=1: la actual y las temporadas donde el miembro tiene o tuvo equipos (sin futuras); la actual primero. */
    public function index(Request $request, Organization $organization, OrgAccess $access): JsonResponse
    {
        $q = $organization->seasons();
        if ($request->boolean('mine')) {
            $mine = \App\Models\Team::whereIn('id', $access->teamIds() ?: [0])->whereNotNull('season_id')->pluck('season_id');
            $q->where(fn ($w) => $w->where('is_current', true)
                ->orWhere(fn ($x) => $x->whereIn('id', $mine)->where('starts_on', '<=', today())));
            $q->orderByDesc('is_current');
        }

        return response()->json(['data' => $q->orderByDesc('starts_on')->get()->map->payload()]);
    }

    /** Vista previa para el formulario: el ciclo y el mensaje al elegir las fechas (misma regla que al guardar). */
    public function cycle(Request $request, Organization $organization): JsonResponse
    {
        $data = $request->validate([
            'starts_on' => ['required', 'date'],
            'ends_on' => ['required', 'date', 'after_or_equal:starts_on'],
        ]);

        return response()->json(['data' => Season::cycleInfo($data['starts_on'], $data['ends_on'])]);
    }

    public function store(Request $request, Organization $organization, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->isAdmin());
        $data = $this->validated($request);

        $manual = ! empty($data['is_current']);
        $season = DB::transaction(function () use ($organization, $data, $manual) {
            if ($manual) {
                $organization->seasons()->update(['is_current' => false, 'current_manual_on' => null]);
                $data['current_manual_on'] = now('America/Guatemala')->toDateString();
            }

            return $organization->seasons()->create($data);
        });
        if (! $manual) {
            SeasonAuto::apply($organization); // ¿la nueva incluye hoy?
        }
        Audit::log('season.created', $season, ['name' => $season->name], $organization->id);

        return response()->json(['data' => $season->payload()], 201);
    }

    public function update(Request $request, Organization $organization, Season $season, OrgAccess $access): JsonResponse
    {
        $access->authorize($access->isAdmin());
        $data = $this->validated($request, true);

        $manual = ! empty($data['is_current']);
        DB::transaction(function () use ($organization, $season, $data, $manual) {
            if ($manual) {
                // Elegida a mano: se respeta hasta que empiece otra temporada.
                $organization->seasons()->whereKeyNot($season->id)->update(['is_current' => false, 'current_manual_on' => null]);
                $data['current_manual_on'] = now('America/Guatemala')->toDateString();
            }
            $season->update($data);
        });
        if (! $manual && (array_key_exists('starts_on', $data) || array_key_exists('ends_on', $data))) {
            SeasonAuto::apply($organization);
        }
        Audit::log('season.updated', $season, [], $organization->id);

        return response()->json(['data' => $season->fresh()->payload()]);
    }

    private function validated(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'name' => [$req, 'string', 'min:2', 'max:60'],
            'starts_on' => ['nullable', 'date'],
            'ends_on' => ['nullable', 'date', 'after_or_equal:starts_on'],
            'is_current' => ['sometimes', 'boolean'],
        ]);
    }
}
