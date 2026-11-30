<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Titular o suplente se marca en la asistencia del partido y se avisa a los padres con «Avisar alineación». */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendances', function (Blueprint $table) {
            $table->boolean('is_starter')->nullable()->after('note');
            $table->boolean('lineup_notified_starter')->nullable()->after('is_starter'); // lo último que se avisó
            $table->timestamp('lineup_notified_at')->nullable()->after('lineup_notified_starter');
        });
    }

    public function down(): void
    {
        Schema::table('attendances', function (Blueprint $table) {
            $table->dropColumn(['is_starter', 'lineup_notified_starter', 'lineup_notified_at']);
        });
    }
};
