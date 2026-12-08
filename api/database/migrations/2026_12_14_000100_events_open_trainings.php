<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Entrenos abiertos (v1.41): sin equipo, para «Todos los jugadores» o «Sin equipo». */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('events', function (Blueprint $table) {
            $table->unsignedBigInteger('team_id')->nullable()->change();
            $table->string('audience', 10)->default('team')->after('team_id');
        });
    }

    public function down(): void
    {
        Schema::table('events', function (Blueprint $table) {
            $table->dropColumn('audience');
        });
    }
};
