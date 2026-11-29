<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Marcador en vivo: el último que el coach "notificó" durante el partido (no hay consultas automáticas). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('events', function (Blueprint $table) {
            $table->unsignedTinyInteger('live_score_us')->nullable()->after('shootout_kicks');
            $table->unsignedTinyInteger('live_score_them')->nullable()->after('live_score_us');
            $table->timestamp('live_updated_at')->nullable()->after('live_score_them');
        });
    }

    public function down(): void
    {
        Schema::table('events', function (Blueprint $table) {
            $table->dropColumn(['live_score_us', 'live_score_them', 'live_updated_at']);
        });
    }
};
