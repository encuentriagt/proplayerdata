<?php

namespace App\Support;

use App\Models\Organization;
use App\Models\Season;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Temporada actual automática por fechas (decisión del dueño, 2026-12-03):
 * - La actual es la que incluye hoy (hora de Guatemala); si hay varias, la que empezó más tarde.
 *   Si ninguna incluye hoy, se queda la que estaba.
 * - Si el admin la eligió a mano, se respeta hasta que empiece otra temporada después de ese día.
 * - Una sola actual por organización. Sin avisos.
 */
class SeasonAuto
{
    /** Devuelve la temporada que quedó como actual si cambió; null si no hubo cambio. */
    public static function apply(Organization $org, ?CarbonImmutable $today = null): ?Season
    {
        $today ??= CarbonImmutable::now('America/Guatemala')->startOfDay();
        $d = $today->toDateString();
        $cand = Season::where('organization_id', $org->id)->whereNotNull('starts_on')->whereNotNull('ends_on')
            ->whereDate('starts_on', '<=', $d)->whereDate('ends_on', '>=', $d)
            ->orderByDesc('starts_on')->orderByDesc('id')->first();
        if (! $cand) {
            return null;
        }
        $cur = Season::where('organization_id', $org->id)->where('is_current', true)->first();
        if ($cur && $cur->id === $cand->id) {
            return null;
        }
        // Elegida a mano: se respeta mientras no empiece otra temporada después de ese día.
        if ($cur && $cur->current_manual_on && $cand->starts_on->lte($cur->current_manual_on)) {
            return null;
        }
        DB::transaction(function () use ($org, $cand) {
            Season::where('organization_id', $org->id)->update(['is_current' => false, 'current_manual_on' => null]);
            $cand->forceFill(['is_current' => true, 'current_manual_on' => null])->save();
        });
        Audit::log('season.auto_current', $cand, ['name' => $cand->name], $org->id);

        return $cand;
    }
}
