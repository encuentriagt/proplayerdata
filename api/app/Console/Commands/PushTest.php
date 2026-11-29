<?php

namespace App\Console\Commands;

use App\Models\Device;
use App\Models\User;
use App\Services\Push\PushSender;
use Illuminate\Console\Command;

/** Envía un push de prueba a los dispositivos de una cuenta (padre por defecto). No muestra tokens ni llaves. */
class PushTest extends Command
{
    protected $signature = 'ppd:push-test {email} {--type=guardian}';

    protected $description = 'Envía un push de prueba a los dispositivos registrados de una cuenta';

    public function handle(PushSender $sender): int
    {
        $this->line('Modo de envío: '.config('ppd.push.driver'));
        $u = User::where('email', mb_strtolower(trim((string) $this->argument('email'))))->where('account_type', $this->option('type'))->first();
        if (! $u) {
            $this->error('No existe esa cuenta.');

            return self::FAILURE;
        }
        $devices = Device::where('user_id', $u->id)->get();
        if ($devices->isEmpty()) {
            $this->warn('La cuenta no tiene celulares registrados. Entre a la App con esa cuenta y acepte las notificaciones.');

            return self::FAILURE;
        }
        try {
            $r = $sender->send($devices->pluck('fcm_token')->all(), 'Prueba de ProPlayer Data', 'Si ve este aviso, las notificaciones funcionan.', ['kind' => 'test']);
        } catch (\Throwable $e) {
            $this->error('No se pudo enviar: '.$e->getMessage());

            return self::FAILURE;
        }
        $counts = array_count_values($r);
        $this->info(sprintf('Dispositivos: %d · enviados: %d · inválidos: %d · con error: %d', $devices->count(), $counts['ok'] ?? 0, $counts['invalid'] ?? 0, $counts['error'] ?? 0));

        return ($counts['ok'] ?? 0) > 0 ? self::SUCCESS : self::FAILURE;
    }
}
