<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** En deportes con goles, la estadística «assist» se llama «Asistencia de gol» (no confundir con la asistencia a la práctica). */
return new class extends Migration
{
    public function up(): void
    {
        $goalSports = DB::table('sport_stat_types')->where('code', 'goal')->pluck('sport_id');
        DB::table('sport_stat_types')->where('code', 'assist')->whereIn('sport_id', $goalSports)->update(['name' => 'Asistencia de gol', 'updated_at' => now()]);
    }

    public function down(): void
    {
        DB::table('sport_stat_types')->where('code', 'assist')->where('name', 'Asistencia de gol')->update(['name' => 'Asistencia']);
    }
};
