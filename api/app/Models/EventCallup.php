<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EventCallup extends Model
{
    /** Convocado o no convocado (los «reserve» antiguos se migraron a called). */
    public const STATUSES = ['called', 'not_called'];

    /** Sin estado = convocado; «reserve» (versiones anteriores de la PC) = convocado. */
    public static function normalize(array $rows): array
    {
        return array_map(fn ($p) => ['player_id' => (int) $p['player_id'], 'status' => ($p['status'] ?? 'called') === 'not_called' ? 'not_called' : 'called'], $rows);
    }

    /** Solo los convocados (no los marcados «No convocado»). */
    public function scopeCalled($query)
    {
        return $query->where('status', 'called');
    }

    protected $fillable = ['event_id', 'player_id', 'status', 'guardian_response', 'responded_by', 'responded_at'];

    protected function casts(): array
    {
        return ['responded_at' => 'datetime'];
    }

    public function player(): BelongsTo
    {
        return $this->belongsTo(Player::class);
    }

    public function event(): BelongsTo
    {
        return $this->belongsTo(Event::class);
    }
}
