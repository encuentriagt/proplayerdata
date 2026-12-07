import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../../core/time/guatemala_time.dart';
import '../../../core/widgets/error_view.dart';
import '../../../core/widgets/message_banner.dart';
import '../../../core/widgets/radar_chart.dart';
import '../../../core/widgets/sport_icon.dart';
import '../../../core/widgets/v3.dart';
import '../../children/application/children_providers.dart';
import '../../children/data/children_models.dart';
import '../../children/presentation/child_avatar.dart';
import '../application/calendar_providers.dart';
import '../data/event_models.dart';
import 'calendar_screen.dart' show limitText;
import 'callup_answer.dart';
import 'result_hero.dart';
import 'stat_icon.dart';
import '../report/match_report_screen.dart';
import '../share/share_screen.dart';

/// Detalle de un evento: datos generales y, por cada hijo convocado,
/// convocatoria, asistencia, minutos y estadísticas.
class EventDetailScreen extends ConsumerWidget {
  const EventDetailScreen({
    super.key,
    required this.eventId,
    required this.childIds,
    this.preview,
  });

  final int eventId;
  final List<int> childIds;

  /// El evento tal como venía en el calendario (escudo, deporte, colegio).
  final CalendarEvent? preview;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final children = ref.watch(childrenProvider).value ?? const <Child>[];
    final firstDetail = childIds.isEmpty
        ? null
        : ref.watch(
            childEventProvider((childId: childIds.first, eventId: eventId)),
          );
    final detail = firstDetail?.value;
    // El calendario trae más datos (deporte, colegio); el detalle, el
    // marcador más reciente.
    final fresh = detail?.event, cached = preview;
    final event = cached == null || fresh == null
        ? cached ?? fresh
        : cached.copyWith(
            live: fresh.live,
            scoreUs: fresh.scoreUs ?? cached.scoreUs,
            scoreThem: fresh.scoreThem ?? cached.scoreThem,
            status: fresh.status,
            forfeit: fresh.forfeit ?? cached.forfeit,
          );
    final showHero = event != null && event.isMatch && event.hasResult;

    return Scaffold(
      appBar: AppBar(title: Text(event?.typeLabel ?? 'Actividad')),
      body: RefreshIndicator(
        onRefresh: () async {
          for (final id in childIds) {
            ref.invalidate(childEventProvider((childId: id, eventId: eventId)));
          }
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
          children: [
            if (showHero)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(16),
                  child: ResultHero(
                    event: event,
                    shootoutUs: detail?.shootoutUs,
                    shootoutThem: detail?.shootoutThem,
                  ),
                ),
              )
            else
              const SizedBox(height: 16),
            if (event != null)
              _Header(event: event, children: children, showScore: !showHero)
            else if (firstDetail is AsyncError)
              ErrorView(
                error: firstDetail!.error!,
                onRetry: () => ref.invalidate(
                  childEventProvider((
                    childId: childIds.first,
                    eventId: eventId,
                  )),
                ),
              )
            else
              const Padding(
                padding: EdgeInsets.all(32),
                child: Center(child: CircularProgressIndicator()),
              ),
            // Informe PDF, justo debajo de los datos del partido.
            for (final id in childIds)
              _ReportButton(
                eventId: eventId,
                childId: id,
                child: children.where((c) => c.id == id).firstOrNull,
                showName: childIds.length > 1,
                event: event,
              ),
            const SizedBox(height: 16),
            for (final id in childIds)
              _ChildSection(
                eventId: eventId,
                childId: id,
                child: children.where((c) => c.id == id).firstOrNull,
                sportCode: event?.sport?.code,
                event: event,
              ),
          ],
        ),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({
    required this.event,
    required this.children,
    this.showScore = true,
  });

  final CalendarEvent event;
  final List<Child> children;

  /// Falso cuando el resultado ya se muestra en grande arriba.
  final bool showScore;

  @override
  Widget build(BuildContext context) {
    final e = event;
    final text = Theme.of(context).textTheme;
    final start = e.start;
    // Deporte y colegio: del calendario o, si no vienen, del hijo.
    ChildTeam? team;
    Child? owner;
    for (final c in children) {
      for (final t in c.teams) {
        if (t.id == e.teamId) {
          team = t;
          owner = c;
        }
      }
    }
    final sportName = e.sport?.name ?? team?.sport.name;
    final sportCode = e.sport?.code ?? team?.sport.code ?? '';
    final orgName = e.organization?.name ?? owner?.organization.name;
    final teamName = e.team?.name ?? e.teamName ?? team?.name;
    final day = start == null ? null : GuatemalaTime.longDate(start);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                SportBadge(code: sportCode, size: 32),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    [
                      orgName,
                      sportName,
                      teamName,
                    ].whereType<String>().join(' · '),
                    style: text.bodySmall?.copyWith(color: PpdColors.muted),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              e.heading,
              style: text.headlineSmall?.copyWith(
                fontWeight: FontWeight.w700,
                decoration: e.isCancelled ? TextDecoration.lineThrough : null,
              ),
            ),
            if (e.isCancelled) ...[
              const SizedBox(height: 8),
              const MessageBanner('Esta actividad se canceló.'),
            ],
            if (e.hasResult && showScore) ...[
              const SizedBox(height: 12),
              _Score(
                us: e.scoreUs!,
                them: e.scoreThem!,
                teamName: teamName,
                opponent: e.opponentName,
              ),
              if (e.forfeitLabel != null) ...[
                const SizedBox(height: 6),
                Text(
                  e.forfeitLabel!,
                  style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                ),
              ],
            ] else if (!e.hasResult && e.forfeitLabel != null) ...[
              const SizedBox(height: 12),
              Text(
                e.forfeitLabel!,
                style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
            ] else if (e.isLive && !e.isCancelled) ...[
              const SizedBox(height: 12),
              const LivePill(dark: true),
              const SizedBox(height: 8),
              _Score(
                us: e.live!.scoreUs,
                them: e.live!.scoreThem,
                teamName: teamName,
                opponent: e.opponentName,
              ),
              if (e.live!.updatedAt != null) ...[
                const SizedBox(height: 6),
                Text(
                  'Actualizado ${relativeTime(e.live!.updatedAt)}. '
                  'El resultado final lo publica el coach.',
                  style: text.bodySmall?.copyWith(color: PpdColors.muted),
                ),
              ],
            ] else if (e.isMatch && !e.isCancelled && !e.hasResult) ...[
              const SizedBox(height: 8),
              Text(
                'El resultado aparece cuando el coach publica la ficha.',
                style: text.bodySmall?.copyWith(color: PpdColors.muted),
              ),
            ],
            const SizedBox(height: 12),
            if (day != null)
              _InfoRow(
                icon: Icons.event,
                text:
                    '${day[0].toUpperCase()}${day.substring(1)}, '
                    '${GuatemalaTime.time(start!)}',
              ),
            if (e.location != null && e.location!.isNotEmpty)
              _InfoRow(icon: Icons.place_outlined, text: e.location!),
            if (e.homeAwayLabel != null)
              _InfoRow(icon: Icons.stadium_outlined, text: e.homeAwayLabel!),
          ],
        ),
      ),
    );
  }
}

/// «DESCARGAR INFORME DEL PARTIDO»: tarjeta de tinta con el ícono en oro.
/// Solo si el partido terminó y el coach llenó la ficha de ese hijo.
class _ReportButton extends ConsumerWidget {
  const _ReportButton({
    required this.eventId,
    required this.childId,
    required this.child,
    required this.showName,
    this.event,
  });

  final int eventId;
  final int childId;
  final Child? child;
  final bool showName;
  final CalendarEvent? event;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Con error (p. ej. fuera del plan) no hay botón: lo explica la ficha.
    final d = switch (ref.watch(
      childEventProvider((childId: childId, eventId: eventId)),
    )) {
      AsyncData(:final value) => value,
      _ => null,
    };
    if (d == null || !canDownloadMatchReport(d)) return const SizedBox.shrink();
    final name = child?.firstName;
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Semantics(
        button: true,
        label: showName && name != null
            ? 'Descargar informe del partido de $name en PDF'
            : 'Descargar informe del partido en PDF',
        excludeSemantics: true,
        child: Material(
          color: PpdColors.ink,
          borderRadius: BorderRadius.circular(16),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => MatchReportScreen(
                  childId: childId,
                  eventId: eventId,
                  preview: event,
                ),
              ),
            ),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 14, 16, 14),
              child: Row(
                children: [
                  Container(
                    width: 48,
                    height: 48,
                    decoration: const BoxDecoration(
                      color: PpdColors.gold,
                      shape: BoxShape.circle,
                    ),
                    alignment: Alignment.center,
                    child: const Icon(
                      Icons.picture_as_pdf,
                      color: PpdColors.ink,
                      size: 26,
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'DESCARGAR INFORME',
                          style: PpdType.headline(24, color: Colors.white),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          [
                            'Todo el partido en PDF',
                            if (showName && name != null) name,
                          ].join(' · '),
                          style: TextStyle(
                            color: Colors.white.withValues(alpha: .7),
                            fontSize: 13,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const Icon(Icons.download_rounded, color: PpdColors.gold),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Score extends StatelessWidget {
  const _Score({
    required this.us,
    required this.them,
    required this.teamName,
    required this.opponent,
  });

  final int us;
  final int them;
  final String? teamName;
  final String? opponent;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.headlineMedium
        ?.copyWith(fontWeight: FontWeight.w800);
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
      decoration: BoxDecoration(
        color: PpdColors.paper,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              teamName ?? 'Nosotros',
              textAlign: TextAlign.right,
              maxLines: 2,
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text('$us – $them', style: style),
          ),
          Expanded(child: Text(opponent ?? 'Rival', maxLines: 2)),
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: PpdColors.muted),
          const SizedBox(width: 8),
          Expanded(child: Text(text)),
        ],
      ),
    );
  }
}

class _ChildSection extends ConsumerWidget {
  const _ChildSection({
    required this.eventId,
    required this.childId,
    required this.child,
    this.sportCode,
    this.event,
  });

  final int eventId;
  final int childId;
  final Child? child;
  final String? sportCode;
  final CalendarEvent? event;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(
      childEventProvider((childId: childId, eventId: eventId)),
    );
    final text = Theme.of(context).textTheme;
    final c = child;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (c != null) ChildAvatar(child: c, radius: 20),
                const SizedBox(width: 12),
                Text(
                  c?.firstName ?? 'Su hijo',
                  style: text.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            switch (detail) {
              AsyncData(:final value) => _ChildData(
                detail: value,
                childId: childId,
                childName: c?.firstName ?? 'Su hijo',
                sportCode: sportCode ?? value.event.sport?.code,
                event: event,
              ),
              AsyncError(:final error)
                  when error is ApiException && error.code == 'plan_limit' =>
                const MessageBanner(limitText, kind: BannerKind.info),
              AsyncError(:final error) => ErrorView(
                error: error,
                onRetry: () => ref.invalidate(
                  childEventProvider((childId: childId, eventId: eventId)),
                ),
              ),
              _ => const Center(child: CircularProgressIndicator()),
            },
          ],
        ),
      ),
    );
  }
}

class _ChildData extends StatelessWidget {
  const _ChildData({
    required this.detail,
    required this.childId,
    required this.childName,
    this.sportCode,
    this.event,
  });

  final ChildEventDetail detail;
  final int childId;
  final String childName;
  final String? sportCode;

  /// El partido del calendario (deporte, equipo, colegio) para el informe.
  final CalendarEvent? event;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final d = detail;
    final rows = <Widget>[
      _Field(
        label: 'Convocatoria',
        value: d.callup == null
            ? 'No convocado'
            : !d.callup!.isCalled
            ? d.callup!.statusLabel
            : [
                d.callup!.statusLabel,
                d.callup!.responseLabel,
                if (d.callup!.response == 'confirmed' &&
                    (d.callup!.transportTo != null ||
                        d.callup!.transportFrom != null))
                  'Va: ${transportLabel(d.callup!.transportTo, d.callup!.transportToOther)}'
                      ' · Regresa: '
                      '${transportLabel(d.callup!.transportFrom, d.callup!.transportFromOther)}',
              ].join(' · '),
      ),
      if (d.attendance != null)
        _Field(
          label: 'Asistencia',
          value: d.attendance!.label,
          alert: d.attendance!.isInjury,
          note: d.attendance!.note,
        ),
      // Alineación que el coach ya avisó (antes del partido). Después del
      // partido lo dice «Participación».
      if (d.played == null && d.attendance?.isStarter != null)
        _Field(
          label: 'Alineación',
          value: d.attendance!.isStarter! ? 'Titular' : 'Suplente',
        ),
      if (d.hasShootout)
        _Field(
          label: 'Penales',
          value: [
            'Tanda ${d.shootoutUs} – ${d.shootoutThem}',
            if (d.childShotsTaken != null && d.childShotsTaken! > 0)
              '${d.childShotsTaken == 1 ? 'Cobró 1' : 'Cobró ${d.childShotsTaken}'}, '
                  'anotó ${d.childShotsScored ?? 0}',
          ].join(' · '),
        ),
      if (d.played != null)
        _Field(
          label: 'Participación',
          value: [
            d.played!.isStarter ? 'Titular' : 'Suplente',
            if (d.played!.minutesPlayed != null)
              '${d.played!.minutesPlayed} minutos',
          ].join(' · '),
        ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (CallupAnswer.canAnswer(d))
          CallupAnswer(
            key: ValueKey('respuesta-$childId-${d.event.id}'),
            childId: childId,
            eventId: d.event.id,
            childName: childName,
            callup: d.callup!,
          ),
        ...rows,
        if (d.stats != null && d.stats!.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            'Estadísticas',
            style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final s in d.stats!)
                StatPill(
                  code: s.code,
                  name: s.name,
                  value: s.value,
                  sportCode: sportCode,
                ),
            ],
          ),
        ],
        if (d.timeline.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(
            'Minuto a minuto',
            style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 4),
          for (final t in d.timeline)
            _TimelineRow(entry: t, sportCode: sportCode),
        ],
        if (d.rating != null) _MatchRating(rating: d.rating!),
        // Al final de todo: compartir el resultado en redes.
        if (canShareMatch(d))
          Padding(
            padding: const EdgeInsets.only(top: 20),
            child: Semantics(
              button: true,
              label: 'Compartir el resultado en redes sociales',
              excludeSemantics: true,
              child: Material(
                color: PpdColors.gold,
                borderRadius: BorderRadius.circular(16),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => ShareMatchScreen(
                        detail: d,
                        childId: childId,
                        preview: event,
                      ),
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 14, 16, 14),
                    child: Row(
                      children: [
                        Container(
                          width: 48,
                          height: 48,
                          decoration: const BoxDecoration(
                            color: PpdColors.ink,
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(Icons.share, color: PpdColors.gold),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'COMPARTIR',
                                style: PpdType.headline(
                                  24,
                                  color: PpdColors.ink,
                                ),
                              ),
                              const SizedBox(height: 4),
                              const Text(
                                'Resultado y asistencia para redes',
                                style: TextStyle(
                                  color: PpdColors.ink,
                                  fontSize: 13,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const Icon(Icons.chevron_right, color: PpdColors.ink),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        if (d.event.isMatch && d.stats == null && !d.event.isCancelled)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'Las estadísticas aparecen cuando el coach publica la ficha.',
              style: text.bodySmall?.copyWith(color: PpdColors.muted),
            ),
          ),
      ],
    );
  }
}

/// «23'  Gol» con el color del tipo de jugada.
class _TimelineRow extends StatelessWidget {
  const _TimelineRow({required this.entry, this.sportCode});

  final TimelineEntry entry;
  final String? sportCode;

  @override
  Widget build(BuildContext context) {
    final t = entry;
    final color = switch (t.type) {
      'sub_in' => PpdColors.greenText,
      'sub_out' => statRed,
      _ => PpdColors.ink,
    };
    // Sin minuto no se pone raya: el espacio queda vacío.
    final minute = t.minute == null ? '' : "${t.minute}'";
    return Semantics(
      label: t.minute == null ? t.label : 'Minuto ${t.minute}: ${t.label}',
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 8),
        decoration: const BoxDecoration(
          border: Border(bottom: BorderSide(color: PpdColors.hairline)),
        ),
        child: Row(
          children: [
            SizedBox(
              width: 52,
              child: Text(minute, style: PpdType.headline(26, color: color)),
            ),
            StatIcon(
              code: t.type == 'stat' ? t.statCode : t.type,
              sportCode: sportCode,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                t.label,
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// «Evaluación del partido»: igual que en la maqueta v3 (radar y barras),
/// escala 1 a 10.
class _MatchRating extends StatelessWidget {
  const _MatchRating({required this.rating});

  final MatchRating rating;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 16),
    child: EvaluationPanel(
      title: 'Evaluación del partido',
      max: 10,
      values: rating.axes,
    ),
  );
}

class _Field extends StatelessWidget {
  const _Field({
    required this.label,
    required this.value,
    this.alert = false,
    this.note,
  });

  final String label;
  final String value;
  final bool alert;
  final String? note;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: text.labelMedium?.copyWith(color: PpdColors.muted),
          ),
          Row(
            children: [
              if (alert) ...[
                const Icon(Icons.healing, size: 18, color: PpdColors.error),
                const SizedBox(width: 4),
              ],
              Expanded(
                child: Text(
                  value,
                  style: text.bodyLarge?.copyWith(
                    fontWeight: FontWeight.w600,
                    color: alert ? PpdColors.error : null,
                  ),
                ),
              ),
            ],
          ),
          if (note != null && note!.isNotEmpty)
            Text(note!, style: text.bodySmall),
        ],
      ),
    );
  }
}
