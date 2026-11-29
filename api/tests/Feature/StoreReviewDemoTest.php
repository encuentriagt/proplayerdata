<?php

namespace Tests\Feature;

use App\Console\Commands\StoreReviewDemo;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class StoreReviewDemoTest extends TestCase
{
    use RefreshDatabase;

    public function test_crea_la_cuenta_demo_con_datos_y_envia_credenciales_por_correo(): void
    {
        Mail::fake();
        Storage::fake('local');
        $this->artisan('ppd:store-demo')->assertFailed(); // falta --send-to
        $this->artisan('ppd:store-demo', ['--send-to' => 'dueno@x.test'])->doesntExpectOutputToContain('Contraseña')->assertSuccessful();

        $u = User::guardians()->where('email', StoreReviewDemo::EMAIL)->sole();
        $t = $u->createToken('platform:android', ['basic'])->plainTextToken;
        $this->app['auth']->forgetGuards();
        $kids = $this->withToken($t)->getJson('/api/app/children')->assertOk()->assertJsonCount(2, 'data')->json('data');
        $this->assertNotSame($kids[0]['organization']['id'], $kids[1]['organization']['id']);
        $sofia = collect($kids)->firstWhere('first_name', 'Sofía');
        $this->assertCount(2, $sofia['teams']);

        $cal = $this->withToken($t)->getJson('/api/app/events?from='.now()->subDays(10)->toDateString().'&to='.now()->addDays(10)->toDateString())->assertOk()->json('data');
        $this->assertGreaterThanOrEqual(6, count($cal));
        $played = collect($cal)->first(fn ($e) => $e['opponent_name'] === 'Colegio Norte');
        $d = $this->withToken($t)->getJson("/api/app/children/{$sofia['id']}/events/{$played['id']}")->assertOk();
        $this->assertSame(2, $d->json('data.score_us'));
        $this->assertNotEmpty($d->json('data.child_timeline'));
        $soccer = collect($sofia['teams'])->firstWhere('sport.code', 'soccer')['sport']['id'];
        $this->withToken($t)->getJson("/api/app/children/{$sofia['id']}/evaluation?sport_id={$soccer}")->assertJsonPath('data.attributes.0.value', 92);
        $this->withToken($t)->getJson("/api/app/children/{$sofia['id']}/reports")->assertJsonCount(1, 'data');
        $this->withToken($t)->getJson("/api/app/children/{$sofia['id']}/stats")->assertOk();

        // Sin --reset no duplica; --rotate cambia la contraseña y cierra sesiones.
        $this->artisan('ppd:store-demo', ['--send-to' => 'dueno@x.test'])->assertSuccessful();
        $this->assertSame(1, User::where('email', StoreReviewDemo::EMAIL)->count());
        $this->artisan('ppd:store-demo', ['--send-to' => 'dueno@x.test', '--rotate' => true])->assertSuccessful();
        $this->assertSame(0, $u->tokens()->count());
        $this->artisan('ppd:store-demo', ['--send-to' => 'dueno@x.test', '--reset' => true])->assertSuccessful();
        $this->assertSame(1, User::where('email', StoreReviewDemo::EMAIL)->count());
    }
}
