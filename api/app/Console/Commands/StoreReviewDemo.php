<?php

namespace App\Console\Commands;

use App\Models\Attendance;
use App\Models\Event;
use App\Models\EventCallup;
use App\Models\GuardianPlayer;
use App\Models\Organization;
use App\Models\OrganizationMember;
use App\Models\Player;
use App\Models\PlayerReport;
use App\Models\Sport;
use App\Models\Team;
use App\Models\TeamPlayer;
use App\Models\TeamStaff;
use App\Models\User;
use App\Services\MatchSheetService;
use App\Support\Audit;
use App\Support\Positions;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Cuenta de padre para las revisiones de Google Play y App Store: dos hijos en dos organizaciones de ejemplo,
 * con partidos con resultado, minuto a minuto, estadísticas, asistencia, evaluación y un reporte PDF.
 * La contraseña NO se muestra: se envía al correo indicado (--send-to). --reset borra y vuelve a crear todo.
 */
class StoreReviewDemo extends Command
{
    protected $signature = 'ppd:store-demo {--send-to= : Correo que recibe las credenciales} {--reset : Borra y vuelve a crear} {--rotate : Solo cambia la contraseña y la reenvía}';

    protected $description = 'Crea la cuenta demo de padre para las revisiones de las tiendas';

    public const EMAIL = 'revision.tiendas@ppdguate.com';

    private const SLUGS = ['demo-los-pinos', 'demo-club-tigres'];

    public function handle(MatchSheetService $sheets): int
    {
        $to = (string) $this->option('send-to');
        if (! filter_var($to, FILTER_VALIDATE_EMAIL)) {
            $this->error('Indique --send-to con un correo válido (ahí llegan las credenciales).');

            return self::FAILURE;
        }
        $exists = User::guardians()->where('email', self::EMAIL)->exists();
        if ($this->option('rotate')) {
            if (! $exists) {
                $this->error('La cuenta demo no existe todavía.');

                return self::FAILURE;
            }
            $pass = CreateOrganization::temporaryPassword();
            $u = User::guardians()->where('email', self::EMAIL)->first();
            $u->forceFill(['password' => $pass, 'password_set' => true, 'must_change_password' => false])->save();
            $u->tokens()->delete();

            return $this->sendCredentials($to, $pass);
        }
        if ($exists && ! $this->option('reset')) {
            $this->warn('La cuenta demo ya existe. Use --rotate para cambiar la contraseña o --reset para recrear todo.');

            return self::SUCCESS;
        }
        $this->purge();

        $pass = CreateOrganization::temporaryPassword();
        DB::transaction(function () use ($pass, $sheets) {
            $papa = new User(['name' => 'Revisión Tiendas', 'email' => self::EMAIL, 'password' => $pass]);
            $papa->forceFill(['account_type' => User::GUARDIAN, 'status' => 'active', 'email_verified_at' => now()])->save();

            $soccer = Sport::where('code', 'soccer')->firstOrFail();
            $basket = Sport::where('code', 'basketball')->firstOrFail();
            $baseball = Sport::where('code', 'baseball')->firstOrFail();

            // Organización 1: hija con dos deportes.
            [$o1, $coach1] = $this->org(self::SLUGS[0], 'Academia Los Pinos (demo)', '#1F6F43', [$soccer->id, $basket->id]);
            $f = $o1->teams()->create(['name' => 'Los Pinos Sub-12', 'sport_id' => $soccer->id, 'category' => 'Sub-12', 'gender' => 'mixed']);
            $b = $o1->teams()->create(['name' => 'Los Pinos Básquet', 'sport_id' => $basket->id, 'category' => 'Juvenil', 'gender' => 'female']);
            foreach ([$f, $b] as $t) {
                TeamStaff::create(['team_id' => $t->id, 'user_id' => $coach1->id, 'role' => 'head_coach']);
            }
            $sofia = $this->kid($o1, 'Sofía', 'Demo', 11, 'female');
            $mates = collect(['Lucía', 'Valeria', 'Camila', 'Daniela', 'Elena'])->map(fn ($n) => $this->kid($o1, $n, 'Ejemplo', 11, 'female'));
            $this->roster($f, $soccer, collect([$sofia])->merge($mates), 10);
            $this->roster($b, $basket, collect([$sofia])->merge($mates->take(3)), 7);

            // Organización 2: hijo en béisbol.
            [$o2, $coach2] = $this->org(self::SLUGS[1], 'Club Tigres (demo)', '#B45309', [$baseball->id]);
            $t2 = $o2->teams()->create(['name' => 'Tigres Infantil', 'sport_id' => $baseball->id, 'category' => 'Infantil', 'gender' => 'male']);
            TeamStaff::create(['team_id' => $t2->id, 'user_id' => $coach2->id, 'role' => 'head_coach']);
            $mateo = $this->kid($o2, 'Mateo', 'Demo', 9, 'male');
            $this->roster($t2, $baseball, collect([$mateo])->merge(collect(['Tomás', 'Samuel', 'Pablo'])->map(fn ($n) => $this->kid($o2, $n, 'Ejemplo', 9, 'male'))), 3);

            foreach ([$sofia, $mateo] as $k) {
                GuardianPlayer::create(['user_id' => $papa->id, 'player_id' => $k->id, 'relationship' => 'padre', 'verified_at' => now()]);
            }

            // Partido jugado con resultado, minuto a minuto y estadísticas.
            $m1 = $this->event($f, 'match', -6, 'Colegio Norte', $coach1, [$sofia, ...$mates]);
            $sheets->save($m1, ['score_us' => 2, 'score_them' => 1, 'publish' => true,
                'lineup' => collect([$sofia, ...$mates])->map(fn ($p, $i) => ['player_id' => $p->id, 'is_starter' => $i < 5, 'minutes_played' => $i < 5 ? 50 : 20])->all(),
                'actions' => [
                    ['stat_code' => 'goal', 'player_id' => $sofia->id, 'minute' => 14],
                    ['stat_code' => 'assist', 'player_id' => $mates[0]->id, 'minute' => 14],
                    ['stat_code' => 'yellow_card', 'player_id' => $sofia->id, 'minute' => 31],
                    ['stat_code' => 'goal', 'player_id' => $mates[1]->id, 'minute' => 42],
                ]], $coach1);
            $this->attendance($m1, [$sofia->id => 'present', $mates[0]->id => 'late']);
            $m2 = $this->event($b, 'match', -3, 'Liceo Central', $coach1, [$sofia, ...$mates->take(3)]);
            $sheets->save($m2, ['score_us' => 34, 'score_them' => 28, 'publish' => true,
                'lineup' => collect([$sofia, ...$mates->take(3)])->map(fn ($p) => ['player_id' => $p->id, 'is_starter' => true, 'minutes_played' => 32])->all(),
                'actions' => [], ], $coach1);
            $this->attendance($m2, [$sofia->id => 'present']);
            $m3 = $this->event($t2, 'match', -4, 'Club Leones', $coach2, [$mateo]);
            $sheets->save($m3, ['score_us' => 5, 'score_them' => 3, 'publish' => true, 'lineup' => [['player_id' => $mateo->id, 'is_starter' => true]], 'actions' => []], $coach2);
            $this->attendance($m3, [$mateo->id => 'present']);

            // Próximos: partido con convocatoria y entrenos.
            $this->event($f, 'match', 3, 'Instituto Sur', $coach1, [$sofia, ...$mates->take(4)]);
            $this->event($f, 'training', 1, null, $coach1, [$sofia, ...$mates]);
            $this->event($t2, 'training', 2, null, $coach2, [$mateo]);

            // Evaluación del coach y un reporte PDF.
            DB::table('player_evaluations')->insert(['organization_id' => $o1->id, 'player_id' => $sofia->id, 'sport_id' => $soccer->id,
                'attributes' => json_encode(['attitude' => 92, 'speed' => 78, 'technique' => 84, 'physical' => 70, 'tactics' => 75]),
                'evaluated_by' => $coach1->id, 'created_at' => now(), 'updated_at' => now()]);
            $path = "reports/{$o1->id}/".Str::uuid().'.pdf';
            Storage::disk('local')->put($path, $this->pdf('Reporte semanal - Sofia Demo'));
            PlayerReport::create(['organization_id' => $o1->id, 'player_id' => $sofia->id, 'team_id' => $f->id, 'type' => 'weekly',
                'title' => 'Semana de prueba', 'period_start' => now()->subDays(7)->toDateString(), 'period_end' => now()->toDateString(),
                'path' => $path, 'size' => strlen($this->pdf('x')), 'uploaded_by' => $coach1->id]);

            Audit::log('demo.store_review_seeded', $papa, []);
        });

        $this->info('Cuenta demo de revisión creada con 2 hijos en 2 organizaciones.');

        return $this->sendCredentials($to, $pass);
    }

    private function sendCredentials(string $to, string $pass): int
    {
        $html = '<p>Credenciales de la <b>cuenta demo para revisión de tiendas</b> (App ProPlayer Data):</p>'
            .'<p>Correo: <b>'.e(self::EMAIL).'</b><br>Contraseña: <b>'.e($pass).'</b></p>'
            .'<p>Péguelas en Google Play Console / App Store Connect (acceso para revisión). No las comparta por otros medios.</p>';
        try {
            Mail::html($html, fn ($m) => $m->to($to)->subject('Cuenta demo para revisión de tiendas · ProPlayer Data'));
        } catch (\Throwable $e) {
            $this->error('No se pudo enviar el correo con las credenciales. Vuelva a intentar con --rotate.');

            return self::FAILURE;
        }
        $this->info("Credenciales enviadas a {$to} (no se muestran aquí).");

        return self::SUCCESS;
    }

    private function purge(): void
    {
        DB::transaction(function () {
            foreach (Organization::withTrashed()->whereIn('slug', self::SLUGS)->get() as $o) {
                foreach (PlayerReport::where('organization_id', $o->id)->pluck('path')->unique() as $p) {
                    Storage::disk('local')->delete($p);
                }
                $o->forceDelete();
            }
            User::withTrashed()->whereIn('email', [self::EMAIL, 'coach.'.self::SLUGS[0].'@demo.ppdguate.com', 'coach.'.self::SLUGS[1].'@demo.ppdguate.com'])->get()
                ->each(function (User $u) {
                    $u->tokens()->delete();
                    $u->forceDelete();
                });
        });
    }

    private function org(string $slug, string $name, string $color, array $sports): array
    {
        $o = Organization::create(['name' => $name, 'slug' => $slug, 'type' => 'team', 'status' => 'active', 'color_primary' => $color, 'color_on_primary' => '#FFFFFF']);
        Positions::enableSports($o, $sports);
        $coach = new User(['name' => 'Coach Demo', 'email' => "coach.{$slug}@demo.ppdguate.com", 'password' => Str::random(40)]);
        $coach->forceFill(['status' => 'active', 'email_verified_at' => now()])->save();
        OrganizationMember::create(['organization_id' => $o->id, 'user_id' => $coach->id, 'role' => 'coach', 'status' => 'active']);

        return [$o, $coach];
    }

    private function kid(Organization $o, string $first, string $last, int $age, string $gender): Player
    {
        return Player::create(['organization_id' => $o->id, 'first_name' => $first, 'last_name' => $last,
            'birthdate' => now()->subYears($age)->subDays(40)->toDateString(), 'gender' => $gender]);
    }

    private function roster(Team $t, Sport $s, $players, int $first): void
    {
        $pos = \App\Models\SportPosition::where('organization_id', $t->organization_id)->where('sport_id', $s->id)->orderBy('sort')->get();
        foreach ($players->values() as $i => $p) {
            TeamPlayer::create(['team_id' => $t->id, 'player_id' => $p->id, 'jersey_number' => $first + $i, 'active' => true,
                'sport_position_id' => $pos->isEmpty() ? null : $pos[$i % $pos->count()]->id]);
        }
    }

    private function event(Team $t, string $type, int $days, ?string $rival, User $by, array $called): Event
    {
        $e = Event::create(['organization_id' => $t->organization_id, 'team_id' => $t->id, 'type' => $type, 'status' => 'scheduled',
            'starts_at' => now()->addDays($days)->setTime($type === 'match' ? 9 : 16, 0), 'opponent_name' => $rival,
            'home_away' => $rival ? 'home' : null, 'location' => 'Cancha principal', 'created_by' => $by->id]);
        foreach ($called as $p) {
            EventCallup::create(['event_id' => $e->id, 'player_id' => $p->id, 'status' => 'called']);
        }

        return $e;
    }

    private function attendance(Event $e, array $byPlayer): void
    {
        foreach ($byPlayer as $pid => $status) {
            Attendance::create(['event_id' => $e->id, 'player_id' => $pid, 'status' => $status]);
        }
    }

    /** PDF mínimo válido de una página con un título (sin librerías externas). */
    private function pdf(string $title): string
    {
        $t = preg_replace('/[^A-Za-z0-9 \-]/', '', $title);
        $stream = "BT /F1 18 Tf 72 720 Td ({$t}) Tj ET";
        $objs = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
            '<< /Length '.strlen($stream)." >>\nstream\n{$stream}\nendstream",
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        ];
        $out = "%PDF-1.4\n";
        $offsets = [];
        foreach ($objs as $i => $o) {
            $offsets[] = strlen($out);
            $out .= ($i + 1)." 0 obj\n{$o}\nendobj\n";
        }
        $xref = strlen($out);
        $out .= "xref\n0 ".(count($objs) + 1)."\n0000000000 65535 f \n";
        foreach ($offsets as $o) {
            $out .= sprintf("%010d 00000 n \n", $o);
        }

        return $out."trailer << /Size ".(count($objs) + 1)." /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF";
    }
}
