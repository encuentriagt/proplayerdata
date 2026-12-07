<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Evaluación por partido (v1.40): Técnico, Táctico, Físico, Psicológico, Socioafectivo. attitude/speed se conservan sin uso. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('match_player_ratings', function (Blueprint $table) {
            $table->unsignedTinyInteger('psychological')->nullable()->after('physical');
            $table->unsignedTinyInteger('socio_affective')->nullable()->after('psychological');
        });
    }

    public function down(): void
    {
        Schema::table('match_player_ratings', function (Blueprint $table) {
            $table->dropColumn(['psychological', 'socio_affective']);
        });
    }
};
