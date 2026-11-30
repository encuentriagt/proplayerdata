<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Attendance extends Model
{
    /** Asiste, no asiste con aviso, lesión, no justificado, llegó tarde. (Los "late" anteriores al 2026-11-25 quedaron como present.) */
    public const STATUSES = ['present', 'excused', 'injured', 'absent', 'late'];

    /** Estados con los que se puede ser titular o suplente. */
    public const ON_FIELD = ['present', 'late'];

    protected $fillable = ['event_id', 'player_id', 'status', 'note', 'is_starter', 'recorded_by'];

    protected function casts(): array
    {
        return ['is_starter' => 'boolean', 'lineup_notified_starter' => 'boolean', 'lineup_notified_at' => 'datetime'];
    }

    public function event(): BelongsTo
    {
        return $this->belongsTo(Event::class);
    }

    public function player(): BelongsTo
    {
        return $this->belongsTo(Player::class);
    }
}
