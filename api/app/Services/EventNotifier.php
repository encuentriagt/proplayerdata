<?php

namespace App\Services;

use App\Models\Event;
use App\Models\GuardianPlayer;
use App\Models\Player;
use App\Models\PlayerEventStat;
use App\Models\SportStatType;
use App\Models\TeamPlayer;
use Illuminate\Support\Facades\DB;

/** Avisos a padres relacionados con actividades del equipo. Textos con trato de usted. */
final class EventNotifier
{
    public function __construct(private NotificationService $notifications) {}

    /** Equipo de una temporada ya terminada: se corrige sin avisar a nadie (partidos de hace meses). */
    private function seasonClosed(Event $event): bool
    {
        $season = $event->team?->season;

        return $season !== null && ! $season->is_current && $season->ends_on !== null && $season->ends_on->lt(today());
    }

    /**
     * Convocatoria: un aviso por padre y partido. Si dos hijos suyos quedan convocados al mismo partido,
     * recibe UN aviso con ambos nombres. Cada hijo se avisa una sola vez por partido.
     */
    public function callups(Event $event, array $playerIds): void
    {
        if ($this->seasonClosed($event)) {
            return; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team');
        $players = Player::whereIn('id', $playerIds)->get()->keyBy('id');
        $byGuardian = GuardianPlayer::whereIn('player_id', $players->keys())
            ->whereHas('user', fn ($q) => $q->where('status', 'active'))->get()->groupBy('user_id');
        foreach ($byGuardian as $userId => $links) {
            $kids = $links->pluck('player_id')->unique()->sort()->values();
            // No repetir a un hijo ya avisado (p. ej. si se convocó antes por separado).
            $kids = $kids->reject(fn ($pid) => DB::table('notification_logs')->where('user_id', $userId)->where('kind', 'callup')
                ->where('ref_key', "event:{$event->id}:player:{$pid}")->exists())->values();
            if ($kids->isEmpty()) {
                continue;
            }
            $names = $kids->map(fn ($pid) => $players[$pid]->first_name)->all();
            $who = count($names) === 1 ? $names[0].' fue convocado(a)' : implode(' y ', $names).' fueron convocados';
            $sent = $this->notifications->notify(
                [$userId],
                'callup',
                "event:{$event->id}:players:".$kids->implode(','),
                'Convocatoria: '.$event->groupName(),
                "{$who} para {$event->displayTitle()} el ".$this->when($event).'.',
                ['event_id' => $event->id, 'team_id' => $event->team_id, 'player_ids' => $kids->implode(','),
                    'child_name' => implode(' y ', $names)] + (count($names) === 1 ? ['player_id' => $kids[0]] : []),
                $event->organization_id,
                count($names) === 1 ? $kids[0] : null,
            );
            if ($sent) {
                foreach ($kids as $pid) {
                    DB::table('notification_logs')->insertOrIgnore(['user_id' => $userId, 'kind' => 'callup', 'ref_key' => "event:{$event->id}:player:{$pid}", 'sent_at' => now()]);
                }
            }
        }
    }

    /**
     * Entrenos programados (uno o una serie): UN aviso por padre de los convocados, sin nombres de jugadores.
     * "Se programaron 8 entrenos de Sub-12: lunes y miércoles, 5:30 p. m., del 2 de diciembre al 23 de diciembre."
     */
    public function trainingsScheduled(\Illuminate\Support\Collection $events, array $playerIds, string $refKey): int
    {
        if ($events->isNotEmpty() && $this->seasonClosed($events->first())) {
            return 0;
        }
        $events = $events->sortBy('starts_at')->values();
        $first = $events->first();
        if (! $first || ! $playerIds) {
            return 0;
        }
        $first->loadMissing('team');
        $hora = $this->clock($first->starts_at);
        // «de Sub-12» o, en entrenos abiertos, «(Todos los jugadores)».
        $group = $first->isOpen() ? '('.$first->groupName().')' : 'de '.$first->groupName();
        if ($events->count() === 1) {
            $body = "Se programó un entreno {$group}: ".$first->starts_at->locale('es')->translatedFormat('l j \d\e F').", {$hora}"; // la hora ya termina en "a. m." / "p. m."
        } else {
            $names = [1 => 'lunes', 2 => 'martes', 3 => 'miércoles', 4 => 'jueves', 5 => 'viernes', 6 => 'sábado', 7 => 'domingo'];
            $days = $events->map(fn ($e) => $e->starts_at->isoWeekday())->unique()->sort()->map(fn ($d) => $names[$d])->values()->all();
            $dias = count($days) < 2 ? implode('', $days) : implode(', ', array_slice($days, 0, -1)).' y '.end($days);
            $d = fn ($e) => $e->starts_at->locale('es')->translatedFormat('j \d\e F');
            $body = "Se programaron {$events->count()} entrenos {$group}: {$dias}, {$hora}, del {$d($first)} al {$d($events->last())}.";
        }

        return $this->notifications->notify(
            $this->guardiansOf($playerIds),
            'trainings',
            $refKey,
            'Entrenos: '.$first->groupName(),
            $body,
            ['team_id' => $first->team_id, 'event_id' => $first->id, 'series_id' => $first->series_id, 'count' => $events->count()],
            $first->organization_id,
        );
    }

    /**
     * Cancelación de una serie de entrenos: UN aviso por padre de los convocados.
     * «Se cancelaron N entrenos de Sub-12: lunes y miércoles, del 2 de diciembre al 23 de diciembre.»
     */
    public function seriesCancelled(\Illuminate\Support\Collection $events, array $playerIds, string $seriesId): int
    {
        if ($events->isEmpty() || $this->seasonClosed($events->first())) {
            return 0;
        }
        $events = $events->sortBy('starts_at')->values();
        $first = $events->first();
        if (! $playerIds) {
            return 0;
        }
        $first->loadMissing('team');
        $group = $first->isOpen() ? '('.$first->groupName().')' : 'de '.$first->groupName();
        $d = fn ($e) => $e->starts_at->locale('es')->translatedFormat('j \d\e F');
        if ($events->count() === 1) {
            $body = "Se canceló un entreno {$group}: {$d($first)}.";
        } else {
            $names = [1 => 'lunes', 2 => 'martes', 3 => 'miércoles', 4 => 'jueves', 5 => 'viernes', 6 => 'sábado', 7 => 'domingo'];
            $days = $events->map(fn ($e) => $e->starts_at->isoWeekday())->unique()->sort()->map(fn ($d) => $names[$d])->values()->all();
            $dias = count($days) < 2 ? implode('', $days) : implode(', ', array_slice($days, 0, -1)).' y '.end($days);
            $body = "Se cancelaron {$events->count()} entrenos {$group}: {$dias}, del {$d($first)} al {$d($events->last())}.";
        }

        return $this->notifications->notify(
            $this->guardiansOf($playerIds),
            'event_cancelled',
            "series:{$seriesId}:cancelled:".now()->format('YmdHisu'),
            $first->groupName(),
            $body,
            ['team_id' => $first->team_id, 'event_id' => $first->id, 'series_id' => $seriesId, 'count' => $events->count()],
            $first->organization_id,
        );
    }

    private function clock(\DateTimeInterface $t): string
    {
        $c = \Illuminate\Support\Carbon::instance($t);

        return $c->format('g:i').($c->hour < 12 ? ' a. m.' : ' p. m.');
    }

    /**
     * Marcador en vivo: a los padres de los convocados. Si anotó su hijo: "¡Gol de Ana!"; si anotó otro
     * jugador del equipo: "¡Gol de {equipo}!" (no se comparten nombres de otros niños); rival: "Gol de {rival}."
     */
    public function liveScore(Event $event, string $side, ?int $scorerId): int
    {
        if ($this->seasonClosed($event)) {
            return 0; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team');
        $called = \App\Models\EventCallup::where('event_id', $event->id)->called()->pluck('player_id')->map(fn ($i) => (int) $i)->all();
        if (! $called) {
            return 0;
        }
        $team = $event->team->name;
        $rival = $event->opponent_name ?: 'el rival';
        $score = "{$team} {$event->live_score_us} – {$event->live_score_them} {$rival}";
        $ref = "event:{$event->id}:live:{$event->live_score_us}-{$event->live_score_them}";
        $base = ['event_id' => $event->id, 'team_id' => $event->team_id, 'team_name' => $team, 'opponent_name' => (string) $event->opponent_name,
            'score_us' => $event->live_score_us, 'score_them' => $event->live_score_them, 'side' => $side];
        $sent = 0;
        $scorerParents = [];
        if ($side === 'us' && $scorerId) {
            $scorer = Player::find($scorerId);
            $scorerParents = $this->guardiansOf([$scorerId]);
            $sent += $this->notifications->notify($scorerParents, 'live_score', $ref, "¡Gol de {$scorer->first_name}!", $score,
                $base + ['player_id' => $scorerId, 'child_name' => $scorer->first_name], $event->organization_id, $scorerId);
        }
        $others = array_values(array_diff($this->guardiansOf($called), $scorerParents));
        $title = $side === 'us' ? "¡Gol de {$team}!" : "Gol de {$rival}.";

        return $sent + $this->notifications->notify($others, 'live_score', $ref, $title, $score, $base, $event->organization_id);
    }

    /**
     * Alineación: un aviso por jugador marcado titular/suplente que aún no se avisó o que cambió.
     * Devuelve [jugadores avisados, sin cambios].
     */
    public function lineup(Event $event): array
    {
        if ($this->seasonClosed($event)) {
            return [0, 0]; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team');
        $rows = \App\Models\Attendance::with('player')->where('event_id', $event->id)->whereNotNull('is_starter')
            ->whereIn('status', \App\Models\Attendance::ON_FIELD)->get();
        $body = $this->matchLine($event);
        $notified = 0;
        $unchanged = 0;
        foreach ($rows as $a) {
            if ($a->lineup_notified_starter === $a->is_starter) {
                $unchanged++;

                continue;
            }
            $name = $a->player?->first_name ?? 'Su hijo';
            $what = $a->is_starter ? 'empieza de titular' : 'empieza en la banca';
            $title = $a->lineup_notified_starter === null ? "{$name} {$what}" : "Cambio: {$name} ahora {$what}";
            $this->notifications->notify(
                $this->guardiansOf([$a->player_id]), 'lineup',
                "event:{$event->id}:lineup:{$a->player_id}:".now()->format('YmdHisu'),
                $title, $body,
                ['event_id' => $event->id, 'team_id' => $event->team_id, 'player_id' => $a->player_id, 'child_name' => $name,
                    'is_starter' => $a->is_starter ? 'true' : 'false', 'team_name' => $event->team->name, 'opponent_name' => (string) $event->opponent_name,
                    'starts_at' => $event->starts_at?->toIso8601String(), 'location' => (string) $event->location],
                $event->organization_id, $a->player_id,
            );
            $a->forceFill(['lineup_notified_starter' => $a->is_starter, 'lineup_notified_at' => now()])->save();
            $notified++;
        }

        return [$notified, $unchanged];
    }

    /**
     * «Ana ya tiene su evaluación del partido vs Liceo Norte» (una vez por niño y partido).
     * En entrenos: «Ana ya tiene su evaluación del entreno del {fecha}» / «Se actualizó la evaluación…».
     */
    public function ratingAvailable(Event $event, array $playerIds, bool $updated = false): int
    {
        if ($this->seasonClosed($event)) {
            return 0;
        }
        $event->loadMissing('team');
        $training = $event->type === 'training';
        if ($training) {
            $cuando = 'del entreno del '.$event->starts_at->locale('es')->translatedFormat('j \d\e F');
            $body = trim($event->groupName().' · '.$event->starts_at->locale('es')->translatedFormat('j \d\e F'), ' ·');
        } else {
            $rival = $event->opponent_name ?: 'el rival';
            $cuando = "del partido vs {$rival}";
            $body = "{$event->team->name} vs {$rival}";
        }
        $sent = 0;
        foreach (Player::whereIn('id', $playerIds)->get() as $p) {
            $sent += $this->notifications->notify(
                $this->guardiansOf([$p->id]), 'player_rating', "event:{$event->id}:rating:{$p->id}".($updated ? ':'.now()->format('YmdHisu') : ''),
                $updated ? "Se actualizó la evaluación de {$p->first_name} {$cuando}" : "{$p->first_name} ya tiene su evaluación {$cuando}",
                $body,
                ['event_id' => $event->id, 'team_id' => $event->team_id, 'player_id' => $p->id, 'child_name' => $p->first_name],
                $event->organization_id, $p->id,
            );
        }

        return $sent;
    }

    /** Tarjeta en vivo a los padres de ese jugador. */
    public function liveCard(Event $event, int $playerId, string $card, ?int $minute): int
    {
        if ($this->seasonClosed($event)) {
            return 0;
        }
        $event->loadMissing('team');
        $p = Player::find($playerId);
        if (! $p) {
            return 0;
        }
        $rival = $event->opponent_name ?: 'rival por confirmar';
        $color = $card === 'red' ? 'roja' : 'amarilla';

        return $this->notifications->notify(
            $this->guardiansOf([$p->id]), 'live_card', "event:{$event->id}:card:{$p->id}:".now()->format('YmdHisu'),
            "{$p->first_name} recibió tarjeta {$color}".($minute !== null ? " (min. {$minute})" : ''),
            "{$event->team->name} vs {$rival}",
            ['event_id' => $event->id, 'team_id' => $event->team_id, 'player_id' => $p->id, 'child_name' => $p->first_name,
                'card' => $card, 'minute' => $minute ?? '', 'team_name' => $event->team->name, 'opponent_name' => (string) $event->opponent_name],
            $event->organization_id, $p->id,
        );
    }

    /** Cambio en el partido: «Luis entró al partido» / «Ana salió del partido · Jugó 25 minutos». */
    public function substitution(Event $event, int $subId, int $inId, int $outId, int $minute, int $minutesOut): int
    {
        if ($this->seasonClosed($event)) {
            return 0; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team');
        $rival = $event->opponent_name ?: 'rival por confirmar';
        $match = "{$event->team->name} vs {$rival}";
        $players = Player::whereIn('id', [$inId, $outId])->get()->keyBy('id');
        $sent = 0;
        foreach ([[$inId, 'in'], [$outId, 'out']] as [$pid, $dir]) {
            if (! $p = $players->get($pid)) {
                continue;
            }
            [$title, $body] = $dir === 'in'
                ? ["{$p->first_name} entró al partido", "{$match} · minuto {$minute}"]
                : ["{$p->first_name} salió del partido", 'Jugó '.$minutesOut.' '.($minutesOut === 1 ? 'minuto' : 'minutos')." · {$match}"];
            $sent += $this->notifications->notify(
                $this->guardiansOf([$pid]), 'substitution', "event:{$event->id}:sub:{$subId}:{$dir}",
                $title, $body,
                ['event_id' => $event->id, 'team_id' => $event->team_id, 'player_id' => $pid, 'child_name' => $p->first_name,
                    'direction' => $dir, 'minute' => $minute, 'minutes_played' => $dir === 'out' ? $minutesOut : ''],
                $event->organization_id, $pid,
            );
        }

        return $sent;
    }

    /** No convocado: aviso a sus padres una sola vez por partido («Ana no fue convocada»). */
    public function notCalled(Event $event, array $playerIds): int
    {
        if ($this->seasonClosed($event)) {
            return 0; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team');
        $sent = 0;
        foreach (Player::whereIn('id', $playerIds)->get() as $p) {
            $sent += $this->notifications->notify(
                $this->guardiansOf([$p->id]), 'not_called', "event:{$event->id}:not_called:{$p->id}",
                "{$p->first_name} no fue ".$this->gendered($p, 'convocado'), $this->matchLine($event),
                $this->callupData($event, $p, false), $event->organization_id, $p->id,
            );
        }

        return $sent;
    }

    /** Rectificación de convocatoria en un partido publicado. Devuelve cuántos padres se avisaron. */
    public function callupCorrection(Event $event, array $playerIds, bool $nowCalled): int
    {
        if ($this->seasonClosed($event)) {
            return 0; // temporada terminada: correcciones sin avisos
        }
        if (! $playerIds) {
            return 0;
        }
        $event->loadMissing('team');
        $sent = 0;
        foreach (Player::whereIn('id', $playerIds)->get() as $p) {
            $what = $nowCalled ? 'ahora sí está '.$this->gendered($p, 'convocado') : 'ya no está '.$this->gendered($p, 'convocado');
            $sent += $this->notifications->notify(
                $this->guardiansOf([$p->id]), 'callup_correction', "event:{$event->id}:correction:{$p->id}:".now()->format('YmdHisu'),
                "Rectificación: {$p->first_name} {$what}", $this->matchLine($event),
                $this->callupData($event, $p, $nowCalled), $event->organization_id, $p->id,
            );
            if ($nowCalled) {
                // Ya quedó avisado como convocado: la convocatoria normal no se repite.
                foreach ($this->guardiansOf([$p->id]) as $uid) {
                    DB::table('notification_logs')->insertOrIgnore(['user_id' => $uid, 'kind' => 'callup', 'ref_key' => "event:{$event->id}:player:{$p->id}", 'sent_at' => now()]);
                }
            }
        }

        return $sent;
    }

    private function callupData(Event $event, Player $p, bool $called): array
    {
        return ['event_id' => $event->id, 'team_id' => $event->team_id, 'player_id' => $p->id, 'child_name' => $p->first_name,
            'called' => $called ? 'true' : 'false', 'team_name' => $event->team->name, 'opponent_name' => (string) $event->opponent_name,
            'starts_at' => $event->starts_at?->toIso8601String(), 'location' => (string) $event->location];
    }

    /** «Sub-15 vs Liceo Norte · sáb 28 de nov, 10:00 · Campo Central» */
    private function matchLine(Event $event): string
    {
        $rival = $event->opponent_name ?: 'rival por confirmar';
        $when = $event->starts_at ? str_replace('.', '', $event->starts_at->locale('es')->translatedFormat('D j \d\e M, H:i')) : 'hora por confirmar';

        return implode(' · ', array_filter(["{$event->team->name} vs {$rival}", $when, $event->location]));
    }

    private function gendered(Player $p, string $word): string
    {
        return match ($p->gender) {
            'female' => substr($word, 0, -1).'a',
            'male' => $word,
            default => $word.'(a)',
        };
    }

    /** Cambio de fecha/lugar o cancelación: a los padres de toda la plantilla activa. */
    public function changed(Event $event, bool $cancelled): void
    {
        if ($this->seasonClosed($event)) {
            return; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team');
        $kind = $cancelled ? 'event_cancelled' : 'event_changed';
        $ref = "event:{$event->id}:".($cancelled ? 'cancelled' : $event->starts_at->format('YmdHi').':'.md5((string) $event->location));
        $body = $cancelled
            ? "Se canceló {$event->displayTitle()} del ".$this->when($event).'.'
            : "{$event->displayTitle()} cambió: ahora es el ".$this->when($event).($event->location ? " en {$event->location}" : '').'.';

        $this->notifications->notify(
            $this->guardiansOf($this->activeRoster($event)),
            $kind, $ref, $event->groupName(), $body,
            ['event_id' => $event->id, 'team_id' => $event->team_id],
            $event->organization_id,
        );
    }

    /**
     * Resultado publicado: un aviso por jugador de la plantilla activa (personalizado si jugó).
     * Si se corrige la ficha sin cambiar el marcador, no se repite el aviso.
     */
    public function result(Event $event, bool $corrected): void
    {
        if ($this->seasonClosed($event)) {
            return; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team.sport');
        $score = "{$event->score_us}-{$event->score_them}".($event->shootout_us !== null ? "p{$event->shootout_us}-{$event->shootout_them}" : '');
        $headline = $event->team->name.' '.$event->score_us.'–'.$event->score_them.($event->opponent_name ? ' '.$event->opponent_name : '')
            .($event->shootout_us !== null ? " ({$event->shootout_us}–{$event->shootout_them} en penales)" : '');
        if ($event->forfeit) {
            $rival = $event->opponent_name ?: 'el rival';
            $headline = $event->forfeit === 'win'
                ? "{$event->team->name} ganó por default {$event->score_us}–{$event->score_them} a {$rival}"
                : "{$event->team->name} perdió por default {$event->score_us}–{$event->score_them} ante {$rival}";
        }
        $names = SportStatType::where('sport_id', $event->team->sport_id)->pluck('name', 'code');
        $stats = PlayerEventStat::where('event_id', $event->id)->get()->keyBy('player_id');

        foreach (Player::whereIn('id', $this->activeRoster($event))->get() as $player) {
            $line = $headline.'.';
            if ($s = $stats->get($player->id)) {
                [$parts, $mins] = $this->childDetail($event, $s, $names);
                if ($parts) {
                    $line .= ' '.$player->first_name.': '.implode(', ', $parts).'.';
                }
                if ($mins) {
                    $line .= ' '.$player->first_name.' '.$mins.'.';
                } elseif (! $parts) {
                    $line .= ' '.$player->first_name.' jugó.';
                }
            }

            $this->notifications->notify(
                $this->guardiansOf([$player->id]),
                'match_result',
                "event:{$event->id}:score:{$score}:player:{$player->id}",
                ($corrected ? 'Resultado corregido: ' : 'Resultado: ').$event->displayTitle(),
                $line,
                ['event_id' => $event->id, 'player_id' => $player->id, 'team_id' => $event->team_id],
                $event->organization_id,
                $player->id,
            );
        }
    }

    /** Estadísticas («1 tarjeta amarilla») y minutos («jugó 45 minutos» / «jugó todo el partido (90')») de un niño. */
    private function childDetail(Event $event, PlayerEventStat $s, $names): array
    {
        $parts = [];
        foreach ((array) $s->stats as $code => $n) {
            if ($n > 0 && isset($names[$code])) {
                $parts[] = $n.' '.mb_strtolower($names[$code]);
            }
        }
        // Duración real (cronómetro / ficha); si no hay, la reglamentaria.
        $full = $event->duration_minutes ?: ($event->team->sport->periods && $event->team->sport->period_minutes ? $event->team->sport->periods * $event->team->sport->period_minutes : null);
        $mins = $s->minutes_played ? ($full && $s->minutes_played >= $full ? "jugó todo el partido ({$s->minutes_played}')" : "jugó {$s->minutes_played} minutos") : null;

        return [$parts, $mins];
    }

    /**
     * Corrección de una ficha publicada sin cambio de marcador: aviso solo a los padres de los niños con cambios.
     * «Se corrigió la ficha de Ana vs Liceo Norte: 1 tarjeta amarilla, jugó 45 minutos.»
     */
    public function sheetCorrected(Event $event, array $playerIds): int
    {
        if ($this->seasonClosed($event)) {
            return 0;
        }
        $event->loadMissing('team.sport');
        $names = SportStatType::where('sport_id', $event->team->sport_id)->pluck('name', 'code');
        $stats = PlayerEventStat::where('event_id', $event->id)->whereIn('player_id', $playerIds)->get()->keyBy('player_id');
        $rival = $event->opponent_name ?: 'el rival';
        $sent = 0;
        foreach (Player::whereIn('id', $playerIds)->get() as $p) {
            $detail = [];
            if ($s = $stats->get($p->id)) {
                [$parts, $mins] = $this->childDetail($event, $s, $names);
                $detail = array_merge($parts, $mins ? [$mins] : []);
            }
            $body = "Se corrigió la ficha de {$p->first_name} vs {$rival}: ".($detail ? implode(', ', $detail) : 'ya no registra participación').'.';
            $sent += $this->notifications->notify(
                $this->guardiansOf([$p->id]), 'match_result', "event:{$event->id}:sheetfix:{$p->id}:".now()->format('YmdHisu'),
                'Ficha corregida: '.$event->displayTitle(), $body,
                ['event_id' => $event->id, 'player_id' => $p->id, 'team_id' => $event->team_id, 'corrected' => 'true'],
                $event->organization_id, $p->id,
            );
        }

        return $sent;
    }

    /**
     * Asistencia de un partido publicado: un aviso por jugador a sus padres ("Ana: Asiste").
     * Si se corrige, solo avisa a quienes les cambió el estado; volver a un estado anterior también avisa.
     */
    public function attendance(Event $event, array $playerIds, bool $onlyInjuries = false): int
    {
        if ($this->seasonClosed($event)) {
            return 0; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team');
        $labels = ['present' => 'Asiste', 'excused' => 'No asiste (con aviso)', 'injured' => 'Lesión', 'absent' => 'No asiste (sin justificar)', 'late' => 'Llegó tarde'];
        $rows = \App\Models\Attendance::with('player')->where('event_id', $event->id)->whereIn('player_id', $playerIds)->get();
        $sent = 0;
        foreach ($rows as $a) {
            // «Lesión» = no asiste por estar lesionado (lo justificó el padre): aviso normal, no urgente.
            if (! $a->player || ! isset($labels[$a->status]) || $onlyInjuries) {
                continue;
            }
            $name = $a->player->first_name;
            $prefix = "event:{$event->id}:att:{$a->player_id}:";
            // Un solo aviso con asistencia y titular/suplente. Si ya se había avisado y cambia: rectificación.
            $role = $a->is_starter === null ? null : ($a->is_starter ? 'Titular' : 'Suplente');
            $label = $labels[$a->status].($role ? ' · '.$role : '');
            if ($a->notified_status === $a->status && $a->lineup_notified_starter === $a->is_starter) {
                continue; // nada nuevo que contar
            }
            if ($a->notified_status === $a->status && $role) {
                [$title, $body] = ['Asistencia: '.$event->displayTitle(), "{$name}: ahora va de {$role}."];
            } elseif ($a->notified_status !== null) {
                $verb = ['present' => 'asiste', 'late' => 'llegó tarde', 'excused' => 'no asiste (con aviso)', 'absent' => 'no asiste (sin justificar)', 'injured' => 'no asiste por lesión'][$a->status];
                [$title, $body] = ['Rectificación de asistencia: '.$event->displayTitle(), "Rectificación: {$name} {$verb}".($role ? ' · '.$role : '').'.'];
            } else {
                [$title, $body] = ['Asistencia: '.$event->displayTitle(), "{$name}: {$label}."];
            }
            $sent += $this->notifications->notify(
                $this->guardiansOf([$a->player_id]), 'attendance', $prefix.$a->status.':'.now()->format('YmdHisu'),
                $title, $body,
                ['event_id' => $event->id, 'player_id' => $a->player_id, 'team_id' => $event->team_id, 'status' => $a->status,
                    'is_starter' => $a->is_starter === null ? '' : ($a->is_starter ? 'true' : 'false')],
                $event->organization_id, $a->player_id,
            );
            $a->forceFill(['notified_status' => $a->status, 'lineup_notified_starter' => $a->is_starter]
                + ($a->is_starter !== null ? ['lineup_notified_at' => now()] : []))->save();
        }

        return $sent;
    }

    private function activeRoster(Event $event): array
    {
        if ($event->isOpen()) {
            return \App\Models\EventCallup::where('event_id', $event->id)->called()->pluck('player_id')->all(); // entreno abierto: sus convocados
        }

        return TeamPlayer::where('team_id', $event->team_id)->where('active', true)->pluck('player_id')->all();
    }

    /**
     * Partido publicado: aviso opcional al staff suscrito (admins de la organización y super admins).
     * No avisa a quien lo publicó. Una sola vez por partido.
     */
    public function matchPublished(Event $event, ?int $actorId): int
    {
        if ($this->seasonClosed($event)) {
            return 0; // temporada terminada: correcciones sin avisos
        }
        $event->loadMissing('team', 'organization');
        $users = array_values(array_diff(\App\Support\StaffAlerts::recipients($event->organization_id), [(int) $actorId]));
        if (! $users) {
            return 0;
        }
        $called = \App\Models\EventCallup::where('event_id', $event->id)->called()->count();

        return $this->notifications->notify(
            $users,
            'match_published',
            "event:{$event->id}:published",
            'Partido publicado: '.$event->displayTitle(),
            "{$event->organization->name}: {$this->when($event)}. Convocados: {$called}.",
            ['event_id' => $event->id, 'team_id' => $event->team_id],
            $event->organization_id,
        );
    }

    private function guardiansOf(array $playerIds): array
    {
        return GuardianPlayer::whereIn('player_id', $playerIds)
            ->whereHas('user', fn ($q) => $q->where('status', 'active'))
            ->pluck('user_id')->unique()->values()->all();
    }

    private function when(Event $event): string
    {
        return $event->starts_at->locale('es')->translatedFormat('l j \d\e F \a \l\a\s g:i a');
    }
}
