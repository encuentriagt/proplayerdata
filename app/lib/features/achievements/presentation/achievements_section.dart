import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../../core/time/guatemala_time.dart';
import '../../../core/widgets/sport_icon.dart';
import '../../children/data/children_models.dart';
import '../application/achievements_providers.dart';
import '../data/achievements_repository.dart';

/// Ícono de la medalla según `icon` de la API; si no se conoce, medalla.
IconData achievementIcon(String icon) => switch (icon) {
  'badge' => Icons.verified,
  'star' => Icons.star_rounded,
  'trophy' => Icons.emoji_events,
  _ => Icons.military_tech,
};

/// «LOGROS» en la ficha del hijo: medallas doradas, filtro por equipo si
/// tiene más de uno.
class AchievementsSection extends ConsumerStatefulWidget {
  const AchievementsSection({super.key, required this.child});

  final Child child;

  @override
  ConsumerState<AchievementsSection> createState() =>
      _AchievementsSectionState();
}

class _AchievementsSectionState extends ConsumerState<AchievementsSection> {
  int? _teamId;

  @override
  Widget build(BuildContext context) {
    final child = widget.child;
    final teams = child.teams;
    final list = ref.watch(achievementsProvider((child.id, _teamId)));

    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('LOGROS', style: PpdType.label(color: PpdColors.muted)),
          if (teams.length > 1) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                ChoiceChip(
                  label: const Text('Todos'),
                  selected: _teamId == null,
                  onSelected: (_) => setState(() => _teamId = null),
                ),
                for (final t in teams)
                  ChoiceChip(
                    label: Text(t.name),
                    selected: _teamId == t.id,
                    onSelected: (_) => setState(() => _teamId = t.id),
                  ),
              ],
            ),
          ],
          const SizedBox(height: 8),
          switch (list) {
            AsyncData(:final value) when value.isEmpty => const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text('Aún no tiene logros'),
              ),
            ),
            AsyncData(:final value) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [for (final a in value) AchievementCard(a)],
            ),
            AsyncError() => const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text('No se pudieron cargar los logros.'),
              ),
            ),
            _ => const Padding(
              padding: EdgeInsets.all(16),
              child: Center(child: CircularProgressIndicator()),
            ),
          },
        ],
      ),
    );
  }
}

/// Una medalla dorada con título, descripción, equipo, deporte y fecha.
class AchievementCard extends StatelessWidget {
  const AchievementCard(this.achievement, {super.key});

  final Achievement achievement;

  @override
  Widget build(BuildContext context) {
    final a = achievement;
    final date = a.awardedAt == null ? null : GuatemalaTime.parse(a.awardedAt!);
    final sport = a.team?.sportCode;
    final meta = [
      if (a.team != null && a.team!.name.isNotEmpty) a.team!.name,
      if (date != null) GuatemalaTime.shortDate(date),
    ].join(' · ');

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _Medal(icon: achievementIcon(a.icon)),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        a.title,
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 16,
                        ),
                      ),
                      if (a.isDemo) const _DemoTag(),
                    ],
                  ),
                  if (a.description != null && a.description!.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(a.description!),
                  ],
                  if (meta.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        if (sport != null) ...[
                          SportBadge(code: sport, size: 22),
                          const SizedBox(width: 6),
                        ],
                        Expanded(
                          child: Text(
                            meta,
                            style: const TextStyle(
                              color: PpdColors.muted,
                              fontSize: 13,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Medal extends StatelessWidget {
  const _Medal({required this.icon});

  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 56,
      height: 56,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [PpdColors.gold, PpdColors.star],
        ),
        border: Border.all(color: PpdColors.goldSoft, width: 3),
        boxShadow: const [
          BoxShadow(
            color: Color(0x33A8620A),
            blurRadius: 8,
            offset: Offset(0, 3),
          ),
        ],
      ),
      alignment: Alignment.center,
      child: Icon(icon, color: PpdColors.onInk, size: 30),
    );
  }
}

class _DemoTag extends StatelessWidget {
  const _DemoTag();

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        color: PpdColors.goldSoft,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        'Demo',
        style: PpdType.label(size: 10, color: PpdColors.goldText),
      ),
    );
  }
}
