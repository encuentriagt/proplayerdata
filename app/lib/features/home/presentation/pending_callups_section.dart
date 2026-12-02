import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../../core/time/guatemala_time.dart';
import '../../../core/widgets/sport_icon.dart';
import '../../calendar/application/pending_callups.dart';
import '../../calendar/presentation/callup_answer.dart';
import '../../calendar/presentation/event_tile.dart';

/// Inicio: convocatorias que falta responder. Cada una trae el mismo panel
/// que el detalle del partido y desaparece al enviar la respuesta.
class PendingCallupsSection extends ConsumerWidget {
  const PendingCallupsSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final pending = ref.watch(pendingCallupsProvider);
    if (pending.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
          child: Wrap(
            spacing: 10,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text('CONVOCATORIAS', style: PpdType.headline(26, italic: false)),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
                decoration: BoxDecoration(
                  color: PpdColors.gold,
                  borderRadius: BorderRadius.circular(99),
                ),
                child: Text(
                  '${pending.length} por responder',
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 12,
                    color: PpdColors.ink,
                  ),
                ),
              ),
            ],
          ),
        ),
        for (final p in pending)
          _PendingCard(
            key: ValueKey('convocatoria-${p.event.id}-${p.child.childId}'),
            pending: p,
          ),
      ],
    );
  }
}

class _PendingCard extends ConsumerWidget {
  const _PendingCard({super.key, required this.pending});

  final PendingCallup pending;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final e = pending.event;
    final c = pending.child;
    final start = e.start;
    final when = start == null
        ? ''
        : '${GuatemalaTime.shortDate(start)} · ${GuatemalaTime.time(start)}';
    final where = [
      e.organization?.name,
      e.sport?.name,
      e.team?.name ?? e.teamName,
    ].whereType<String>().join(' · ');

    return Card(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            onTap: () => openEvent(context, e),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 14, 8, 10),
              child: Row(
                children: [
                  SportBadge(code: e.sport?.code ?? 'soccer', size: 40),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (where.isNotEmpty)
                          Text(
                            where,
                            style: const TextStyle(
                              color: PpdColors.muted,
                              fontSize: 12,
                            ),
                          ),
                        Text(
                          e.heading,
                          style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          [
                            when,
                            ?e.location,
                          ].where((s) => s.isNotEmpty).join(' · '),
                          style: const TextStyle(fontSize: 13),
                        ),
                      ],
                    ),
                  ),
                  const Icon(Icons.chevron_right, color: PpdColors.muted),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 0, 10, 0),
            child: CallupAnswer(
              childId: c.childId,
              eventId: e.id,
              childName: c.firstName,
              callup: c.callup!,
              onSent: () => ref
                  .read(answeredCallupsProvider.notifier)
                  .add(e.id, c.childId),
            ),
          ),
        ],
      ),
    );
  }
}
