import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/network/idempotency.dart';
import '../../../core/theme/brand_colors.dart';
import '../application/calendar_providers.dart';
import '../data/calendar_repository.dart';
import '../data/event_models.dart';

/// Respuesta del padre a la convocatoria: ¿asiste? y, si asiste, cómo va y
/// cómo regresa del partido (bus, carro u otro medio escrito). Cada elección
/// se guarda al tocarla; «Otro» se guarda con el botón Guardar.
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

/// Lo que el padre respondió (para volver atrás si falla).
typedef _Answer = ({
  String? response,
  String? to,
  String? from,
  String? toOther,
  String? fromOther,
});

class _CallupAnswerState extends ConsumerState<CallupAnswer> {
  late _Answer _a = (
    response: widget.callup.response,
    to: widget.callup.transportTo,
    from: widget.callup.transportFrom,
    toOther: widget.callup.transportToOther,
    fromOther: widget.callup.transportFromOther,
  );
  bool _saving = false;

  Future<void> _save(_Answer next) async {
    final before = _a;
    // «No asiste» borra el transporte; un medio que no es «otro» no lleva texto.
    final declined = next.response == 'declined';
    next = (
      response: next.response,
      to: declined ? null : next.to,
      from: declined ? null : next.from,
      toOther: declined || next.to != 'other' ? null : next.toOther,
      fromOther: declined || next.from != 'other' ? null : next.fromOther,
    );
    setState(() {
      _a = next;
      _saving = true;
    });
    try {
      await ref
          .read(calendarRepositoryProvider)
          .respondCallup(
            widget.childId,
            widget.eventId,
            response: next.response!,
            transportTo: next.to,
            transportFrom: next.from,
            transportToOther: next.toOther,
            transportFromOther: next.fromOther,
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
      setState(() => _a = before);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  _Answer _with({
    String? response,
    String? to,
    String? from,
    String? toOther,
    String? fromOther,
  }) => (
    response: response ?? _a.response,
    to: to ?? _a.to,
    from: from ?? _a.from,
    toOther: toOther ?? _a.toOther,
    fromOther: fromOther ?? _a.fromOther,
  );

  @override
  Widget build(BuildContext context) {
    final going = _a.response == 'confirmed';
    final missing = going && (_a.to == null || _a.from == null);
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
                  icon: Icons.check_circle,
                  label: 'Asiste',
                  selected: going,
                  color: PpdColors.green,
                  onTap: _saving || going
                      ? null
                      : () => _save(_with(response: 'confirmed')),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _Choice(
                  icon: Icons.cancel,
                  label: 'No asiste',
                  selected: _a.response == 'declined',
                  color: PpdColors.error,
                  onTap: _saving || _a.response == 'declined'
                      ? null
                      : () => _save(_with(response: 'declined')),
                ),
              ),
            ],
          ),
          if (going) ...[
            const SizedBox(height: 16),
            const _Question('¿Cómo va al partido?'),
            const SizedBox(height: 8),
            _TransportPicker(
              key: const ValueKey('ida'),
              value: _a.to,
              other: _a.toOther,
              enabled: !_saving,
              onPick: (m) => _save(_with(to: m)),
              onOther: (text) => _save(_with(to: 'other', toOther: text)),
            ),
            const SizedBox(height: 14),
            const _Question('¿Cómo regresa?'),
            const SizedBox(height: 8),
            _TransportPicker(
              key: const ValueKey('regreso'),
              value: _a.from,
              other: _a.fromOther,
              enabled: !_saving,
              onPick: (m) => _save(_with(from: m)),
              onOther: (text) => _save(_with(from: 'other', fromOther: text)),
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

/// Bus, Carro u Otro. «Otro» abre un campo para escribir el medio.
class _TransportPicker extends StatefulWidget {
  const _TransportPicker({
    super.key,
    required this.value,
    required this.other,
    required this.enabled,
    required this.onPick,
    required this.onOther,
  });

  final String? value;
  final String? other;
  final bool enabled;
  final ValueChanged<String> onPick;
  final ValueChanged<String> onOther;

  @override
  State<_TransportPicker> createState() => _TransportPickerState();
}

class _TransportPickerState extends State<_TransportPicker> {
  /// El padre tocó «Otro» y está escribiendo (aún no se guarda).
  bool _writing = false;
  late final _text = TextEditingController(text: widget.other ?? '');

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _saveOther() {
    final t = _text.text.trim();
    if (t.isEmpty) return;
    FocusScope.of(context).unfocus();
    setState(() => _writing = false);
    widget.onOther(t);
  }

  @override
  Widget build(BuildContext context) {
    final showOther = _writing || widget.value == 'other';
    const options = [
      ('bus', 'Bus', Icons.directions_bus_filled, PpdColors.gold),
      ('car', 'Carro', Icons.directions_car_filled, PpdColors.cyan),
      ('other', 'Otro', Icons.edit_road, PpdColors.green),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            for (final (i, (mode, label, icon, color)) in options.indexed) ...[
              if (i > 0) const SizedBox(width: 10),
              Expanded(
                child: _Choice(
                  icon: icon,
                  label: label,
                  color: color,
                  big: true,
                  selected: mode == 'other'
                      ? showOther
                      : !_writing && widget.value == mode,
                  onTap: !widget.enabled
                      ? null
                      : mode == 'other'
                      ? () => setState(() => _writing = true)
                      : () {
                          setState(() => _writing = false);
                          if (widget.value != mode) widget.onPick(mode);
                        },
                ),
              ),
            ],
          ],
        ),
        if (showOther) ...[
          const SizedBox(height: 10),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: TextField(
                  controller: _text,
                  enabled: widget.enabled,
                  maxLength: 60,
                  textCapitalization: TextCapitalization.sentences,
                  textInputAction: TextInputAction.done,
                  onChanged: (_) => setState(() => _writing = true),
                  onSubmitted: (_) => _saveOther(),
                  decoration: const InputDecoration(
                    labelText: '¿Cuál?',
                    hintText: 'Ej.: moto, a pie, lo lleva un familiar',
                    counterText: '',
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: FilledButton(
                  onPressed:
                      widget.enabled && _writing && _text.text.trim().isNotEmpty
                      ? _saveOther
                      : null,
                  // El tema da ancho completo a los botones; aquí va en fila.
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(96, 52),
                  ),
                  child: const Text('Guardar'),
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }
}

/// Botón de opción con ícono a color; elegido: borde y fondo de su color.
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
  Widget build(BuildContext context) {
    final text = Text(
      label,
      style: TextStyle(
        fontWeight: FontWeight.w700,
        color: selected ? PpdColors.ink : PpdColors.muted,
      ),
    );
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      excludeSemantics: true,
      child: Material(
        color: selected ? color.withValues(alpha: .14) : PpdColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(
            color: selected ? color : PpdColors.line,
            width: selected ? 2.5 : 1,
          ),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: big
                ? Column(
                    children: [
                      Icon(icon, size: 36, color: color),
                      const SizedBox(height: 4),
                      text,
                    ],
                  )
                : Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(icon, size: 22, color: color),
                      const SizedBox(width: 6),
                      text,
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}
