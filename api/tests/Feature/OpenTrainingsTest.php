<?php

namespace Tests\Feature;

use App\Models\GuardianPlayer;
use App\Models\UserNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\BuildsOrgs;
use Tests\TestCase;

/** Entrenos abiertos (v1.41): «Todos los jugadores» y «Sin equipo». */
class OpenTrainingsTest extends TestCase
{
    use BuildsOrgs, RefreshDatabase;

    private string $base = '/api/pc/orgs/colegio-demo';

    private function escenario(): array
    {
        $org = $this->makeOrg();
        $team = $this->team($org, 'Sub-12');
        $otro = $this->team($org, 'Sub-15');
        $admin = $this->member($org, 'a@x.test', 'org_admin');
        $coach = $this->member($org, 'c@x.test', 'coach');
        $coach2 = $this->member($org, 'c2@x.test', 'coach');
        $this->assign($team, $coach);
        $this->assign($otro, $coach2);
        $ana = $this->player($org, $team, 'Ana');
        $beto = $this->player($org, $otro, 'Beto');
        $libre = $this->player($org, null, 'Libre');
        $papa = $this->guardian('papa@x.test');
        GuardianPlayer::create(['user_id' => $papa->id, 'player_id' => $ana->id, 'verified_at' => now()]);
        $papaLibre = $this->guardian('libre@x.test');
        GuardianPlayer::create(['user_id' => $papaLibre->id, 'player_id' => $libre->id, 'verified_at' => now()]);

        return compact('org', 'team', 'otro', 'admin', 'coach', 'coach2', 'ana', 'beto', 'libre', 'papa', 'papaLibre');
    }

    private function when(): string
    {
        return now()->addDays(2)->setTime(17, 30)->toDateTimeString();
    }

    public function test_sin_equipo_y_permisos(): void
    {
        $e = $this->escenario();
        $this->as($e['coach'])->getJson($this->base.'/access')->assertJsonPath('data.permissions.create_open_trainings', true);
        // GET players?no_team=1: el coach también los ve.
        $this->as($e['coach'])->getJson($this->base.'/players?no_team=1')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.first_name', 'Libre');
        // Un jugador queda sin equipo al salir de su único equipo activo.
        \App\Models\TeamPlayer::where('player_id', $e['beto']->id)->update(['active' => false]);
        $this->as($e['admin'])->getJson($this->base.'/players?no_team=1')->assertJsonCount(2, 'data');
    }

    public function test_no_team_solo_sin_equipo(): void
    {
        $e = $this->escenario();
        $body = ['audience' => 'no_team', 'type' => 'training', 'starts_at' => $this->when(), 'publish' => true, 'notify' => true];
        // Con equipo, partido o un jugador con equipo → 422.
        $this->as($e['coach'])->postJson($this->base.'/events', $body + ['team_id' => $e['team']->id, 'callups' => [['player_id' => $e['libre']->id]]])->assertStatus(422);
        $this->as($e['coach'])->postJson($this->base.'/events', ['type' => 'match'] + $body + ['callups' => [['player_id' => $e['libre']->id]]])->assertStatus(422);
        $this->as($e['coach'])->postJson($this->base.'/events', $body + ['callups' => [['player_id' => $e['ana']->id]]])->assertStatus(422);

        $id = $this->as($e['coach'])->postJson($this->base.'/events', $body + ['callups' => [['player_id' => $e['libre']->id]]])->assertCreated()
            ->assertJsonPath('data.audience', 'no_team')->assertJsonPath('data.audience_name', 'Sin equipo')
            ->assertJsonPath('data.team_id', null)->json('data.id');
        $n = UserNotification::where('user_id', $e['papaLibre']->id)->first();
        $this->assertSame('Entrenos: Sin equipo', $n->title);
        $this->assertStringStartsWith('Se programó un entreno (Sin equipo): ', $n->body);

        // El coach que lo creó lo ve; el otro coach no.
        $this->as($e['coach'])->getJson($this->base."/events/{$id}")->assertOk()->assertJsonPath('data.sport', null);
        $this->as($e['coach2'])->getJson($this->base."/events/{$id}")->assertForbidden();
        $ids = fn ($u) => collect($this->as($u)->getJson($this->base.'/events?from='.now()->toDateString())->json('data'))->pluck('id')->all();
        $this->assertContains($id, $ids($e['coach']));
        $this->assertNotContains($id, $ids($e['coach2']));
        $this->assertContains($id, $ids($e['admin']));
        // Con filtro de equipo no aparece.
        $this->assertSame([], collect($this->as($e['admin'])->getJson($this->base.'/events?team_id='.$e['team']->id)->json('data'))->pluck('id')->all());

        // Asistencia: de los convocados.
        $this->as($e['coach'])->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $e['ana']->id, 'status' => 'present']]])->assertStatus(422);
        $this->as($e['coach'])->putJson($this->base."/events/{$id}/attendance", ['records' => [['player_id' => $e['libre']->id, 'status' => 'present']]])->assertOk();

        // App: el padre lo ve; el de otro jugador no.
        $this->as($e['papaLibre'])->getJson("/api/app/children/{$e['libre']->id}/events/{$id}")->assertOk()->assertJsonPath('data.audience_name', 'Sin equipo');
        $cal = $this->as($e['papaLibre'])->getJson('/api/app/events?from='.now()->toDateString())->assertOk()->json('data');
        $this->assertSame([$id], collect($cal)->pluck('id')->all());
        $this->assertNull($cal[0]['team']);
        $this->as($e['papa'])->getJson("/api/app/children/{$e['ana']->id}/events/{$id}")->assertNotFound();
    }

    public function test_todos_los_jugadores(): void
    {
        $e = $this->escenario();
        $body = ['audience' => 'all', 'type' => 'training', 'starts_at' => $this->when(), 'publish' => true];
        // El coach convoca a los suyos y a los sin equipo, no a los de otro equipo.
        $this->as($e['coach'])->postJson($this->base.'/events', $body + ['callups' => [['player_id' => $e['beto']->id]]])->assertStatus(422);
        // El admin convoca a todos.
        $id = $this->as($e['admin'])->postJson($this->base.'/events', $body + ['callups' => [['player_id' => $e['ana']->id], ['player_id' => $e['beto']->id], ['player_id' => $e['libre']->id]]])
            ->assertCreated()->assertJsonPath('data.audience_name', 'Todos los jugadores')->json('data.id');
        // Entreno informativo: un solo aviso «Entrenos», sin convocatoria.
        $this->assertSame('Entrenos: Todos los jugadores', UserNotification::where('user_id', $e['papa']->id)->value('title'));

        // Los coaches con jugadores convocados lo ven y pueden editar la convocatoria sin perder a los ajenos; sin avisos nuevos.
        $this->as($e['coach2'])->getJson($this->base."/events/{$id}")->assertOk();
        $this->as($e['coach'])->putJson($this->base."/events/{$id}/callups", ['players' => [['player_id' => $e['ana']->id], ['player_id' => $e['beto']->id]]])->assertOk();
        $this->assertSame(1, UserNotification::where('user_id', $e['papa']->id)->count());

        // Serie abierta: un solo aviso por padre aunque no se mande notify.
        $this->as($e['coach'])->postJson($this->base.'/events/series', ['audience' => 'all', 'type' => 'training', 'from' => now()->addDay()->toDateString(),
            'until' => now()->addDays(14)->toDateString(), 'weekdays' => [1, 3], 'time' => '17:00', 'callups' => [['player_id' => $e['ana']->id]]])
            ->assertCreated();
        $this->assertSame(2, UserNotification::where('user_id', $e['papa']->id)->where('kind', 'trainings')->where('title', 'Entrenos: Todos los jugadores')->count());

        // Cancelar avisa a los convocados.
        $this->as($e['admin'])->patchJson($this->base."/events/{$id}", ['status' => 'cancelled'])->assertOk();
        $this->assertSame('Todos los jugadores', UserNotification::where('user_id', $e['papa']->id)->where('kind', 'event_cancelled')->value('title'));
    }
}
