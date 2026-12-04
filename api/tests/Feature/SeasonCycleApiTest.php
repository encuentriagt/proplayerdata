<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\BuildsOrgs;
use Tests\TestCase;

class SeasonCycleApiTest extends TestCase
{
    use BuildsOrgs, RefreshDatabase;

    public function test_vista_previa_y_temporada_guardada_traen_el_ciclo(): void
    {
        $org = $this->makeOrg();
        $admin = $this->member($org, 'a@x.test', 'org_admin');
        $b = '/api/pc/orgs/colegio-demo/seasons';
        $this->as($admin)->getJson($b.'/cycle?starts_on=2026-08-01&ends_on=2027-06-30')->assertOk()->assertJsonPath('data.cycle', 'american');
        $this->as($admin)->getJson($b.'/cycle?starts_on=2026-08-01&ends_on=2026-01-01')->assertStatus(422);
        $this->as($admin)->postJson($b, ['name' => '2026', 'starts_on' => '2026-01-01', 'ends_on' => '2026-12-31'])->assertCreated()
            ->assertJsonPath('data.cycle', 'guatemalan')->assertJsonPath('data.cycle_label', 'Ciclo guatemalteco')
            ->assertJsonStructure(['data' => ['progress' => ['status', 'percent', 'percent_exact', 'days_total', 'days_elapsed', 'days_left']]]);
        $this->as($admin)->getJson($b)->assertJsonPath('data.0.cycle', 'guatemalan');
    }

    public function test_temporada_actual_automatica_por_fechas(): void
    {
        $this->travelTo(\Carbon\Carbon::parse('2026-12-03 10:00', 'America/Guatemala'));
        $org = $this->makeOrg();
        $admin = $this->member($org, 'a@x.test', 'org_admin');
        $b = '/api/pc/orgs/colegio-demo/seasons';
        $cur = fn () => \App\Models\Season::where('organization_id', $org->id)->where('is_current', true)->value('name');

        // «2025» marcada a mano; al crear «2026-2027» (incluye hoy) la manual se respeta.
        $old = $this->as($admin)->postJson($b, ['name' => 'temporada 2025', 'starts_on' => '2025-01-15', 'ends_on' => '2025-10-31', 'is_current' => true])->json('data.id');
        $new = $this->as($admin)->postJson($b, ['name' => 'Temporada 2026-2027', 'starts_on' => '2026-08-01', 'ends_on' => '2027-06-30'])->json('data.id');
        $this->assertSame('temporada 2025', $cur());
        $this->as($admin)->getJson($b)->assertJsonPath('data.1.current_is_manual', true);

        // La regla diaria tampoco la cambia (la manual es posterior al inicio de la 2026-2027)…
        $this->artisan('ppd:seasons-auto')->assertExitCode(0);
        $this->assertSame('temporada 2025', $cur());
        // …hasta que empiece otra temporada: «2027-2028» empieza el 1 jul 2027.
        $this->as($admin)->postJson($b, ['name' => '2027-2028', 'starts_on' => '2027-07-01', 'ends_on' => '2028-06-30'])->assertCreated();
        $this->travelTo(\Carbon\Carbon::parse('2027-07-01 00:05', 'America/Guatemala'));
        $this->artisan('ppd:seasons-auto');
        $this->assertSame('2027-2028', $cur());
        $this->assertSame(1, \App\Models\Season::where('organization_id', $org->id)->where('is_current', true)->count());

        // Sin elección manual: editar fechas aplica la regla al momento; si ninguna incluye hoy, se queda la que estaba.
        $this->travelTo(\Carbon\Carbon::parse('2026-12-03 10:00', 'America/Guatemala'));
        $this->as($admin)->patchJson("$b/{$new}", ['ends_on' => '2027-06-29'])->assertOk();
        $this->assertSame('Temporada 2026-2027', $cur());
        $this->as($admin)->patchJson("$b/{$new}", ['starts_on' => '2027-01-01'])->assertOk();
        $this->assertSame('Temporada 2026-2027', $cur());
        // Elegirla a mano otra vez.
        $this->as($admin)->patchJson("$b/{$old}", ['is_current' => true])->assertOk()->assertJsonPath('data.current_is_manual', true);
        $this->assertSame('temporada 2025', $cur());
    }
}
