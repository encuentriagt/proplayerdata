<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Logros del jugador (por equipo). Por ahora solo un logro DE PRUEBA, «Inscrito», para ver el diseño en la App
 * (pedido del dueño, 2026-12-05). Se quita con: DELETE FROM player_achievements WHERE code = 'demo_inscrito'.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('player_achievements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('player_id')->constrained()->cascadeOnDelete();
            $table->foreignId('team_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('code', 40);
            $table->string('title', 60);
            $table->string('description', 160)->nullable();
            $table->string('icon', 30)->default('medal');
            $table->timestamp('awarded_at');
            $table->timestamps();
            $table->unique(['player_id', 'team_id', 'code']);
        });

        // Demo: «Inscrito» para cada jugador en cada equipo, todos los deportes.
        $now = now();
        DB::table('team_players')->join('teams', 'teams.id', '=', 'team_players.team_id')
            ->select('team_players.player_id', 'team_players.team_id', 'teams.name', 'team_players.created_at')
            ->orderBy('team_players.id')
            ->chunk(500, function ($rows) use ($now) {
                DB::table('player_achievements')->insertOrIgnore($rows->map(fn ($r) => [
                    'player_id' => $r->player_id, 'team_id' => $r->team_id, 'code' => 'demo_inscrito',
                    'title' => 'Inscrito', 'description' => 'Forma parte de '.$r->name.'.', 'icon' => 'badge',
                    'awarded_at' => $r->created_at ?? $now, 'created_at' => $now, 'updated_at' => $now,
                ])->all());
            });
    }

    public function down(): void
    {
        Schema::dropIfExists('player_achievements');
    }
};
