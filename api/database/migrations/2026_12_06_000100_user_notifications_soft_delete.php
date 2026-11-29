<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** El padre puede borrar avisos de su bandeja; se ocultan (el coach sigue viendo el «Enterado» de una lesión). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_notifications', function (Blueprint $table) {
            $table->timestamp('deleted_at')->nullable()->after('acked_at');
        });
    }

    public function down(): void
    {
        Schema::table('user_notifications', function (Blueprint $table) {
            $table->dropColumn('deleted_at');
        });
    }
};
