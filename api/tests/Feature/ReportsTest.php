<?php

namespace Tests\Feature;

use App\Models\GuardianPlayer;
use App\Models\PlayerReport;
use App\Models\UserNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Support\BuildsOrgs;
use Tests\TestCase;

/** Reportes PDF: el coach los sube (por jugador o por equipo) y el padre los ve con URL firmada. */
class ReportsTest extends TestCase
{
    use BuildsOrgs, RefreshDatabase;

    private string $base = '/api/pc/orgs/colegio-demo';

    private function pdf(string $name = 'r.pdf'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
    }

    public function test_subir_por_jugador_y_por_equipo_y_ver_en_la_app(): void
    {
        Storage::fake('local');
        $org = $this->makeOrg();
        $team = $this->team($org, 'Sub-12', 'soccer');
        $coach = $this->member($org, 'c@x.test', 'coach');
        $this->assign($team, $coach);
        $ana = $this->player($org, $team, 'Ana');
        $beto = $this->player($org, $team, 'Beto');
        $papa = $this->guardian('papa@x.test');
        GuardianPlayer::create(['user_id' => $papa->id, 'player_id' => $ana->id]);
        $body = ['type' => 'weekly', 'title' => 'Semana 1', 'period_start' => '2026-11-23', 'period_end' => '2026-11-29', 'team_id' => $team->id];

        // Archivo que no es PDF de verdad.
        $fake = UploadedFile::fake()->createWithContent('x.pdf', 'hola');
        $this->as($coach)->post($this->base."/players/{$ana->id}/reports", $body + ['file' => $fake], ['Accept' => 'application/json'])->assertStatus(422);

        $this->as($coach)->post($this->base."/players/{$ana->id}/reports", $body + ['file' => $this->pdf()], ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonPath('data.title', 'Semana 1')->assertJsonPath('data.team.sport.code', 'soccer');
        $n = UserNotification::where('user_id', $papa->id)->where('kind', 'report')->sole();
        $this->assertSame('Nuevo reporte: Ana', $n->title);
        $this->assertSame('Ana', $n->data['child_name']);

        // Por equipo: una fila por jugador activo, mismo archivo.
        $this->as($coach)->post($this->base."/teams/{$team->id}/reports", ['type' => 'season', 'title' => 'Temporada 2026', 'period_start' => '2026-01-01', 'period_end' => '2026-12-31', 'file' => $this->pdf()], ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonPath('data.count', 2);
        $this->assertSame(1, PlayerReport::where('type', 'season')->distinct()->count('path'));

        // App: solo los de su hijo, con filtros y URL firmada que sirve el PDF.
        $r = $this->as($papa)->getJson("/api/app/children/{$ana->id}/reports")->assertOk()->assertJsonCount(2, 'data');
        $this->as($papa)->getJson("/api/app/children/{$ana->id}/reports?type=weekly")->assertJsonCount(1, 'data');
        $this->as($papa)->getJson("/api/app/children/{$beto->id}/reports")->assertForbidden();
        $url = $r->json('data.0.url');
        $this->app['auth']->forgetGuards();
        $res = $this->get($url)->assertOk();
        $this->assertStringContainsString('application/pdf', $res->headers->get('Content-Type'));
        $this->get(preg_replace('/signature=[^&]+/', 'signature=x', $url))->assertForbidden();

        // Borrar uno del lote no borra el archivo compartido.
        $one = PlayerReport::where('type', 'season')->where('player_id', $beto->id)->value('id');
        $path = PlayerReport::find($one)->path;
        $this->as($coach)->deleteJson($this->base."/reports/{$one}")->assertOk();
        Storage::disk('local')->assertExists($path);
    }
}
