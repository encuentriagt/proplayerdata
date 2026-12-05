<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Evaluación del jugador por partido (1–10): táctica, actitud, velocidad, técnica y físico. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('match_player_ratings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('event_id')->constrained()->cascadeOnDelete();
            $table->foreignId('player_id')->constrained()->cascadeOnDelete();
            foreach (['tactics', 'attitude', 'speed', 'technique', 'physical'] as $k) {
                $table->unsignedTinyInteger($k)->nullable();
            }
            $table->foreignId('rated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('notified_at')->nullable(); // aviso al padre (solo la primera vez)
            $table->timestamps();
            $table->unique(['event_id', 'player_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('match_player_ratings');
    }
};
