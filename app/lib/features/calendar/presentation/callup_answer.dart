import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/network/idempotency.dart';
import '../../../core/theme/brand_colors.dart';
import '../application/calendar_providers.dart';
import '../data/calendar_repository.dart';
import '../data/event_models.dart';

/// Respuesta del padre a la convocatoria: ¿asiste? y, si asiste, cómo va y
/// cómo regresa del partido (solo bus o carro). Cada toque se guarda.
class CallupAnswer extends ConsumerStatefulWidget {
  const CallupAnswer({
    super.key,
    required this.childId,
    required this.eventId,
    required this.childName,
    required this.callup,
  });

  final int childId;
  final int eventId;
  final String childName;
  final Callup callup;

  /// Se puede responder si está convocado, el evento no se canceló y todavía
  /// no empezó.
  static bool canAnswer(ChildEventDetail d) {
    final start = d.event.startsAt == null
        ? null
        : DateTime.tryParse(d.event.startsAt!);
    return (d.callup?.isCalled ?? false) &&
        !d.event.isCancelled &&
        start != null &&
        start.isAfter(DateTime.now());
  }

  @override
  ConsumerState<CallupAnswer> createState() => _CallupAnswerState();
}

class _CallupAnswerState extends ConsumerState<CallupAnswer> {
  late String? _response = widget.callup.response;
  late String? _to = widget.callup.transportTo;
  late String? _from = widget.callup.transportFrom;
  bool _saving = false;

  Future<void> _save({String? response, String? to, String? from}) async {
    final before = (_response, _to, _from);
    setState(() {
      _response = response ?? _response;
      if (_response == 'declined') {
        _to = null;
        _from = null;
      } else {
        _to = to ?? _to;
        _from = from ?? _from;
      }
      _saving = true;
    });
    try {
      await ref
          .read(calendarRepositoryProvider)
          .respondCallup(
            widget.childId,
            widget.eventId,
            response: _response!,
            transportTo: _to,
            transportFrom: _from,
            key: IdempotencyKey(),
          );
      ref
        ..invalidate(
          childEventProvider((
            childId: widget.childId,
            eventId: widget.eventId,
          )),
        )
        ..invalidate(upcomingEventsProvider)
        ..invalidate(calendarMonthProvider);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _response = before.$1;
        _to = before.$2;
        _from = before.$3;
      });
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final going = _response == 'confirmed';
    final missing = going && (_to == null || _from == null);
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: PpdColors.paper,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Question('¿${widget.childName} asiste al partido?'),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: _Choice(
                  icon: Icons.check_circle_outline,
                  label: 'Asiste',
                  selected: going,
                  color: PpdColors.greenText,
                  onTap: _saving || going
                      ? null
                      : () => _save(response: 'confirmed'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _Choice(
                  icon: Icons.cancel_outlined,
                  label: 'No asiste',
                  selected: _response == 'declined',
                  color: PpdColors.error,
                  onTap: _saving || _response == 'declined'
                      ? null
                      : () => _save(response: 'declined'),
                ),
              ),
            ],
          ),
          if (going) ...[
            const SizedBox(height: 16),
            const _Question('¿Cómo va al partido?'),
            const SizedBox(height: 8),
            _TransportRow(
              value: _to,
              enabled: !_saving,
              onPick: (m) => _save(to: m),
            ),
            const SizedBox(height: 14),
            const _Question('¿Cómo regresa?'),
            const SizedBox(height: 8),
            _TransportRow(
              value: _from,
              enabled: !_saving,
              onPick: (m) => _save(from: m),
            ),
            if (missing) ...[
              const SizedBox(height: 10),
              const Text(
                'Elija cómo va y cómo regresa para avisarle al coach.',
                style: TextStyle(color: PpdColors.muted, fontSize: 13),
              ),
            ],
          ],
          if (_saving) ...[
            const SizedBox(height: 10),
            const LinearProgressIndicator(),
          ],
        ],
      ),
    );
  }
}

class _Question extends StatelessWidget {
  const _Question(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Semantics(
    header: true,
    child: Text(
      text,
      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
    ),
  );
}

class _TransportRow extends StatelessWidget {
  const _TransportRow({
    required this.value,
    required this.enabled,
    required this.onPick,
  });

  final String? value;
  final bool enabled;
  final ValueChanged<String> onPick;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      for (final (mode, icon) in const [
        ('bus', Icons.directions_bus_filled),
        ('car', Icons.directions_car_filled),
      ]) ...[
        if (mode == 'car') const SizedBox(width: 10),
        Expanded(
          child: _Choice(
            icon: icon,
            label: transportLabel(mode),
            selected: value == mode,
            color: PpdColors.cyanText,
            big: true,
            onTap: enabled && value != mode ? () => onPick(mode) : null,
          ),
        ),
      ],
    ],
  );
}

/// Botón de opción: borde y fondo suave cuando está elegido.
class _Choice extends StatelessWidget {
  const _Choice({
    required this.icon,
    required this.label,
    required this.selected,
    required this.color,
    required this.onTap,
    this.big = false,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final Color color;
  final VoidCallback? onTap;
  final bool big;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: selected,
    label: label,
    excludeSemantics: true,
    child: Material(
      color: selected ? color.withValues(alpha: .12) : PpdColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: selected ? color : PpdColors.line,
          width: selected ? 2 : 1,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.symmetric(vertical: big ? 14 : 12),
          child: big
              ? Column(
                  children: [
                    Icon(
                      icon,
                      size: 34,
                      color: selected ? color : PpdColors.ink,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      label,
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: selected ? color : PpdColors.ink,
                      ),
                    ),
                  ],
                )
              : Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(
                      icon,
                      size: 20,
                      color: selected ? color : PpdColors.ink,
                    ),
                    const SizedBox(width: 6),
                    Text(
                      label,
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: selected ? color : PpdColors.ink,
                      ),
                    ),
                  ],
                ),
        ),
      ),
    ),
  );
}
