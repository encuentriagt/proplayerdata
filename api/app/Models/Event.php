<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Event extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'organization_id', 'team_id', 'audience', 'series_id', 'type', 'title', 'starts_at', 'time_pending', 'ends_at', 'location',
        'opponent_name', 'home_away', 'status', 'score_us', 'score_them', 'shootout_us', 'shootout_them', 'shootout_kicks', 'live_score_us', 'live_score_them', 'live_updated_at', 'result_published_at', 'published_at', 'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'starts_at' => 'datetime', 'ends_at' => 'datetime', 'result_published_at' => 'datetime', 'published_at' => 'datetime', 'time_pending' => 'boolean', 'clock' => 'array',
            'score_us' => 'integer', 'score_them' => 'integer',
            'shootout_us' => 'integer', 'shootout_them' => 'integer', 'shootout_kicks' => 'array',
            'live_score_us' => 'integer', 'live_score_them' => 'integer', 'live_updated_at' => 'datetime',
        ];
    }

    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public function team(): BelongsTo
    {
        return $this->belongsTo(Team::class)->withTrashed();
    }

    public function callups(): HasMany
    {
        return $this->hasMany(EventCallup::class);
    }

    public function attendances(): HasMany
    {
        return $this->hasMany(Attendance::class);
    }

    public function lineup(): HasMany
    {
        return $this->hasMany(MatchLineup::class);
    }

    public function actions(): HasMany
    {
        return $this->hasMany(MatchAction::class);
    }

    public function playerStats(): HasMany
    {
        return $this->hasMany(PlayerEventStat::class);
    }

    /** Si al crear no se indica published_at, la actividad nace publicada (borrador solo cuando se pide). */
    protected static function booted(): void
    {
        static::creating(function (Event $e) {
            if (! array_key_exists('published_at', $e->getAttributes())) {
                $e->published_at = now();
            }
        });
    }

    /** Marcador en vivo notificado; null antes del primer "Notificar" o cuando ya hay resultado final. */
    public function livePayload(): ?array
    {
        if ($this->live_updated_at === null || $this->result_published_at !== null || $this->status === 'cancelled') {
            return null;
        }

        return ['score_us' => $this->live_score_us, 'score_them' => $this->live_score_them, 'updated_at' => $this->live_updated_at->toIso8601String()];
    }

    /** "1–1 (4–3 en penales)" o "2–1". */
    public function scoreText(): string
    {
        $t = "{$this->score_us}–{$this->score_them}";

        return $this->shootout_us !== null ? $t." ({$this->shootout_us}–{$this->shootout_them} en penales)" : $t;
    }

    /** Entrenos abiertos (sin equipo): a quién va dirigido. */
    public const AUDIENCE_NAMES = ['all' => 'Todos los jugadores', 'no_team' => 'Sin equipo'];

    /** Entreno sin equipo («Todos los jugadores» o «Sin equipo»). */
    public function isOpen(): bool
    {
        return $this->team_id === null;
    }

    /** Nombre del grupo: el equipo o «Todos los jugadores» / «Sin equipo». */
    public function groupName(): string
    {
        return $this->isOpen() ? (self::AUDIENCE_NAMES[$this->audience] ?? 'Entrenamiento') : (string) $this->team?->name;
    }

    public function isDraft(): bool
    {
        return $this->published_at === null;
    }

    /** Solo actividades publicadas (lo que ve la App). */
    public function scopePublished($query)
    {
        return $query->whereNotNull('published_at');
    }

    public function displayTitle(): string
    {
        if ($this->title) {
            return $this->title;
        }

        $team = $this->team?->name;

        return match ($this->type) {
            // "{equipo} vs {rival}", igual en la PC, la App y los avisos.
            'match' => $team
                ? $team.($this->opponent_name ? ' vs '.$this->opponent_name : ' · Partido')
                : 'Partido'.($this->opponent_name ? ' vs '.$this->opponent_name : ''),
            'training' => 'Entrenamiento',
            default => 'Actividad',
        };
    }

    /**
     * Minutos jugados según el cronómetro: suma de (pausa − inicio) de cada tiempo terminado,
     * redondeada al minuto más cercano. null si el reloj no se usó o no se terminó ningún tiempo.
     */
    public function clockMinutes(): ?int
    {
        $secs = 0;
        foreach ($this->clock['periods'] ?? [] as $p) {
            if (! empty($p['started_at']) && ! empty($p['paused_at'])) {
                $secs += max(0, \Carbon\Carbon::parse($p['paused_at'])->getTimestamp() - \Carbon\Carbon::parse($p['started_at'])->getTimestamp());
            }
        }

        return $secs > 0 ? (int) round($secs / 60) : null;
    }

    public function payload(): array
    {
        return [
            'id' => $this->id,
            'team_id' => $this->team_id,
            'team_name' => $this->relationLoaded('team') ? $this->team?->name : null,
            'audience' => $this->audience ?? 'team', // team | all | no_team
            'audience_name' => $this->isOpen() ? $this->groupName() : null, // «Todos los jugadores» / «Sin equipo»
            'type' => $this->type,
            'title' => $this->title,
            'display_title' => $this->displayTitle(),
            'starts_at' => $this->starts_at?->toIso8601String(),
            'time_pending' => (bool) $this->time_pending,
            'series_id' => $this->series_id,
            'ends_at' => $this->ends_at?->toIso8601String(),
            'location' => $this->location,
            'opponent_name' => $this->opponent_name,
            'home_away' => $this->home_away,
            'status' => $this->status,
            'is_draft' => $this->isDraft(),
            'published_at' => $this->published_at?->toIso8601String(),
            'score_us' => $this->score_us,
            'score_them' => $this->score_them,
            'forfeit' => $this->forfeit, // win | loss | null: «Ganado/Perdido por default»
            'duration_minutes' => $this->duration_minutes, // duración real (cronómetro), null si no se usó
            // Penales (solo si el partido terminó empatado y se cobraron). kicks: [{player_id, scored}] en orden.
            'shootout' => $this->shootout_us !== null ? ['score_us' => $this->shootout_us, 'score_them' => $this->shootout_them, 'kicks' => $this->shootout_kicks ?? []] : null,
            'live' => $this->livePayload(),
            'result_published_at' => $this->result_published_at?->toIso8601String(),
            'notes' => $this->notes,
        ];
    }
}
