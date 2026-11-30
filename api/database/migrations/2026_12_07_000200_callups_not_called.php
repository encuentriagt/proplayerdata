<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Convocatoria: «Convocado / No convocado». Los antiguos «Reserva» pasan a convocados. */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('event_callups')->where('status', 'reserve')->update(['status' => 'called']);
    }

    public function down(): void {}
};
