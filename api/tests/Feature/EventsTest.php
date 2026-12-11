<?php

namespace Tests\Feature;

use App\Models\GuardianPlayer;
use App\Models\PlayerEventStat;
use App\Models\UserNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\BuildsOrgs;
use Tests\TestCase;

class EventsTest extends TestCase
{
    use BuildsOrgs, RefreshDatabase;

    private string $base = '/api/pc/orgs/colegio-demo';

    private function setupTeam(): array
    {
        $org = $this->makeOrg();
        $team = $this->team($org, 'Sub-12', 'soccer');
        $otro = $this->team($org, 'Sub-15', 'soccer');
        $coach = $this->member($org, 'c@x.test', 'coach');
        $this->assign($team, $coach);
        $ana = $this->player($org, $team, 'Ana');
        $beto = $this->player($org, $team, 'Beto');
        $papa = $this->guardian('papa@x.test');
        GuardianPlayer::create(['user_id' => $papa->id, 'player_id' => $ana->id, 'verified_at' => now()]);

        return compact('org', 'team', 'otro', 'coach', 'ana', 'beto', 'papa');
    }

    private function crearPartido($coach, $team): int
    {
        return $this->as($coach)->postJson($this->base.'/events', [
            'team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addDays(3)->setTime(9, 0)->toDateTimeString(),
            'opponent_name' => 'Colegio Rival', 'home_away' => 'home', 'location' => 'Cancha 1',
        ])->assertCreated()->assertJsonPath('data.display_title', 'Sub-12 vs Colegio Rival')->json('data.id');
    }

    public function test_temporadas_pasadas(): void
    {
        ['org' => $org, 'team' => $team, 'otro' => $otro, 'coach' => $coach, 'ana' => $ana, 'papa' => $papa] = $this->setupTeam();
        $now = \App\Models\Season::create(['organization_id' => $org->id, 'name' => '2026', 'starts_on' => now()->startOfYear(), 'ends_on' => now()->endOfYear(), 'is_current' => true]);
        $old = \App\Models\Season::create(['organization_id' => $org->id, 'name' => '2025', 'starts_on' => now()->subYear()->startOfYear(), 'ends_on' => now()->subYear()->endOfYear(), 'is_current' => false]);
        $fut = \App\Models\Season::create(['organization_id' => $org->id, 'name' => '2028', 'starts_on' => now()->addYears(2)->startOfYear(), 'ends_on' => now()->addYears(2)->endOfYear(), 'is_current' => false]);
        \App\Models\Season::create(['organization_id' => $org->id, 'name' => '2024', 'starts_on' => now()->subYears(2)->startOfYear(), 'ends_on' => now()->subYears(2)->endOfYear(), 'is_current' => false]);
        $team->update(['season_id' => $now->id]);
        $viejo = $this->team($org, 'Sub-12 2025', 'soccer');
        $viejo->update(['season_id' => $old->id]);
        $this->assign($viejo, $coach);
        \App\Models\TeamPlayer::create(['team_id' => $viejo->id, 'player_id' => $ana->id]);
        $otro->update(['season_id' => $fut->id]);

        // Temporadas del coach: la actual y la pasada donde tuvo equipo (sin futuras ni ajenas).
        $this->as($coach)->getJson($this->base.'/seasons?mine=1')->assertOk()->assertJsonPath('data.0.name', '2026')->assertJsonPath('data.1.name', '2025')->assertJsonCount(2, 'data');
        $this->as($coach)->getJson($this->base.'/seasons')->assertJsonCount(4, 'data');
        $this->as($coach)->getJson($this->base.'/teams?season_id='.$old->id)->assertJsonCount(1, 'data')->assertJsonPath('data.0.season.name', '2025');

        // No se crean eventos en la temporada terminada.
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $viejo->id, 'type' => 'training', 'starts_at' => now()->addDay()->toDateTimeString()])
            ->assertStatus(422)->assertJsonPath('error.code', 'season_closed');

        // Eventos de hace un año (creados directo) y uno actual.
        $mk = fn ($t, $when, $extra = []) => \App\Models\Event::forceCreate(['organization_id' => $org->id, 'team_id' => $t->id, 'type' => 'match', 'starts_at' => $when,
            'opponent_name' => 'X', 'status' => 'scheduled', 'published_at' => now()] + $extra)->id;
        $e1 = $mk($viejo, now()->subYear()->startOfYear()->addMonths(2));
        $e2 = $mk($viejo, now()->subYear()->startOfYear()->addMonths(8));
        $e3 = $mk($team, now()->subDays(2));
        $this->as($coach)->getJson($this->base.'/events?season_id='.$old->id)->assertOk()
            ->assertJsonPath('data.0.id', $e2)->assertJsonPath('data.1.id', $e1)->assertJsonPath('meta.last_page', 1)->assertJsonCount(2, 'data');
        // Fichas pendientes: en Inicio solo la temporada actual; con season_id, toda esa temporada.
        $pend = collect($this->as($coach)->getJson($this->base.'/events?pending_sheet=1')->json('data'))->pluck('id')->all();
        $this->assertSame([$e3], $pend);
        $this->as($coach)->getJson($this->base.'/events?pending_sheet=1&season_id='.$old->id)->assertJsonCount(2, 'data');

        // Corregir asistencia de la temporada pasada: se guarda sin avisar.
        \App\Models\EventCallup::create(['event_id' => $e1, 'player_id' => $ana->id, 'status' => 'called']);
        $this->as($coach)->putJson($this->base."/events/{$e1}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'present']]])->assertOk()->assertJsonPath('data.notified', 0);
        $this->as($coach)->getJson($this->base."/events/{$e1}")->assertOk()->assertJsonPath('data.attendance.0.status', 'present');
        $this->assertSame(0, UserNotification::where('user_id', $papa->id)->count());
    }

    public function test_entrenos_informativos_y_evaluacion(): void
    {
        ['org' => $org, 'team' => $team, 'coach' => $coach, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();

        // Crear un entreno (sin notify): UN solo aviso "trainings", nada de "callup".
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training',
            'starts_at' => now()->addDays(2)->setTime(17, 0)->toDateTimeString(), 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]]])
            ->assertCreated()->json('data.id');
        $this->assertSame(0, UserNotification::where('user_id', $papa->id)->where('kind', 'callup')->count());
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->where('kind', 'trainings')->count());

        // Reconvocar en el entreno no genera avisos nuevos.
        $this->as($coach)->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $ana->id]]])->assertOk();
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->count());

        // El padre no confirma asistencia en entrenos.
        $this->as($papa)->postJson("/api/app/children/{$ana->id}/events/{$id}/callup-response", ['response' => 'confirmed'])
            ->assertStatus(422)->assertJsonPath('error.code', 'no_response');

        // Evaluación: entreno ya iniciado, solo a convocados.
        $pasado = \App\Models\Event::forceCreate(['organization_id' => $org->id, 'team_id' => $team->id, 'type' => 'training',
            'starts_at' => now()->subHour(), 'status' => 'scheduled', 'published_at' => now()->subDay()])->id;
        \App\Models\EventCallup::create(['event_id' => $pasado, 'player_id' => $ana->id, 'status' => 'called']);
        $url = $this->base."/events/{$pasado}";
        $r = ['technique' => 8, 'tactics' => 7, 'physical' => 6, 'psychological' => 9, 'socio_affective' => null];
        // v1.44: antes de empezar también se guarda (sin aviso); cancelado → event_closed.
        $futuro = \App\Models\Event::forceCreate(['organization_id' => $org->id, 'team_id' => $team->id, 'type' => 'training',
            'starts_at' => now()->addDay(), 'status' => 'scheduled', 'published_at' => now()])->id;
        \App\Models\EventCallup::create(['event_id' => $futuro, 'player_id' => $ana->id, 'status' => 'called']);
        $this->as($coach)->putJson($this->base."/events/{$futuro}/player-ratings", ['ratings' => [['player_id' => $ana->id] + $r]])->assertOk();
        $this->as($coach)->getJson($this->base."/events/{$futuro}")->assertJsonPath('data.player_ratings.0.technique', 8);
        \App\Models\Event::whereKey($futuro)->update(['status' => 'cancelled']);
        $this->as($coach)->putJson($this->base."/events/{$futuro}/player-ratings", ['ratings' => [['player_id' => $ana->id] + $r]])
            ->assertStatus(422)->assertJsonPath('error.code', 'event_closed');
        // No convocado → 422 con player_ids.
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['player_id' => $beto->id] + $r]])
            ->assertStatus(422)->assertJsonPath('error.code', 'player_not_called')->assertJsonPath('error.player_ids.0', $beto->id);
        // Válido → se guarda, sin aviso al padre (v1.44); la App la ve en el detalle.
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['player_id' => $ana->id] + $r]])->assertOk();
        $this->as($coach)->getJson($url)->assertOk()->assertJsonPath('data.player_ratings.0.player_id', $ana->id)->assertJsonPath('data.player_ratings.0.psychological', 9);
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$pasado}")->assertOk()->assertJsonPath('data.rating.technique', 8)->assertJsonPath('data.rating.socio_affective', null);

        // Corregir tampoco avisa.
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['player_id' => $ana->id] + ['technique' => 5] + $r]])->assertOk();
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$pasado}")->assertJsonPath('data.rating.technique', 5);
        $this->assertSame(0, UserNotification::where('user_id', $papa->id)->where('kind', 'player_rating')->count());
    }

    public function test_cancelar_serie_de_entrenos(): void
    {
        ['org' => $org, 'team' => $team, 'coach' => $coach, 'ana' => $ana, 'papa' => $papa] = $this->setupTeam();
        $sid = (string) \Illuminate\Support\Str::uuid();
        $mk = fn ($when) => tap(\App\Models\Event::forceCreate(['organization_id' => $org->id, 'team_id' => $team->id, 'type' => 'training',
            'series_id' => $sid, 'starts_at' => $when, 'status' => 'scheduled', 'published_at' => now()]), function ($e) use ($ana) {
                \App\Models\EventCallup::create(['event_id' => $e->id, 'player_id' => $ana->id, 'status' => 'called']);
            })->id;
        $e1 = $mk(now()->addDays(2));
        $e2 = $mk(now()->addDays(4));
        $e3 = $mk(now()->addDays(6));
        $e4 = $mk(now()->addDays(8));

        // Desde e2: cancela e2, e3, e4; e1 sigue programado. Un solo aviso.
        $this->as($coach)->postJson($this->base."/events/series/{$sid}/cancel", ['from_event_id' => $e2])
            ->assertOk()->assertJsonPath('data.count', 3);
        $this->assertSame('scheduled', \App\Models\Event::find($e1)->status);
        $this->assertSame(['cancelled', 'cancelled', 'cancelled'], [\App\Models\Event::find($e2)->status, \App\Models\Event::find($e3)->status, \App\Models\Event::find($e4)->status]);
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->where('kind', 'event_cancelled')->count());

        // Sin from: cancela los futuros restantes (e1).
        $this->as($coach)->postJson($this->base."/events/series/{$sid}/cancel", [])->assertOk()->assertJsonPath('data.count', 1);
        $this->assertSame('cancelled', \App\Models\Event::find($e1)->status);
        // Ya no quedan futuros por cancelar.
        $this->as($coach)->postJson($this->base."/events/series/{$sid}/cancel", [])->assertStatus(422)->assertJsonPath('error.code', 'series_empty');
        // Serie inexistente → 404.
        $this->as($coach)->postJson($this->base.'/events/series/no-existe/cancel', [])->assertStatus(404);
    }

    public function test_reporte_de_asistencia_por_coach(): void
    {
        ['org' => $org, 'team' => $team, 'otro' => $otro, 'coach' => $coach, 'ana' => $ana, 'beto' => $beto] = $this->setupTeam();
        $admin = $this->member($org, 'admin@x.test', 'org_admin');
        $mk = fn ($t, $when, $extra = []) => \App\Models\Event::forceCreate($extra + ['organization_id' => $org->id, 'team_id' => $t->id, 'type' => 'match',
            'starts_at' => $when, 'opponent_name' => 'X', 'status' => 'scheduled', 'published_at' => now()])->id;
        $call = fn ($e, $pids) => collect($pids)->each(fn ($p) => \App\Models\EventCallup::create(['event_id' => $e, 'player_id' => $p, 'status' => 'called']));
        $mark = fn ($e, $p) => \App\Models\Attendance::create(['event_id' => $e, 'player_id' => $p, 'status' => 'present']);

        // Entrenos: cuentan como hechos cuando el coach guardó la ficha (≥1 evaluación), no por asistencia.
        $rate = fn ($e, $p) => \Illuminate\Support\Facades\DB::table('match_player_ratings')->insert(['event_id' => $e, 'player_id' => $p, 'technique' => 7, 'created_at' => now(), 'updated_at' => now()]);

        $done = $mk($team, now()->subDays(5));
        $call($done, [$ana->id, $beto->id]);
        $mark($done, $ana->id);
        $mark($done, $beto->id);
        $trainDone = $mk($team, now()->subDays(4), ['type' => 'training']);   // ficha guardada → done
        $call($trainDone, [$ana->id, $beto->id]);
        $rate($trainDone, $ana->id);
        $trainMissing = $mk($team, now()->subDays(4)->subHour(), ['type' => 'training']); // sin ficha → missing
        $call($trainMissing, [$ana->id, $beto->id]);
        $missing = $mk($team, now()->subDays(3));
        $call($missing, [$ana->id]);
        $sinConv = $mk($team, now()->subDays(2));
        $mk($team, now()->addDays(2));                              // futuro: no cuenta
        $mk($team, now()->subDays(2), ['published_at' => null]);    // borrador: no cuenta
        $mk($team, now()->subDays(2), ['status' => 'cancelled']);   // cancelado: no cuenta
        $mk($otro, now()->subDays(1));                              // equipo sin coach: cuenta, sin coach

        $q = $this->base.'/reports/attendance?from='.now()->subDays(30)->toDateString().'&to='.now()->toDateString();
        $this->as($coach)->getJson($q)->assertForbidden();
        $r = $this->as($admin)->getJson($q)->assertOk();
        $r->assertJsonPath('data.totals', ['events' => 6, 'done' => 4, 'partial' => 0, 'missing' => 2, 'percent' => 67]);
        $r->assertJsonPath('data.coaches.0.user_id', $coach->id)->assertJsonPath('data.coaches.0.events', 5)
            ->assertJsonPath('data.coaches.0.done', 3)->assertJsonPath('data.coaches.0.percent', 60)->assertJsonPath('data.coaches.0.teams.0.name', 'Sub-12');
        $ev = collect($r->json('data.events'))->keyBy('id');
        $this->assertSame(['done', 1], [$ev[$trainDone]['status'], $ev[$trainDone]['marked']]);
        $this->assertSame('missing', $ev[$trainMissing]['status']);
        $this->assertSame('missing', $ev[$missing]['status']);
        $this->assertSame('done', $ev[$sinConv]['status']);
        $this->assertSame([$coach->id], $ev[$done]['coach_ids']);
        $this->as($admin)->getJson($q.'&type=training')->assertJsonPath('data.totals.events', 2);
        $this->as($admin)->getJson($this->base.'/access')->assertJsonPath('data.permissions.view_reports', true);
    }

    public function test_coach_crea_y_ve_solo_eventos_de_sus_equipos(): void
    {
        ['coach' => $coach, 'team' => $team, 'otro' => $otro] = $this->setupTeam();
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $otro->id, 'type' => 'training', 'starts_at' => now()->addDay()])->assertForbidden();
        $id = $this->crearPartido($coach, $team);
        $this->as($coach)->getJson($this->base.'/events?from='.now()->toDateString().'&to='.now()->addDays(10)->toDateString())
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id);
        $this->as($coach)->getJson($this->base.'/events?from=2026-01-01&to=2026-12-31')->assertStatus(422)->assertJsonPath('error.code', 'range_too_large');
    }

    public function test_convocatoria_avisa_una_vez_a_los_padres(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $id = $this->crearPartido($coach, $team);

        $this->as($coach)->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $ana->id], ['player_id' => $beto->id, 'status' => 'reserve']]])
            ->assertOk()->assertJsonPath('data.count', 2);
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->where('kind', 'callup')->count());
        $this->assertStringContainsString('Ana fue convocado(a)', UserNotification::first()->body);

        // Guardar de nuevo la misma lista no repite el aviso.
        $this->as($coach)->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $ana->id]]])->assertOk();
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->count());

        $ajeno = $this->player($this->makeOrg('otra'), null, 'Zoe');
        $this->as($coach)->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $ajeno->id]]])->assertStatus(422);
    }

    public function test_no_convocado_y_rectificacion(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        GuardianPlayer::create(['user_id' => $papa->id, 'player_id' => $beto->id, 'verified_at' => now()]);
        $k = fn ($kind) => UserNotification::where('user_id', $papa->id)->where('kind', $kind);
        $base = ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addDays(2)->setTime(10, 0)->toDateTimeString(), 'opponent_name' => 'Liceo Norte'];

        // Borrador: nada; al publicar, convocatoria y «no fue convocado».
        $id = $this->as($coach)->postJson($this->base.'/events', $base + ['publish' => false,
            'callups' => [['player_id' => $ana->id, 'status' => 'called'], ['player_id' => $beto->id, 'status' => 'not_called']]])->assertCreated()->json('data.id');
        $this->assertSame(0, UserNotification::count());
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk();
        $this->assertSame([1, 1], [$k('callup')->count(), $k('not_called')->count()]);
        $this->assertSame('Beto no fue convocado(a)', $k('not_called')->value('title'));
        $this->assertStringContainsString('vs Liceo Norte', $k('not_called')->value('body'));

        // Rectificación: solo a quien cambió.
        $url = $this->base."/events/{$id}/callups";
        $this->as($coach)->putJson($url, ['players' => [['player_id' => $ana->id, 'status' => 'not_called'], ['player_id' => $beto->id, 'status' => 'called']]])
            ->assertOk()->assertJsonPath('data.corrected', 2)->assertJsonPath('data.called', 1);
        $titles = $k('callup_correction')->pluck('title')->sort()->values()->all();
        $this->assertSame(['Rectificación: Ana ya no está convocado(a)', 'Rectificación: Beto ahora sí está convocado(a)'], $titles);
        $this->as($coach)->putJson($url, ['players' => [['player_id' => $ana->id, 'status' => 'not_called'], ['player_id' => $beto->id, 'status' => 'called']]])
            ->assertJsonPath('data.corrected', 0);
        $this->assertSame([1, 1, 2], [$k('callup')->count(), $k('not_called')->count(), $k('callup_correction')->count()]);

        // La App: el no convocado no puede confirmar y ve su estado.
        $this->as($papa)->postJson("/api/app/children/{$ana->id}/events/{$id}/callup-response", ['response' => 'confirmed'])->assertStatus(422)->assertJsonPath('error.code', 'not_called');
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.callup.status', 'not_called');
    }

    public function test_borrador_no_avisa_ni_aparece_en_la_app_hasta_publicar(): void
    {
        ['coach' => $coach, 'team' => $team, 'otro' => $otro, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $when = now()->addDays(3)->setTime(9, 0)->toDateTimeString();

        // Crear y convocar en una sola llamada, como borrador.
        $id = $this->as($coach)->postJson($this->base.'/events', [
            'team_id' => $team->id, 'type' => 'match', 'starts_at' => $when, 'opponent_name' => 'Colegio Rival',
            'publish' => false, 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id, 'status' => 'reserve']],
        ])->assertCreated()->assertJsonPath('data.is_draft', true)->assertJsonPath('data.published_at', null)->json('data.id');
        $this->assertSame(0, UserNotification::count());
        $this->as($coach)->getJson($this->base."/events/{$id}")->assertJsonPath('data.is_draft', true)->assertJsonCount(2, 'data.callups');
        $this->as($coach)->getJson($this->base.'/events?from='.now()->toDateString())->assertJsonPath('data.0.is_draft', true);

        // Editar, cambiar la fecha o la convocatoria del borrador no avisa.
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['starts_at' => now()->addDays(4)->toDateTimeString()])->assertOk();
        $this->as($coach)->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $ana->id]]])->assertOk();
        $this->assertSame(0, UserNotification::count());

        // La App no lo ve; la ficha tampoco se puede llenar.
        $from = now()->toDateString();
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events?from={$from}")->assertOk()->assertJsonCount(0, 'data');
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertNotFound();
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", ['score_us' => 1, 'score_them' => 0, 'lineup' => [], 'actions' => []])
            ->assertStatus(422)->assertJsonPath('error.code', 'event_draft');

        // Otro coach no lo publica.
        $otroCoach = $this->member($team->organization, 'c2@x.test', 'coach');
        $this->assign($otro, $otroCoach);
        $this->as($otroCoach)->postJson($this->base."/events/{$id}/publish")->assertForbidden();

        // Publicar: aparece en la App y avisa a los padres de los convocados, una sola vez.
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk()->assertJsonPath('data.is_draft', false);
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->where('kind', 'callup')->count());
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk()->assertJsonPath('data.is_draft', false);
        $this->assertSame(1, UserNotification::count());
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events?from={$from}")->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.display_title', 'Sub-12 vs Colegio Rival');
    }

    public function test_publicar_partido_requiere_convocados(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana] = $this->setupTeam();
        $base = ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addDays(2)->toDateTimeString(), 'opponent_name' => 'X'];
        $this->as($coach)->postJson($this->base.'/events', $base + ['publish' => true])->assertStatus(422)->assertJsonPath('error.code', 'callups_required');
        $this->as($coach)->postJson($this->base.'/events', $base + ['publish' => true, 'callups' => []])->assertStatus(422);
        // Entreno publicado también exige convocados; tipo "otro" no.
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training', 'starts_at' => now()->addDay()->toDateTimeString(), 'publish' => true])->assertStatus(422)->assertJsonPath('error.code', 'callups_required');
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'other', 'starts_at' => now()->addDay()->toDateTimeString(), 'publish' => true])->assertCreated();
        $id = $this->as($coach)->postJson($this->base.'/events', $base + ['publish' => false])->assertCreated()->json('data.id');
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertStatus(422)->assertJsonPath('error.code', 'callups_required');
        $this->as($coach)->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $ana->id]]])->assertOk();
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk();
    }

    public function test_titular_en_asistencia_y_avisar_alineacion(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $id = $this->as($coach)->postJson($this->base.'/events', [
            'team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addHour()->toDateTimeString(), 'opponent_name' => 'Liceo Norte',
            'location' => 'Campo Central', 'publish' => false, 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]],
        ])->json('data.id');
        $url = $this->base."/events/{$id}";
        $lin = fn () => UserNotification::where('user_id', $papa->id)->where('kind', 'lineup');

        $this->as($coach)->putJson("$url/attendance", ['records' => [
            ['player_id' => $ana->id, 'status' => 'present', 'is_starter' => true],
            ['player_id' => $beto->id, 'status' => 'excused', 'is_starter' => true],
        ]])->assertOk();
        $att = collect($this->as($coach)->getJson($url)->json('data.attendance'))->keyBy('player_id');
        $this->assertTrue($att[$ana->id]['is_starter']);
        $this->assertNull($att[$beto->id]['is_starter']); // no asiste: se limpia
        $this->assertTrue($att[$ana->id]['lineup_pending']);

        // Borrador: no se puede avisar.
        $this->as($coach)->postJson("$url/lineup-notify")->assertStatus(422)->assertJsonPath('error.code', 'lineup_not_allowed');
        // Al publicar: un solo aviso de asistencia con titular/suplente; «Avisar alineación» ya no encuentra pendientes.
        $att = fn () => UserNotification::where('user_id', $papa->id)->where('kind', 'attendance');
        $this->as($coach)->postJson("$url/publish")->assertOk();
        $this->assertSame('Ana: Asiste · Titular.', $att()->value('body'));
        $this->assertFalse(collect($this->as($coach)->getJson($url)->json('data.attendance'))->firstWhere('player_id', $ana->id)['lineup_pending']);
        $this->as($coach)->postJson("$url/lineup-notify")->assertOk()->assertJsonPath('data.notified', 0)->assertJsonPath('data.unchanged', 1);
        $this->assertSame(0, $lin()->count());

        // Solo cambia titular/suplente: «ahora va de Suplente».
        $this->as($coach)->putJson("$url/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'present', 'is_starter' => false]]])->assertJsonPath('data.notified', 1);
        $this->assertSame('Ana: ahora va de Suplente.', $att()->latest('id')->value('body'));
        // Guardar igual: nada. Cambiar estado: rectificación.
        $this->as($coach)->putJson("$url/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'present', 'is_starter' => false]]])->assertJsonPath('data.notified', 0);
        $this->as($coach)->putJson("$url/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'late', 'is_starter' => true]]])->assertJsonPath('data.notified', 1);
        $this->assertSame('Rectificación: Ana llegó tarde · Titular.', $att()->latest('id')->value('body'));
        $this->as($coach)->postJson("$url/lineup-notify")->assertJsonPath('data.notified', 0);
        $this->as($coach)->putJson("$url/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'late', 'is_starter' => false]]])->assertOk();

        // La App ve lo avisado.
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.attendance.is_starter', false);
        // Guardar sin is_starter conserva la marca.
        $this->as($coach)->putJson("$url/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'present']]])->assertOk();
        $this->assertFalse(collect($this->as($coach)->getJson($url)->json('data.attendance'))->firstWhere('player_id', $ana->id)['is_starter']);
    }

    public function test_cambios_en_vivo_reloj_y_minutos_en_resultado(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        GuardianPlayer::create(['user_id' => $papa->id, 'player_id' => $beto->id, 'verified_at' => now()]);
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addMinutes(5)->toDateTimeString(),
            'opponent_name' => 'Liceo Norte', 'publish' => false, 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]]])->json('data.id');
        $url = $this->base."/events/{$id}";
        $sub = fn () => UserNotification::where('user_id', $papa->id)->where('kind', 'substitution');

        // Borrador: no se permite.
        $this->as($coach)->postJson("$url/substitutions", ['out_player_id' => $ana->id, 'in_player_id' => $beto->id, 'minute' => 25])->assertStatus(422)->assertJsonPath('error.code', 'substitution_not_allowed');
        $this->as($coach)->postJson("$url/publish")->assertOk();
        $this->as($coach)->putJson("$url/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'present', 'is_starter' => true], ['player_id' => $beto->id, 'status' => 'present', 'is_starter' => false]]])->assertOk();

        // Reloj.
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1])->assertOk()->assertJsonCount(1, 'data.clock.periods');
        $t1 = $this->as($coach)->getJson($url)->json('data.clock.periods.0.started_at');
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1])->assertJsonPath('data.clock.periods.0.started_at', $t1); // no lo reinicia
        $this->as($coach)->postJson("$url/kickoff", ['period' => 3, 'pause' => true])->assertStatus(422)->assertJsonPath('error.code', 'clock_not_started');
        $this->assertNull($this->as($coach)->getJson($url)->json('data.clock.periods.0.paused_at'));
        $p1 = $this->as($coach)->postJson("$url/kickoff", ['period' => 1, 'pause' => true])->assertOk()->json('data.clock.periods.0.paused_at');
        $this->assertNotNull($p1);
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1, 'pause' => true])->assertJsonPath('data.clock.periods.0.paused_at', $p1); // no cambia
        $this->as($coach)->postJson("$url/kickoff", ['period' => 2])->assertJsonCount(2, 'data.clock.periods')->assertJsonPath('data.clock.periods.1.paused_at', null);
        $this->as($coach)->getJson($url)->assertJsonPath('data.clock.periods.0.paused_at', $p1);
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1, 'pause' => true])->assertStatus(422)->assertJsonPath('error.code', 'clock_period_closed');
        $this->as($coach)->postJson("$url/kickoff", ['period' => 2, 'pause' => true])->assertOk();
        $this->as($coach)->postJson("$url/kickoff", ['period' => 2, 'restart' => true])->assertJsonPath('data.clock.periods.1.paused_at', null);

        // Cambio: Beto (suplente) no puede salir; Ana sale al 25.
        $this->as($coach)->postJson("$url/substitutions", ['out_player_id' => $beto->id, 'in_player_id' => $ana->id, 'minute' => 10])->assertStatus(422)->assertJsonPath('error.code', 'not_on_field');
        $r = $this->as($coach)->postJson("$url/substitutions", ['out_player_id' => $ana->id, 'in_player_id' => $beto->id, 'minute' => 25])
            ->assertCreated()->assertJsonPath('data.minutes_out', 25)->assertJsonPath('data.notified', 2);
        $this->assertSame(['Ana salió del partido', 'Beto entró al partido'], $sub()->orderBy('title')->pluck('title')->all());
        $this->assertSame('Jugó 25 minutos · Sub-12 vs Liceo Norte', $sub()->where('title', 'Ana salió del partido')->value('body'));
        $this->assertSame('Sub-12 vs Liceo Norte · minuto 25', $sub()->where('title', 'Beto entró al partido')->value('body'));
        // Vuelve a entrar Ana al 60; sale Beto con 35 minutos.
        $this->as($coach)->postJson("$url/substitutions", ['out_player_id' => $beto->id, 'in_player_id' => $ana->id, 'minute' => 60])->assertJsonPath('data.minutes_out', 35);
        $subId = $r->json('data.substitution.id');
        $this->assertSame(2, collect($this->as($coach)->getJson($url)->json('data.actions'))->where('type', 'sub_in')->count());
        $this->as($coach)->deleteJson("$url/substitutions/{$subId}")->assertOk();
        $this->assertSame(1, collect($this->as($coach)->getJson($url)->json('data.actions'))->where('type', 'sub_in')->count());

        // Resultado con minutos.
        $this->as($coach)->putJson("$url/match-sheet", ['score_us' => 1, 'score_them' => 0, 'publish' => true,
            'lineup' => [['player_id' => $ana->id, 'is_starter' => true, 'minutes_played' => 90], ['player_id' => $beto->id, 'is_starter' => false, 'minutes_played' => 30]],
            'actions' => []])->assertOk();
        $res = UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->pluck('body')->implode(' | ');
        $this->assertStringContainsString("Ana jugó todo el partido (90').", $res);
        $this->assertStringContainsString('Beto jugó 30 minutos.', $res);
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1])->assertStatus(422);
    }

    public function test_evaluacion_del_jugador_por_partido(): void
    {
        ['org' => $org, 'coach' => $coach, 'team' => $team, 'otro' => $otro, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $otroCoach = $this->member($org, 'otro@x.test', 'coach');
        $this->assign($otro, $otroCoach);
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addMinutes(5)->toDateTimeString(),
            'opponent_name' => 'Liceo Norte', 'publish' => true, 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]]])->json('data.id');
        $url = $this->base."/events/{$id}";
        $this->as($coach)->putJson("$url/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'present', 'is_starter' => true], ['player_id' => $beto->id, 'status' => 'present', 'is_starter' => false]]])->assertOk();
        $this->as($coach)->getJson($url)->assertJsonPath('data.player_ratings', []);
        $r = ['player_id' => $ana->id, 'technique' => 8, 'tactics' => 8, 'physical' => null, 'psychological' => 9, 'socio_affective' => 7];

        // Antes de terminar → not_finished.
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [$r]])->assertStatus(422)->assertJsonPath('error.code', 'not_finished');
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1])->assertOk();
        $this->as($coach)->postJson("$url/kickoff", ['period' => 2])->assertOk();
        $this->as($coach)->postJson("$url/kickoff", ['period' => 2, 'pause' => true])->assertOk(); // «Fin del partido» (fútbol: 2 tiempos)

        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['tactics' => 11] + $r]])->assertStatus(422);
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['attitude' => 5] + $r]])->assertStatus(422); // criterio anterior
        $this->as($otroCoach)->putJson("$url/player-ratings", ['ratings' => [$r]])->assertForbidden();
        // Ficha guardada: Beto con 0 minutos no jugó.
        $this->as($coach)->putJson("$url/match-sheet", ['score_us' => 1, 'score_them' => 0,
            'lineup' => [['player_id' => $ana->id, 'is_starter' => true, 'minutes_played' => 90], ['player_id' => $beto->id, 'is_starter' => false, 'minutes_played' => 0]], 'actions' => []])->assertOk();
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['player_id' => $beto->id, 'tactics' => 5]]])->assertStatus(422)->assertJsonPath('error.code', 'player_not_played');

        // Guardar antes de publicar: sin aviso.
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [$r]])->assertOk()->assertJsonPath('data.count', 1);
        $this->as($coach)->getJson($url)->assertJsonPath('data.player_ratings.0.tactics', 8)->assertJsonPath('data.player_ratings.0.physical', null);
        $this->assertSame(0, UserNotification::where('kind', 'player_rating')->count());
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.rating', null); // sin resultado publicado

        // Publicar; guardar de nuevo avisa una sola vez.
        $this->as($coach)->putJson("$url/match-sheet", ['score_us' => 1, 'score_them' => 0, 'publish' => true,
            'lineup' => [['player_id' => $ana->id, 'is_starter' => true, 'minutes_played' => 90], ['player_id' => $beto->id, 'is_starter' => false, 'minutes_played' => 0]], 'actions' => []])->assertOk();
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['physical' => 6] + $r]])->assertOk();
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['physical' => 7] + $r]])->assertOk();
        $n = UserNotification::where('user_id', $papa->id)->where('kind', 'player_rating')->get();
        $this->assertSame(['Ana ya tiene su evaluación del partido vs Liceo Norte', 'Se actualizó la evaluación de Ana del partido vs Liceo Norte'], $n->pluck('title')->all());
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertOk()
            ->assertJsonPath('data.rating', ['technique' => 8, 'tactics' => 8, 'physical' => 7, 'psychological' => 9, 'socio_affective' => 7]);
        // Guardar la misma evaluación no avisa de nuevo.
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => [['physical' => 7] + $r]])->assertOk();
        $this->assertSame(2, UserNotification::where('user_id', $papa->id)->where('kind', 'player_rating')->count());
        // Quien no viene queda sin evaluación.
        $this->as($coach)->putJson("$url/player-ratings", ['ratings' => []])->assertOk()->assertJsonPath('data.count', 0);
        $this->as($coach)->getJson($url)->assertJsonPath('data.player_ratings', []);
    }

    public function test_ganado_por_default(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'papa' => $papa] = $this->setupTeam();
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addHour()->toDateTimeString(),
            'opponent_name' => 'Liceo Norte', 'publish' => true, 'callups' => [['player_id' => $ana->id]]])->json('data.id');
        $sheet = fn ($us, $them, $f) => ['score_us' => $us, 'score_them' => $them, 'publish' => true, 'lineup' => [], 'actions' => [], 'shootout' => null, 'forfeit' => $f];
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet(0, 3, 'win'))->assertStatus(422);
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet(3, 0, 'win'))->assertOk();
        $this->as($coach)->getJson($this->base."/events/{$id}")->assertJsonPath('data.forfeit', 'win');
        // Ficha nula: sin alineación, acciones ni evaluación.
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", ['lineup' => [['player_id' => $ana->id, 'minutes_played' => 90]]] + $sheet(3, 0, 'win'))
            ->assertStatus(422)->assertJsonPath('error.fields.forfeit.0', 'Un partido por default no lleva alineación ni estadísticas (ficha nula).');
        $this->as($coach)->putJson($this->base."/events/{$id}/player-ratings", ['ratings' => [['player_id' => $ana->id, 'tactics' => 7]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'forfeit_match');
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.forfeit', 'win');
        $this->assertStringContainsString('Sub-12 ganó por default 3–0 a Liceo Norte', UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->value('body'));
        // Corregir a perdido: avisa la corrección.
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet(0, 3, 'loss'))->assertOk();
        $this->assertStringContainsString('perdió por default 0–3 ante Liceo Norte', UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->latest('id')->value('body'));
    }

    public function test_tarjeta_en_vivo(): void
    {
        ['coach' => $coach, 'team' => $team, 'otro' => $otro, 'ana' => $ana, 'papa' => $papa, 'org' => $org] = $this->setupTeam();
        $ajeno = $this->player($org, $otro, 'Zoe');
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addHour()->toDateTimeString(),
            'opponent_name' => 'Liceo Norte', 'publish' => false, 'callups' => [['player_id' => $ana->id]]])->json('data.id');
        $url = $this->base."/events/{$id}/live-card";
        $this->as($coach)->postJson($url, ['player_id' => $ana->id, 'card' => 'yellow', 'minute' => 23])->assertStatus(422)->assertJsonPath('error.code', 'live_not_allowed');
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk();
        $this->as($coach)->postJson($url, ['player_id' => $ajeno->id, 'card' => 'red'])->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
        $this->as($coach)->postJson($url, ['player_id' => $ana->id, 'card' => 'blue'])->assertStatus(422);
        $this->as($coach)->postJson($url, ['player_id' => $ana->id, 'card' => 'yellow', 'minute' => 23])->assertOk()->assertJsonPath('data.notified', 1);
        $this->as($coach)->postJson($url, ['player_id' => $ana->id, 'card' => 'red'])->assertOk()->assertJsonPath('data.notified', 1);
        $n = UserNotification::where('user_id', $papa->id)->where('kind', 'live_card')->orderBy('id')->get();
        $this->assertSame(['Ana recibió tarjeta amarilla (min. 23)', 'Ana recibió tarjeta roja'], $n->pluck('title')->all());
        $this->assertSame('Sub-12 vs Liceo Norte', $n[0]->body);
        $this->assertSame('yellow', $n[0]->data['card']);
    }

    public function test_duracion_real_del_partido(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        \App\Models\GuardianPlayer::create(['user_id' => $papa->id, 'player_id' => $beto->id, 'verified_at' => now()]);
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addMinutes(5)->toDateTimeString(),
            'opponent_name' => 'Liceo Norte', 'publish' => true, 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]]])->json('data.id');
        $url = $this->base."/events/{$id}";
        // Reloj: 1er tiempo 22:40, 2do 22:40 → 45:20 → 45'.
        $this->travelTo(now()->addHour());
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1]);
        $this->travel(22 * 60 + 40)->seconds();
        $this->as($coach)->postJson("$url/kickoff", ['period' => 1, 'pause' => true]);
        $this->travel(5)->minutes();
        $this->as($coach)->postJson("$url/kickoff", ['period' => 2]);
        $this->travel(22 * 60 + 40)->seconds();
        $this->as($coach)->postJson("$url/kickoff", ['period' => 2, 'pause' => true]);
        $this->as($coach)->putJson("$url/match-sheet", ['score_us' => 1, 'score_them' => 0, 'publish' => true, 'actions' => [],
            'lineup' => [['player_id' => $ana->id, 'is_starter' => true, 'minutes_played' => 45], ['player_id' => $beto->id, 'is_starter' => false, 'minutes_played' => 20]]])->assertOk();
        $this->as($coach)->getJson($url)->assertJsonPath('data.duration_minutes', 45);
        $body = UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->pluck('body')->implode(' | ');
        $this->assertStringContainsString("Ana jugó todo el partido (45').", $body);
        $this->assertStringContainsString('Beto jugó 20 minutos.', $body);
        // La PC puede mandar la duración.
        $this->as($coach)->putJson("$url/match-sheet", ['score_us' => 1, 'score_them' => 0, 'duration_minutes' => 50, 'actions' => [],
            'lineup' => [['player_id' => $ana->id, 'is_starter' => true, 'minutes_played' => 45]]])->assertOk();
        $this->as($coach)->getJson($url)->assertJsonPath('data.duration_minutes', 50);
    }

    public function test_correccion_de_ficha_avisa_solo_a_los_afectados(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa, 'org' => $org] = $this->setupTeam();
        $mama = $this->guardian('mama@x.test');
        GuardianPlayer::create(['user_id' => $mama->id, 'player_id' => $beto->id, 'verified_at' => now()]);
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addHour()->toDateTimeString(),
            'opponent_name' => 'Liceo Norte', 'publish' => true, 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]]])->json('data.id');
        $sheet = fn (array $anaActions, int $anaMin) => ['score_us' => 1, 'score_them' => 0, 'publish' => true,
            'lineup' => [['player_id' => $ana->id, 'is_starter' => true, 'minutes_played' => $anaMin], ['player_id' => $beto->id, 'is_starter' => true, 'minutes_played' => 90]],
            'actions' => array_merge([['stat_code' => 'goal', 'player_id' => $beto->id]], $anaActions)];
        $res = fn ($u) => UserNotification::where('user_id', $u->id)->where('kind', 'match_result');
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet([], 90))->assertOk();
        $this->assertSame([1, 1], [$res($papa)->count(), $res($mama)->count()]);

        // Misma ficha: nadie. Tarjeta y minutos a Ana: solo a su papá.
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet([], 90))->assertOk();
        $this->assertSame([1, 1], [$res($papa)->count(), $res($mama)->count()]);
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet([['stat_code' => 'yellow_card', 'player_id' => $ana->id]], 45))->assertOk();
        $this->assertSame([2, 1], [$res($papa)->count(), $res($mama)->count()]);
        $last = $res($papa)->latest('id')->first();
        $this->assertStringStartsWith('Ficha corregida: ', $last->title);
        $this->assertSame('Se corrigió la ficha de Ana vs Liceo Norte: 1 tarjeta amarilla, jugó 45 minutos.', $last->body);
        $this->assertSame('true', $last->data['corrected']);
    }

    public function test_asistencia_lesion_quitar_y_avisos(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $q = fn () => UserNotification::where('user_id', $papa->id)->where('kind', 'attendance');
        $id = $this->as($coach)->postJson($this->base.'/events', [
            'team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->subHour()->toDateTimeString(), 'opponent_name' => 'X',
            'publish' => false, 'callups' => [['player_id' => $ana->id]],
        ])->json('data.id');

        $inj = fn () => UserNotification::where('user_id', $papa->id)->where('kind', 'injury');
        // «Lesión» = no asiste por estar lesionado: aviso normal (no urgente). En borrador no se avisa nada.
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'injured', 'note' => 'Tobillo'], ['player_id' => $beto->id, 'status' => 'present']]])
            ->assertOk()->assertJsonPath('data.notified', 0);
        // Al publicar: aviso normal de asistencia.
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk();
        $this->assertSame('Ana: Lesión.', $q()->value('body'));
        $this->assertSame(0, $inj()->count());

        // Guardar igual no repite; corregir avisa solo al que cambió.
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'injured']]])->assertJsonPath('data.notified', 0);
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'present']]])->assertJsonPath('data.notified', 1);
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'injured']]])->assertJsonPath('data.notified', 1);
        $this->assertSame('Rectificación: Ana no asiste por lesión.', $q()->latest('id')->value('body'));
        $this->assertSame([3, 0], [$q()->count(), $inj()->count()]);

        // status null quita la marca; "late" ya no se acepta.
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $beto->id, 'status' => null]]])->assertOk();
        $this->as($coach)->getJson($this->base."/events/{$id}")->assertJsonCount(1, 'data.attendance');
        // "Llegó tarde" (late) vuelve a existir: avisa y cuenta aparte.
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'late']]])->assertJsonPath('data.notified', 1);
        $this->assertSame('Rectificación: Ana llegó tarde.', $q()->latest('id')->value('body'));
        // En un entreno la asistencia no avisa (tampoco la lesión).
        $tr = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training', 'starts_at' => now()->subHour()->toDateTimeString(), 'publish' => true, 'callups' => [['player_id' => $ana->id]]])->json('data.id');
        $this->as($coach)->putJson($this->base."/events/{$tr}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'injured']]])->assertJsonPath('data.notified', 0);
        $this->as($coach)->putJson($this->base."/events/{$tr}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'late']]])->assertJsonPath('data.notified', 0);
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/stats")->assertJsonPath('data.attendance.late', 2);
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'injured']]])->assertOk();
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $ana->id, 'status' => 'tarde']]])->assertStatus(422);

        // La App ve "injured" en estadísticas y en el detalle.
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/stats")->assertOk()->assertJsonPath('data.attendance.injured', 1);
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.attendance.status', 'injured');
    }

    public function test_borrador_sin_fecha_y_requisitos_para_publicar(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana] = $this->setupTeam();
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => null, 'publish' => false])
            ->assertCreated()->assertJsonPath('data.starts_at', null)->assertJsonPath('data.display_title', 'Sub-12 · Partido')->json('data.id');
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['location' => 'Cancha 2', 'starts_at' => null])->assertOk();

        // Aparece en undated_drafts (con filtros) y no en el calendario.
        $this->as($coach)->getJson($this->base.'/events?undated_drafts=1&type=match')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id);
        $this->as($coach)->getJson($this->base.'/events?undated_drafts=1&type=training')->assertJsonCount(0, 'data');
        $this->as($coach)->getJson($this->base.'/events?undated_drafts=1&sport_id='.\App\Models\Sport::where('code', 'basketball')->value('id'))->assertJsonCount(0, 'data');
        $this->assertNotContains($id, collect($this->as($coach)->getJson($this->base.'/events')->json('data'))->pluck('id')->all());

        // Publicar sin fecha ni rival, y luego sin convocados.
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertStatus(422)->assertJsonPath('error.code', 'publish_incomplete')
            ->assertJsonStructure(['error' => ['fields' => ['starts_at', 'opponent_name']]]);
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['starts_at' => now()->addDays(3)->toDateTimeString(), 'opponent_name' => 'Rival'])->assertOk();
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertStatus(422)->assertJsonPath('error.code', 'callups_required');
        $this->as($coach)->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $ana->id]]])->assertOk();
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk();

        // Publicado: no se le quita la fecha ni el rival.
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['starts_at' => null])->assertStatus(422);
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['opponent_name' => ''])->assertStatus(422);

        // POST con publish:true sin rival.
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addDay()->toDateTimeString(), 'publish' => true, 'callups' => [['player_id' => $ana->id]]])
            ->assertStatus(422)->assertJsonPath('error.code', 'publish_incomplete');
        // Publicar un entreno sin fecha tampoco.
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training', 'publish' => true])
            ->assertStatus(422)->assertJsonPath('error.fields.starts_at.0', 'La fecha es obligatoria para publicar.');
    }

    public function test_borrar_publicado_exige_cancelar(): void
    {
        ['org' => $org, 'coach' => $coach, 'team' => $team, 'ana' => $ana] = $this->setupTeam();
        $admin = $this->member($org, 'admin@x.test', 'org_admin');
        $director = $this->member($org, 'dir@x.test', 'director');
        $mk = fn (bool $pub) => $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training', 'starts_at' => now()->addDay()->toDateTimeString(), 'publish' => $pub, 'callups' => [['player_id' => $ana->id]]])->json('data.id');
        $pub = $mk(true);
        $draft = $mk(false);
        // Solo el admin borra: coach y director → 403, también en borradores y cancelados.
        $this->as($coach)->deleteJson($this->base."/events/{$draft}")->assertForbidden();
        $this->as($director)->deleteJson($this->base."/events/{$draft}")->assertForbidden();
        $this->as($admin)->deleteJson($this->base."/events/{$pub}")->assertStatus(422)->assertJsonPath('error.code', 'event_must_cancel');
        $this->as($coach)->patchJson($this->base."/events/{$pub}", ['status' => 'cancelled'])->assertOk();
        $this->as($coach)->deleteJson($this->base."/events/{$pub}")->assertForbidden();
        $this->as($admin)->deleteJson($this->base."/events/{$pub}")->assertOk();
        $this->as($admin)->deleteJson($this->base."/events/{$draft}")->assertOk();
        $this->as($admin)->getJson($this->base.'/access')->assertJsonPath('data.permissions.delete_events', true);
        $this->as($coach)->getJson($this->base.'/access')->assertJsonPath('data.permissions.delete_events', false);
    }

    public function test_errores_de_validacion_en_espanol(): void
    {
        ['coach' => $coach] = $this->setupTeam();
        $r = $this->as($coach)->postJson($this->base.'/events', ['type' => 'xx'])->assertStatus(422);
        $this->assertSame('El equipo es obligatorio.', $r->json('error.fields.team_id.0'));
        $this->assertStringNotContainsString('validation.', json_encode($r->json(), JSON_UNESCAPED_UNICODE));
    }

    public function test_hora_por_definir_en_borrador(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana] = $this->setupTeam();
        $day = now()->addDays(5)->toDateString();
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => $day, 'time_pending' => true,
            'opponent_name' => 'R', 'publish' => false, 'callups' => [['player_id' => $ana->id]]])
            ->assertCreated()->assertJsonPath('data.time_pending', true)->json('data.id');
        $this->as($coach)->getJson($this->base."/events/{$id}")->assertJsonPath('data.time_pending', true);
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertStatus(422)->assertJsonPath('error.code', 'publish_incomplete')
            ->assertJsonPath('error.fields.starts_at.0', 'La hora es obligatoria para publicar.');
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => $day, 'time_pending' => true,
            'opponent_name' => 'R', 'publish' => true, 'callups' => [['player_id' => $ana->id]]])->assertStatus(422);
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['starts_at' => $day.' 16:30', 'time_pending' => false])->assertOk();
        $this->as($coach)->postJson($this->base."/events/{$id}/publish")->assertOk()->assertJsonPath('data.time_pending', false);
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['time_pending' => true])->assertStatus(422);
    }

    public function test_entrenos_recurrentes_con_un_aviso_por_padre(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        // El papá tiene a los dos hijos convocados: recibe un solo aviso.
        \App\Models\GuardianPlayer::firstOrCreate(['user_id' => $papa->id, 'player_id' => $beto->id]);
        $from = now()->addDay()->startOfWeek()->addWeek(); // un lunes futuro
        $body = ['team_id' => $team->id, 'type' => 'training', 'from' => $from->toDateString(), 'until' => $from->copy()->addDays(20)->toDateString(),
            'weekdays' => [1, 3], 'time' => '17:30', 'location' => 'Cancha', 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]], 'notify' => true];

        $r = $this->as($coach)->postJson($this->base.'/events/series', $body)->assertCreated()->assertJsonPath('data.count', 6);
        $sid = $r->json('data.series_id');
        $events = \App\Models\Event::where('series_id', $sid)->orderBy('starts_at')->get();
        $this->assertCount(6, $events);
        $this->assertSame('17:30', $events->first()->starts_at->format('H:i'));
        $this->assertSame(12, \App\Models\EventCallup::whereIn('event_id', $events->pluck('id'))->count());
        $this->assertFalse($events->contains(fn ($e) => $e->isDraft()));
        $n = UserNotification::where('user_id', $papa->id)->get();
        $this->assertCount(1, $n);
        $this->assertSame('trainings', $n[0]->kind);
        $this->assertStringStartsWith('Se programaron 6 entrenos de Sub-12: lunes y miércoles, 5:30 p. m., del ', $n[0]->body);
        $this->assertStringNotContainsString('Ana', $n[0]->body);

        // Repetir con la misma Idempotency-Key no duplica.
        $k = ['Idempotency-Key' => 'serie-1'];
        $a = $this->as($coach)->withHeaders($k)->postJson($this->base.'/events/series', ['weekdays' => [5]] + $body)->json('data.series_id');
        $b = $this->as($coach)->withHeaders($k)->postJson($this->base.'/events/series', ['weekdays' => [5]] + $body)->json('data.series_id');
        $this->assertSame($a, $b);
        $this->flushHeaders();

        // Límites.
        $this->as($coach)->postJson($this->base.'/events/series', ['callups' => []] + $body)->assertStatus(422);
        $this->as($coach)->postJson($this->base.'/events/series', ['until' => $from->copy()->addYears(2)->toDateString()] + $body)->assertStatus(422);
        $this->as($coach)->postJson($this->base.'/events/series', ['weekdays' => [1, 2, 3, 4, 5, 6, 7], 'until' => $from->copy()->addDays(300)->toDateString()] + $body)
            ->assertStatus(422)->assertJsonPath('error.code', 'series_too_large');
    }

    public function test_entreno_unico_con_notify_avisa_sin_nombres(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'papa' => $papa] = $this->setupTeam();
        $at = now()->addDays(2)->setTime(7, 5);
        $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training', 'starts_at' => $at->toDateTimeString(),
            'publish' => true, 'notify' => true, 'callups' => [['player_id' => $ana->id]]])->assertCreated();
        $n = UserNotification::where('user_id', $papa->id)->sole();
        $this->assertSame('trainings', $n->kind);
        $this->assertSame('Se programó un entreno de Sub-12: '.$at->locale('es')->translatedFormat('l j \d\e F').', 7:05 a. m.', $n->body);
    }

    public function test_rango_de_120_dias(): void
    {
        ['coach' => $coach] = $this->setupTeam();
        $this->as($coach)->getJson($this->base.'/events?from=2026-01-01&to=2026-05-01')->assertOk();
        $this->as($coach)->getJson($this->base.'/events?from=2026-01-01&to=2026-05-02')->assertStatus(422)->assertJsonPath('error.code', 'range_too_large');
    }

    public function test_crear_publicado_con_convocatoria_avisa_y_valida_plantilla(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'papa' => $papa] = $this->setupTeam();
        $base = ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->addDays(2)->toDateTimeString(), 'opponent_name' => 'X'];
        $ajeno = $this->player($this->makeOrg('otra'), null, 'Zoe');
        $this->as($coach)->postJson($this->base.'/events', $base + ['callups' => [['player_id' => $ajeno->id]]])->assertStatus(422);
        $this->assertSame(0, \App\Models\Event::count());

        $this->as($coach)->postJson($this->base.'/events', $base + ['callups' => [['player_id' => $ana->id]]])
            ->assertCreated()->assertJsonPath('data.is_draft', false);
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->where('kind', 'callup')->count());
    }

    public function test_cancelar_avisa_a_los_padres(): void
    {
        ['coach' => $coach, 'team' => $team, 'papa' => $papa] = $this->setupTeam();
        $id = $this->crearPartido($coach, $team);
        $this->as($coach)->patchJson($this->base."/events/{$id}", ['status' => 'cancelled'])->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertSame(1, UserNotification::where('user_id', $papa->id)->where('kind', 'event_cancelled')->count());
    }

    public function test_asistencia(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto] = $this->setupTeam();
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training', 'starts_at' => now()->subHour()])->json('data.id');
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [
            ['player_id' => $ana->id, 'status' => 'present'], ['player_id' => $beto->id, 'status' => 'excused', 'note' => 'Enfermo'],
        ]])->assertOk();
        $this->as($coach)->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $beto->id, 'status' => 'injured']]])->assertOk();
        $this->as($coach)->getJson($this->base."/events/{$id}")->assertOk()->assertJsonCount(2, 'data.attendance');
    }

    public function test_marcador_en_vivo_al_notificar(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $mamaBeto = $this->guardian('mb@x.test');
        \App\Models\GuardianPlayer::create(['user_id' => $mamaBeto->id, 'player_id' => $beto->id]);
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->subMinutes(30)->toDateTimeString(),
            'opponent_name' => 'Tigres', 'publish' => true, 'callups' => [['player_id' => $ana->id], ['player_id' => $beto->id]]])->json('data.id');
        $live = fn ($b) => $this->as($coach)->postJson($this->base."/events/{$id}/live-score", $b);
        $kind = fn ($u) => UserNotification::where('user_id', $u->id)->where('kind', 'live_score')->orderBy('id');

        // Antes de notificar, la App no ve nada.
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.live', null);

        // Gol de Ana: su papá recibe "¡Gol de Ana!"; la mamá de Beto, "¡Gol de Sub-12!" (sin el nombre de otro niño).
        $live(['score_us' => 1, 'score_them' => 0, 'side' => 'us', 'scorer_player_id' => $ana->id])->assertOk()->assertJsonPath('data.notified', 2)->assertJsonPath('data.live.score_us', 1);
        $this->assertSame(['¡Gol de Ana!', 'Sub-12 1 – 0 Tigres'], [$kind($papa)->value('title'), $kind($papa)->value('body')]);
        $this->assertSame('Ana', $kind($papa)->first()->data['child_name']);
        $this->assertSame('¡Gol de Sub-12!', $kind($mamaBeto)->value('title'));
        $this->assertArrayNotHasKey('child_name', $kind($mamaBeto)->first()->data);

        // Mismo marcador otra vez: no reenvía.
        $live(['score_us' => 1, 'score_them' => 0, 'side' => 'us', 'scorer_player_id' => $ana->id])->assertJsonPath('data.notified', 0)->assertJsonPath('data.changed', false);
        // Gol del rival.
        $live(['score_us' => 1, 'score_them' => 1, 'side' => 'them'])->assertJsonPath('data.notified', 2);
        $this->assertSame('Gol de Tigres.', UserNotification::where('user_id', $papa->id)->where('kind', 'live_score')->latest('id')->value('title'));
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.live.score_them', 1)->assertJsonPath('data.score_us', null);
        $this->as($papa)->getJson('/api/app/events?from='.now()->subDay()->toDateString())->assertJsonPath('data.0.live.score_us', 1);
        $this->as($coach)->getJson($this->base."/events/{$id}")->assertJsonPath('data.live.score_us', 1);

        // Goleador que no es del equipo; padre no puede; borrador no.
        $live(['score_us' => 2, 'score_them' => 1, 'side' => 'us', 'scorer_player_id' => $this->player($this->makeOrg('otra'), null, 'Zoe')->id])->assertStatus(422);
        $this->as($papa)->postJson($this->base."/events/{$id}/live-score", ['score_us' => 5, 'score_them' => 0, 'side' => 'us'])->assertForbidden();

        // Al publicar el resultado final, live pasa a null.
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", ['score_us' => 2, 'score_them' => 1, 'publish' => true, 'lineup' => [], 'actions' => []])->assertOk();
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertJsonPath('data.live', null)->assertJsonPath('data.score_us', 2);
        $live(['score_us' => 3, 'score_them' => 1, 'side' => 'us'])->assertStatus(422)->assertJsonPath('error.code', 'live_not_allowed');
    }

    public function test_penales_gol_en_contra_y_avisos(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'match', 'starts_at' => now()->subHours(3)->toDateTimeString(),
            'opponent_name' => 'Liceo Norte', 'publish' => true, 'callups' => [['player_id' => $ana->id]]])->json('data.id');
        $sheet = fn (array $extra) => $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", array_merge([
            'score_us' => 1, 'score_them' => 1, 'publish' => true, 'lineup' => [['player_id' => $ana->id], ['player_id' => $beto->id]],
            'actions' => [['stat_code' => 'goal', 'player_id' => $ana->id], ['stat_code' => 'goal_conceded', 'player_id' => $beto->id]],
        ], $extra));
        $kicks = [['player_id' => $ana->id, 'scored' => true], ['player_id' => $beto->id, 'scored' => false], ['player_id' => $ana->id, 'scored' => true]];

        // Validaciones.
        $sheet(['score_us' => 2, 'shootout' => ['score_us' => 2, 'score_them' => 1, 'kicks' => $kicks]])->assertStatus(422)->assertJsonPath('error.fields.shootout.0', 'Solo hay penales si el partido terminó empatado.');
        $sheet(['shootout' => ['score_us' => 3, 'score_them' => 1, 'kicks' => $kicks]])->assertStatus(422);
        $sheet(['shootout' => ['score_us' => 2, 'score_them' => 2, 'kicks' => $kicks]])->assertStatus(422);
        $ajeno = $this->player($this->makeOrg('otra'), null, 'Zoe');
        $sheet(['shootout' => ['score_us' => 1, 'score_them' => 0, 'kicks' => [['player_id' => $ajeno->id, 'scored' => true]]]])->assertStatus(422);

        // Válido: 1–1 (2–1 en penales). Gol en contra no suma al marcador ni da advertencia.
        $r = $sheet(['shootout' => ['score_us' => 2, 'score_them' => 1, 'kicks' => $kicks]])->assertOk()
            ->assertJsonPath('data.shootout.score_us', 2)->assertJsonPath('data.warnings', []);
        $this->assertCount(3, $r->json('data.shootout.kicks'));
        $this->assertSame('Sub-12 1–1 Liceo Norte (2–1 en penales). Ana: 1 gol.', UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->value('body'));
        $this->as($coach)->getJson($this->base.'/events?from='.now()->subDay()->toDateString())->assertJsonPath('data.0.shootout.score_them', 1);

        // App: marcador de penales sin los cobros ajenos; penales y gol en contra del hijo.
        $app = $this->as($papa)->getJson("/api/app/children/{$ana->id}/events/{$id}")->assertOk()
            ->assertJsonPath('data.shootout', ['score_us' => 2, 'score_them' => 1])->assertJsonPath('data.child_shootout', ['taken' => 2, 'scored' => 2])
            ->assertJsonPath('data.child_timeline.0.stat_code', 'goal')->assertJsonPath('data.child_timeline.0.type', 'stat');
        $this->as($papa)->getJson('/api/app/events?from='.now()->subDay()->toDateString())->assertJsonPath('data.0.shootout.score_us', 2);
        $this->as($papa)->getJson("/api/app/children/{$beto->id}/events/{$id}")->assertStatus(403);

        // Corregir solo los penales vuelve a avisar.
        $before = UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->count();
        $sheet(['shootout' => ['score_us' => 3, 'score_them' => 1, 'kicks' => array_merge($kicks, [['player_id' => $beto->id, 'scored' => true]])]])->assertOk();
        $this->assertSame($before + 1, UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->count());
        // null borra los penales.
        $sheet(['shootout' => null])->assertOk()->assertJsonPath('data.shootout', null);
    }

    public function test_ficha_del_partido_estadisticas_y_aviso_de_resultado(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana, 'beto' => $beto, 'papa' => $papa] = $this->setupTeam();
        $id = $this->crearPartido($coach, $team);

        $sheet = [
            'score_us' => 2, 'score_them' => 1,
            'lineup' => [
                ['player_id' => $ana->id, 'is_starter' => true, 'minutes_played' => 60, 'jersey_number' => 9],
                ['player_id' => $beto->id, 'is_starter' => false, 'minutes_played' => 20],
            ],
            'actions' => [
                ['stat_code' => 'goal', 'player_id' => $ana->id, 'minute' => 10],
                ['stat_code' => 'goal', 'player_id' => $ana->id, 'minute' => 35],
                ['stat_code' => 'yellow_card', 'player_id' => $beto->id],
                ['type' => 'sub_in', 'player_id' => $beto->id, 'related_player_id' => $ana->id, 'minute' => 40],
            ],
        ];

        // Borrador: no avisa.
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet)->assertOk()->assertJsonPath('data.status', 'scheduled')->assertJsonPath('data.warnings', []);
        $this->assertSame(0, UserNotification::where('kind', 'match_result')->count());

        // Publicar: finaliza y avisa al padre de Ana con sus goles.
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet + ['publish' => true])->assertOk()->assertJsonPath('data.status', 'finished');
        $n = UserNotification::where('user_id', $papa->id)->where('kind', 'match_result')->first();
        $this->assertNotNull($n);
        $this->assertStringContainsString('Sub-12 2–1 Colegio Rival', $n->body);
        $this->assertStringContainsString('Ana: 2 gol', $n->body);

        $stats = PlayerEventStat::where('event_id', $id)->where('player_id', $ana->id)->first();
        $this->assertSame(['goal' => 2], $stats->stats);
        $this->assertSame(60, $stats->minutes_played);

        // Volver a guardar igual (reintento): sin duplicar nada.
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet + ['publish' => true])->assertOk();
        $this->assertSame(1, UserNotification::where('kind', 'match_result')->count());
        $this->assertSame(2, PlayerEventStat::where('event_id', $id)->count());

        // Corregir el marcador: aviso de corrección.
        $sheet['score_us'] = 3;
        $sheet['actions'][] = ['stat_code' => 'goal', 'player_id' => $beto->id];
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", $sheet + ['publish' => true])->assertOk();
        $this->assertSame(2, UserNotification::where('kind', 'match_result')->count());
        $this->assertStringStartsWith('Resultado corregido', UserNotification::orderByDesc('id')->first()->title);

        // No se puede borrar con resultado publicado (ni siquiera el admin).
        $admin = $this->member(\App\Models\Organization::where('slug', 'colegio-demo')->first(), 'admin2@x.test', 'org_admin');
        $this->as($admin)->deleteJson($this->base."/events/{$id}")->assertStatus(422)->assertJsonPath('error.code', 'event_has_result');
    }

    public function test_ficha_valida_deporte_y_plantilla_y_avisa_si_no_cuadra(): void
    {
        ['coach' => $coach, 'team' => $team, 'ana' => $ana] = $this->setupTeam();
        $id = $this->crearPartido($coach, $team);

        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", [
            'score_us' => 1, 'score_them' => 0, 'lineup' => [], 'actions' => [['stat_code' => 'point_3', 'player_id' => $ana->id]],
        ])->assertStatus(422);

        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", [
            'score_us' => 3, 'score_them' => 0, 'lineup' => [], 'actions' => [['stat_code' => 'goal', 'player_id' => $ana->id]],
        ])->assertOk()->assertJsonCount(1, 'data.warnings');
    }

    public function test_ficha_solo_para_partidos(): void
    {
        ['coach' => $coach, 'team' => $team] = $this->setupTeam();
        $id = $this->as($coach)->postJson($this->base.'/events', ['team_id' => $team->id, 'type' => 'training', 'starts_at' => now()])->json('data.id');
        $this->as($coach)->putJson($this->base."/events/{$id}/match-sheet", ['score_us' => 0, 'score_them' => 0, 'lineup' => [], 'actions' => []])
            ->assertStatus(422)->assertJsonPath('error.code', 'not_a_match');
    }
}
