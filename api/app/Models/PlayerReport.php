<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\URL;

class PlayerReport extends Model
{
    protected $fillable = ['organization_id', 'player_id', 'team_id', 'type', 'title', 'period_start', 'period_end', 'path', 'size', 'batch_id', 'uploaded_by'];

    protected function casts(): array
    {
        return ['period_start' => 'date', 'period_end' => 'date'];
    }

    public function team(): BelongsTo
    {
        return $this->belongsTo(Team::class);
    }

    public function player(): BelongsTo
    {
        return $this->belongsTo(Player::class);
    }

    /** Enlace firmado de 15 minutos para ver el PDF. */
    public function url(): string
    {
        return URL::temporarySignedRoute('files.report', now()->addMinutes(15), ['report' => $this->id]);
    }

    public function payload(): array
    {
        $this->loadMissing('team.sport');

        return [
            'id' => $this->id, 'type' => $this->type, 'title' => $this->title,
            'period' => ['start' => $this->period_start->toDateString(), 'end' => $this->period_end->toDateString()],
            'team' => $this->team ? ['id' => $this->team->id, 'name' => $this->team->name,
                'sport' => ['id' => $this->team->sport->id, 'code' => $this->team->sport->code, 'name' => $this->team->sport->name]] : null,
            'size' => $this->size,
            'created_at' => $this->created_at?->toIso8601String(),
            'url' => $this->url(),
        ];
    }
}
