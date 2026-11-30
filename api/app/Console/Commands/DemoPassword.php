<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Mail;

/**
 * Nueva contraseña para una cuenta de prueba (@demo.ppdguate.com), enviada por correo al dueño.
 * La contraseña nunca se muestra en la terminal ni en GitHub. Solo cuentas demo.
 */
class DemoPassword extends Command
{
    protected $signature = 'ppd:demo-password {cuenta : Correo de la cuenta demo} {--send-to= : Correo que recibe la contraseña} {--type=staff : staff | guardian} {--password-stdin : Usa la contraseña que llega por la entrada estándar}';

    protected $description = 'Cambia la contraseña de una cuenta demo y la envía por correo';

    public function handle(): int
    {
        $email = mb_strtolower(trim((string) $this->argument('cuenta')));
        $to = (string) $this->option('send-to');
        if (! str_ends_with($email, '@demo.ppdguate.com')) {
            $this->error('Solo cuentas de prueba @demo.ppdguate.com.');

            return self::FAILURE;
        }
        if (! filter_var($to, FILTER_VALIDATE_EMAIL)) {
            $this->error('Indique --send-to con un correo válido.');

            return self::FAILURE;
        }
        $u = User::where('email', $email)->where('account_type', $this->option('type'))->first();
        if (! $u) {
            $this->error('No existe esa cuenta demo.');

            return self::FAILURE;
        }

        $pass = CreateOrganization::temporaryPassword();
        if ($this->option('password-stdin')) {
            $pass = trim((string) stream_get_contents(STDIN));
            if (mb_strlen($pass) < 8) {
                $this->error('La contraseña debe tener al menos 8 caracteres.');

                return self::FAILURE;
            }
        }
        $html = '<p>Nueva contraseña de la cuenta de prueba de <b>ProPlayer Data</b>:</p>'
            .'<p>Correo: <b>'.e($email).'</b><br>Contraseña: <b>'.e($pass).'</b></p>'
            .'<p>La contraseña anterior ya no funciona. No la comparta por chat ni en GitHub.</p>';
        try {
            Mail::html($html, fn ($m) => $m->to($to)->subject('Contraseña de cuenta demo · ProPlayer Data'));
        } catch (\Throwable $e) {
            $this->error('No se pudo enviar el correo; la contraseña NO se cambió.');

            return self::FAILURE;
        }
        $u->forceFill(['password' => $pass, 'password_set' => true])->save();
        $u->tokens()->delete();
        $this->info("Contraseña cambiada y enviada a {$to} (no se muestra aquí).");

        return self::SUCCESS;
    }
}
