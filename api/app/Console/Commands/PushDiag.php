<?php

namespace App\Console\Commands;

use App\Models\Device;
use App\Models\User;
use App\Services\Push\FcmPushSender;
use App\Services\Push\PushSender;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/** Diagnóstico del push sin mostrar tokens ni llaves: modo, llave, dispositivos y últimos avisos de una cuenta. */
class PushDiag extends Command
{
    protected $signature = 'ppd:push-diag {email?}';

    protected $description = 'Diagnóstico de notificaciones push';

    public function handle(PushSender $sender): int
    {
        $this->line('Modo de envío: '.config('ppd.push.driver'));
        if ($sender instanceof FcmPushSender) {
            try {
                $this->line('Llave de Firebase: válida, proyecto '.$sender->check());
            } catch (\Throwable $e) {
                $this->error('Llave de Firebase: '.$e->getMessage());
            }
        }
        $this->line('Dispositivos en total: '.Device::count().' ('.Device::select('platform', DB::raw('count(*) n'))->groupBy('platform')->get()->map(fn ($r) => "$r->platform: $r->n")->implode(', ').')');
        $this->line('Último registro de cualquier dispositivo: '.(Device::max('last_seen_at') ?? 'nunca'));

        $email = $this->argument('email');
        if (! $email) {
            return self::SUCCESS;
        }
        foreach (User::where('email', mb_strtolower(trim($email)))->get() as $u) {
            $this->line("— Cuenta {$u->account_type} #{$u->id}");
            $devs = Device::where('user_id', $u->id)->get();
            $this->line('  Dispositivos: '.$devs->count());
            foreach ($devs as $d) {
                $this->line("   · {$d->platform}, último registro {$d->last_seen_at}, token ".(strlen((string) $d->fcm_token) > 20 ? 'presente' : 'vacío'));
            }
            foreach (DB::table('user_notifications')->where('user_id', $u->id)->orderByDesc('id')->limit(5)->get(['id', 'kind', 'title', 'created_at']) as $n) {
                $this->line("   aviso #{$n->id} {$n->kind} «{$n->title}» {$n->created_at}");
            }
        }

        return self::SUCCESS;
    }
}
