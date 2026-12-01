<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** El padre indica en la App cómo va y cómo regresa del partido: bus, carro u otro (con texto). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('event_callups', function (Blueprint $table) {
            $table->string('transport_to', 10)->nullable()->after('guardian_response');
            $table->string('transport_to_other', 60)->nullable()->after('transport_to');
            $table->string('transport_from', 10)->nullable()->after('transport_to_other');
            $table->string('transport_from_other', 60)->nullable()->after('transport_from');
        });
    }

    public function down(): void
    {
        Schema::table('event_callups', function (Blueprint $table) {
            $table->dropColumn(['transport_to', 'transport_to_other', 'transport_from', 'transport_from_other']);
        });
    }
};
