import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/network/idempotency.dart';
import '../../../core/theme/brand_colors.dart';
import '../application/calendar_providers.dart';
import '../data/calendar_repository.dart';
import '../data/event_models.dart';

/// Respuesta del padre a la convocatoria: ¿asiste? y, si asiste, cómo va y
/// cómo regresa del partido (bus, carro u otro medio escrito). Se arma la
/// respuesta y se manda con «Enviar respuesta» (o «Enviar rectificación» si
/// cambia una respuesta ya enviada).
class CallupAnswer extends ConsumerStatefulWidget {
  const CallupAnswer({
    super.key,
    required this.childId,
    required this.eventId,
    required this.childName,
    required this.callup,
    this.onSent,
  });

  final int childId;
  final int eventId;
  final String childName;
  final Callup callup;

  /// Se llamó cuando la respuesta llegó al coach y al colegio.
  final VoidCallback? onSent;

  /// El padre ya respondió completo (no asiste, o asiste con ida y regreso).
  static bool isAnswered(Callup c) => _complete(
    _clean((
      response: c.response,
      to: c.transportTo,
      from: c.transportFrom,
      toOther: c.transportToOther,
      fromOther: c.transportFromOther,
    )),
  );

  /// Falta responder: convocado, sin respuesta completa, evento a futuro.
  static bool isPending(CalendarEvent e, Callup? c) {
    final start = e.startsAt == null ? null : DateTime.tryParse(e.startsAt!);
    // Los entrenos son solo informativos: no se responde asistencia ni
    // transporte (decisión del dueño).
    return e.isMatch &&
        c != null &&
        c.isCalled &&
        !isAnswered(c) &&
        !e.isCancelled &&
        !_isOver(e) &&
        start != null &&
        start.isAfter(DateTime.now());
  }

  /// Ya se jugó: tiene resultado, se marcó terminado o ganado por default.
  static bool _isOver(CalendarEvent e) =>
      e.hasResult || e.status == 'finished' || e.forfeit != null;

  /// Se puede responder si está convocado, el evento no se canceló y todavía
  /// no empezó.
  static bool canAnswer(ChildEventDetail d) {
    final start = d.event.startsAt == null
        ? null
        : DateTime.tryParse(d.event.startsAt!);
    return d.event.isMatch &&
        (d.callup?.isCalled ?? false) &&
        !d.event.isCancelled &&
        !_isOver(d.event) &&
        d.attendance == null &&
        d.played == null &&
        start != null &&
        start.isAfter(DateTime.now());
  }

  @override
  ConsumerState<CallupAnswer> createState() => _CallupAnswerState();
}

/// Respuesta del padre: asiste o no y, si asiste, el transporte.
typedef _Answer = ({
  String? response,
  String? to,
  String? from,
  String? toOther,
  String? fromOther,
});

/// «No asiste» no lleva transporte; un medio que no es «otro» no lleva texto.
_Answer _clean(_Answer a) {
  final declined = a.response == 'declined';
  String? text(String? mode, String? t) =>
      declined || mode != 'other' || (t?.trim().isEmpty ?? true)
      ? null
      : t!.trim();
  return (
    response: a.response,
    to: declined ? null : a.to,
    from: declined ? null : a.from,
    toOther: text(a.to, a.toOther),
    fromOther: text(a.from, a.fromOther),
  );
}

/// Lista para enviar: si asiste, los dos medios (y el texto si es «Otro»).
bool _complete(_Answer a) {
  if (a.response == 'declined') return true;
  if (a.response != 'confirmed') return false;
  bool ok(String? mode, String? text) =>
      mode != null && (mode != 'other' || text != null);
  return ok(a.to, a.toOther) && ok(a.from, a.fromOther);
}

class _CallupAnswerState extends ConsumerState<CallupAnswer> {
  /// Lo último que recibieron el coach y el colegio.
  late _Answer _sent = _clean((
    response: widget.callup.response,
    to: widget.callup.transportTo,
    from: widget.callup.transportFrom,
    toOther: widget.callup.transportToOther,
    fromOther: widget.callup.transportFromOther,
  ));

  /// Ya envió una respuesta completa (no asiste, o asiste con ida y
  /// regreso). Un «Asiste» suelto, sin transporte, todavía no cuenta.
  bool get _sentComplete => _complete(_sent);

  /// Lo que el padre está eligiendo (todavía sin enviar).
  late _Answer _draft = _sent;
  bool _sending = false;

  void _set({
    String? response,
    String? to,
    String? from,
    String? toOther,
    String? fromOther,
  }) => setState(
    () => _draft = (
      response: response ?? _draft.response,
      to: to ?? _draft.to,
      from: from ?? _draft.from,
      toOther: toOther ?? _draft.toOther,
      fromOther: fromOther ?? _draft.fromOther,
    ),
  );

  Future<void> _send() async {
    final answer = _clean(_draft);
    final correction = _sentComplete;
    setState(() => _sending = true);
    try {
      await ref
          .read(calendarRepositoryProvider)
          .respondCallup(
            widget.childId,
            widget.eventId,
            response: answer.response!,
            transportTo: answer.to,
            transportFrom: answer.from,
            transportToOther: answer.toOther,
            transportFromOther: answer.fromOther,
            key: IdempotencyKey(),
          );
      if (!mounted) return;
      setState(() => _sent = answer);
      widget.onSent?.call();
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              correction
                  ? 'Rectificación enviada al coach y al colegio'
                  : 'Respuesta enviada al coach y al colegio',
            ),
          ),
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
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final draft = _clean(_draft);
    final going = draft.response == 'confirmed';
    final complete = _complete(draft);
    final changed = draft != _sent;
    final alreadySent = _sentComplete && !changed;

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
                  onTap: _sending ? null : () => _set(response: 'confirmed'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _Choice(
                  icon: Icons.cancel,
                  label: 'No asiste',
                  selected: draft.response == 'declined',
                  color: PpdColors.error,
                  onTap: _sending ? null : () => _set(response: 'declined'),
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
              value: _draft.to,
              other: _draft.toOther,
              enabled: !_sending,
              onPick: (m) => _set(to: m),
              onOther: (t) => _set(toOther: t),
            ),
            const SizedBox(height: 14),
            const _Question('¿Cómo regresa?'),
            const SizedBox(height: 8),
            _TransportPicker(
              key: const ValueKey('regreso'),
              value: _draft.from,
              other: _draft.fromOther,
              enabled: !_sending,
              onPick: (m) => _set(from: m),
              onOther: (t) => _set(fromOther: t),
            ),
          ],
          const SizedBox(height: 16),
          if (alreadySent)
            const Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.check_circle, color: PpdColors.greenText, size: 20),
                SizedBox(width: 6),
                Text(
                  'Respuesta enviada al coach y al colegio',
                  style: TextStyle(
                    color: PpdColors.greenText,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            )
          else ...[
            FilledButton.icon(
              onPressed: complete && !_sending ? _send : null,
              icon: _sending
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.send),
              // Ya había respondido: el cambio se informa como rectificación.
              label: Text(
                _sentComplete ? 'Enviar rectificación' : 'Enviar respuesta',
              ),
            ),
            const SizedBox(height: 6),
            Text(
              !complete
                  ? going
                        ? 'Elija cómo va y cómo regresa para poder enviar.'
                        : 'Elija si asiste o no para poder enviar.'
                  : _sentComplete
                  ? 'Cambió su respuesta: envíe la rectificación.'
                  : 'Su respuesta todavía no se ha enviado.',
              textAlign: TextAlign.center,
              style: const TextStyle(color: PpdColors.muted, fontSize: 13),
            ),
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
  late final _text = TextEditingController(text: widget.other ?? '');

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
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
                  selected: widget.value == mode,
                  onTap: widget.enabled ? () => widget.onPick(mode) : null,
                ),
              ),
            ],
          ],
        ),
        if (widget.value == 'other') ...[
          const SizedBox(height: 10),
          TextField(
            controller: _text,
            enabled: widget.enabled,
            maxLength: 60,
            textCapitalization: TextCapitalization.sentences,
            textInputAction: TextInputAction.done,
            onChanged: widget.onOther,
            decoration: const InputDecoration(
              labelText: '¿Cuál?',
              hintText: 'Ej.: moto, a pie, lo lleva un familiar',
              counterText: '',
            ),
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
