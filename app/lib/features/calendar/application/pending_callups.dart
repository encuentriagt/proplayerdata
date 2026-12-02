import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/event_models.dart';
import '../presentation/callup_answer.dart';
import 'calendar_providers.dart';

/// Convocatorias respondidas en esta sesión (se ocultan de Inicio de
/// inmediato, aunque la lista se esté actualizando).
class AnsweredCallups extends Notifier<Set<String>> {
  @override
  Set<String> build() => const {};

  void add(int eventId, int childId) => state = {...state, '$eventId:$childId'};
}

final answeredCallupsProvider = NotifierProvider<AnsweredCallups, Set<String>>(
  AnsweredCallups.new,
);

/// Convocatoria que falta responder: un evento y un hijo convocado.
typedef PendingCallup = ({CalendarEvent event, EventChild child});

/// Convocatorias por responder de los próximos 30 días, de todos los hijos.
final pendingCallupsProvider = Provider<List<PendingCallup>>((ref) {
  final events = ref.watch(upcomingEventsProvider).value ?? const [];
  final answered = ref.watch(answeredCallupsProvider);
  return [
    for (final e in events)
      for (final c in e.calledChildren)
        if (CallupAnswer.isPending(e, c.callup) &&
            !answered.contains('${e.id}:${c.childId}'))
          (event: e, child: c),
  ];
});
