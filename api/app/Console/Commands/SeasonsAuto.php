<?php

namespace App\Console\Commands;

use App\Models\Organization;
use App\Support\SeasonAuto;
use Illuminate\Console\Command;

/** Cron diario 00:05 (Guatemala): marca como actual la temporada que incluye hoy. */
class SeasonsAuto extends Command
{
    protected $signature = 'ppd:seasons-auto';

    protected $description = 'Temporada actual automática por fechas';

    public function handle(): int
    {
        $n = 0;
        foreach (Organization::cursor() as $org) {
            if (SeasonAuto::apply($org)) {
                $n++;
            }
        }
        $this->info("Organizaciones con temporada actual cambiada: {$n}");

        return self::SUCCESS;
    }
}
