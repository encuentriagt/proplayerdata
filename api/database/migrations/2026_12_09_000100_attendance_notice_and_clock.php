<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * attendances.notified_status: último estado avisado al padre (para saber si el siguiente aviso es rectificación).
 * events.clock: hora de inicio de cada tiempo («Iniciar partido»), igual en cualquier dispositivo.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendances', function (Blueprint $table) {
            $table->string('notified_status', 10)->nullable()->after('lineup_notified_at');
        });
        Schema::table('events', function (Blueprint $table) {
            $table->json('clock')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('attendances', function (Blueprint $table) {
            $table->dropColumn('notified_status');
        });
        Schema::table('events', function (Blueprint $table) {
            $table->dropColumn('clock');
        });
    }
};
