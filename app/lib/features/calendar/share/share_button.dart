import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/typography.dart';
import '../../../core/widgets/motion.dart';
import '../../children/application/children_providers.dart';
import '../data/event_models.dart';
import 'share_card.dart';
import 'share_sheet.dart';

/// Se puede compartir: partido terminado con resultado publicado (o por
/// default).
bool canShareMatch(ChildEventDetail d) =>
    d.event.isMatch &&
    !d.event.isCancelled &&
    (d.event.hasResult || d.event.forfeit != null);

/// Línea bajo «COMPARTIR RESULTADO», según lo que hizo el niño en ese
/// partido (nota de la maqueta v3 · 11).
String shareSubtitle(ChildEventDetail d, String name) {
  int stat(String code) =>
      d.stats
          ?.where((s) => s.code == code)
          .fold<int>(0, (a, s) => a + s.value) ??
      0;
  final basket = d.event.sport?.code == 'basketball';
  final points = stat('point_1') + 2 * stat('point_2') + 3 * stat('point_3');
  final goals = basket ? points : stat('goal');
  final assists = stat('assist');
  if (goals > 0) {
    final what = basket ? 'punto' : 'gol';
    return goals == 1
        ? 'Que todos vean el $what de $name'
        : 'Que todos vean los $goals ${what}s de $name'.replaceAll(
            'gols',
            'goles',
          );
  }
  if (assists > 0) {
    return assists == 1
        ? 'Que todos vean la asistencia de $name'
        : 'Que todos vean las $assists asistencias de $name';
  }
  if (d.played != null) return 'Que todos vean el partido de $name';
  return 'Comparta el partido del equipo de $name';
}

/// Reloj continuo (segundos) para las animaciones del botón; quieto si el
/// teléfono pide reducir movimiento o en las pruebas.
mixin _Clock<T extends StatefulWidget>
    on State<T>, SingleTickerProviderStateMixin<T> {
  late final AnimationController clock = AnimationController(
    vsync: this,
    duration: const Duration(hours: 1),
  );

  double get seconds => clock.value * 3600;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (continuousMotion(context)) {
      if (!clock.isAnimating) clock.repeat();
    } else {
      clock.stop();
    }
  }

  @override
  void dispose() {
    clock.dispose();
    super.dispose();
  }
}

/// Fase 0–1 de un ciclo de [period] segundos (con [delay]).
double _phase(double s, double period, [double delay = 0]) =>
    ((s - delay) % period) / period;

/// Degradado de 3× el ancho que se desliza (CSS background-size 300 %).
class _Slide extends GradientTransform {
  const _Slide(this.p, this.size);
  final double p, size;

  @override
  Matrix4 transform(Rect bounds, {TextDirection? textDirection}) =>
      Matrix4.translationValues(-(size - 1) * bounds.width * p, 0, 0)
        ..scaleByDouble(size, 1, 1, 1);
}

double _pingPong(double t) => t < .5 ? t * 2 : 2 - t * 2;

/// Botón principal «COMPARTIR RESULTADO» (maqueta v3 · 11): degradado con
/// los colores del logo, brillo, aro oro que late, estrellas y la miniatura
/// de la imagen.
class ShareResultButton extends ConsumerStatefulWidget {
  const ShareResultButton({
    super.key,
    required this.detail,
    required this.childId,
    this.preview,
  });

  final ChildEventDetail detail;
  final int childId;
  final CalendarEvent? preview;

  @override
  ConsumerState<ShareResultButton> createState() => _ShareResultButtonState();
}

class _ShareResultButtonState extends ConsumerState<ShareResultButton>
    with SingleTickerProviderStateMixin, _Clock {
  @override
  Widget build(BuildContext context) {
    final child = ref
        .watch(childrenProvider)
        .value
        ?.where((c) => c.id == widget.childId)
        .firstOrNull;
    final name = child?.firstName ?? 'su atleta';
    final sub = shareSubtitle(widget.detail, name);
    final event = mergeShareEvent(widget.detail.event, widget.preview);

    return Padding(
      padding: const EdgeInsets.only(top: 34, bottom: 8),
      child: Semantics(
        button: true,
        label: 'Compartir el resultado del partido. $sub',
        excludeSemantics: true,
        child: GestureDetector(
          onTap: () => showShareSheet(
            context,
            childId: widget.childId,
            eventId: widget.detail.event.id,
            detail: widget.detail,
            preview: widget.preview,
          ),
          child: AnimatedBuilder(
            animation: clock,
            builder: (context, _) {
              final s = seconds;
              final flow = _pingPong(_phase(s, 14));
              final shineT = _phase(s, 3.2) / .55;
              final ping = (_phase(s, 2.4) / .8).clamp(0.0, 1.0);
              final bob = math.sin(_phase(s, 2.6) * 2 * math.pi);
              final lift = math.sin(_phase(s, 1.6) * 2 * math.pi);
              final moving = clock.isAnimating;
              return Stack(
                clipBehavior: Clip.none,
                children: [
                  // Aro oro que late.
                  if (moving)
                    Positioned.fill(
                      child: Opacity(
                        opacity: .85 * (1 - ping),
                        child: Transform.scale(
                          scaleX: 1 + .08 * ping,
                          scaleY: 1 + .3 * ping,
                          child: Container(
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(43),
                              border: Border.all(
                                color: const Color(0xFFF3B54A),
                                width: 3,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  Container(
                    height: 78,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(39),
                      gradient: LinearGradient(
                        colors: const [
                          Color(0xFF1F7A3E),
                          Color(0xFF25984D),
                          Color(0xFFD28316),
                          Color(0xFF0088B0),
                          Color(0xFF1F7A3E),
                        ],
                        stops: const [0, .25, .55, .85, 1],
                        transform: _Slide(flow, 3),
                      ),
                      boxShadow: const [
                        BoxShadow(
                          color: Color(0x611F7A3E),
                          blurRadius: 30,
                          offset: Offset(0, 14),
                        ),
                      ],
                      border: const Border(
                        bottom: BorderSide(color: Color(0x2E000000), width: 4),
                      ),
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(39),
                      child: Stack(
                        children: [
                          if (moving && shineT <= 1)
                            Positioned.fill(
                              child: FractionalTranslation(
                                translation: Offset(-.4 + 1.7 * shineT, 0),
                                child: FractionallySizedBox(
                                  widthFactor: .28,
                                  alignment: Alignment.centerLeft,
                                  child: Transform(
                                    transform: Matrix4.skewX(-.35),
                                    child: const DecoratedBox(
                                      decoration: BoxDecoration(
                                        gradient: LinearGradient(
                                          colors: [
                                            Color(0x00FFFFFF),
                                            Color(0x8CFFFFFF),
                                            Color(0x00FFFFFF),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(86, 0, 12, 0),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'COMPARTIR RESULTADO',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style:
                                            PpdType.headline(
                                              24,
                                              color: Colors.white,
                                            ).copyWith(
                                              shadows: const [
                                                Shadow(
                                                  color: Color(0x4D000000),
                                                  blurRadius: 6,
                                                  offset: Offset(0, 2),
                                                ),
                                              ],
                                            ),
                                      ),
                                      const SizedBox(height: 5),
                                      Text(
                                        sub,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 13,
                                          fontWeight: FontWeight.w600,
                                          color: Colors.white.withValues(
                                            alpha: .92,
                                          ),
                                          shadows: const [
                                            Shadow(
                                              color: Color(0x4D000000),
                                              blurRadius: 4,
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Container(
                                  width: 54,
                                  height: 54,
                                  decoration: const BoxDecoration(
                                    color: Colors.white,
                                    shape: BoxShape.circle,
                                    boxShadow: [
                                      BoxShadow(
                                        color: Color(0x33000000),
                                        blurRadius: 12,
                                        offset: Offset(0, 4),
                                      ),
                                    ],
                                  ),
                                  child: Transform.translate(
                                    offset: Offset(0, -1 - 2 * lift),
                                    child: const Icon(
                                      Icons.ios_share,
                                      color: Color(0xFF1F7A3E),
                                      size: 26,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  // Miniatura de la imagen que se va a compartir.
                  Positioned(
                    left: 18,
                    bottom: 8,
                    child: Transform.translate(
                      offset: Offset(0, -3 - 3 * bob),
                      child: Transform.rotate(
                        angle: (-7 + 3 * bob) * math.pi / 180,
                        alignment: Alignment.bottomCenter,
                        child: Container(
                          width: 56,
                          height: 100,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: Colors.white, width: 3),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x59000000),
                                blurRadius: 22,
                                offset: Offset(0, 10),
                              ),
                            ],
                          ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(7),
                            child: FittedBox(
                              fit: BoxFit.cover,
                              child: ShareCard(
                                format: ShareFormat.story,
                                data: ShareCardData(
                                  detail: widget.detail,
                                  event: event,
                                  child: child,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  // Estrellas que titilan.
                  for (final (l, t, r, b, size, delay) in const [
                    (84.0, -22.0, null, null, 16.0, 0.0),
                    (null, -14.0, 70.0, null, 12.0, .6),
                    (null, null, 8.0, -18.0, 14.0, 1.1),
                  ])
                    Positioned(
                      left: l,
                      top: t,
                      right: r,
                      bottom: b,
                      child: Builder(
                        builder: (_) {
                          final k = moving
                              ? _pingPong(_phase(s, 1.8, delay))
                              : 1.0;
                          return Opacity(
                            opacity: .2 + .8 * k,
                            child: Transform.scale(
                              scale: .4 + .6 * k,
                              child: Icon(
                                Icons.star,
                                size: size,
                                color: const Color(0xFFF3B54A),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

/// Versión compacta «Compartir» para listas y calendario.
class SharePill extends StatefulWidget {
  const SharePill({super.key, required this.onTap, required this.label});

  final VoidCallback onTap;

  /// Para lectores de pantalla: «Compartir el partido contra …».
  final String label;

  @override
  State<SharePill> createState() => _SharePillState();
}

class _SharePillState extends State<SharePill>
    with SingleTickerProviderStateMixin, _Clock {
  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: widget.label,
      excludeSemantics: true,
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedBuilder(
          animation: clock,
          builder: (context, _) {
            final s = seconds;
            final shineT = _phase(s, 4) / .55;
            return Container(
              height: 40,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(20),
                gradient: LinearGradient(
                  colors: const [
                    Color(0xFF25984D),
                    Color(0xFFD28316),
                    Color(0xFF0088B0),
                  ],
                  stops: const [0, .55, 1],
                  transform: _Slide(_pingPong(_phase(s, 12)), 2.5),
                ),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x4D1F7A3E),
                    blurRadius: 14,
                    offset: Offset(0, 6),
                  ),
                ],
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(20),
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    if (clock.isAnimating && shineT <= 1)
                      Positioned.fill(
                        child: FractionalTranslation(
                          translation: Offset(-.4 + 1.7 * shineT, 0),
                          child: FractionallySizedBox(
                            widthFactor: .4,
                            alignment: Alignment.centerLeft,
                            child: const DecoratedBox(
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  colors: [
                                    Color(0x00FFFFFF),
                                    Color(0x8CFFFFFF),
                                    Color(0x00FFFFFF),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    const Padding(
                      padding: EdgeInsets.fromLTRB(12, 0, 16, 0),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.ios_share, color: Colors.white, size: 18),
                          SizedBox(width: 7),
                          Text(
                            'Compartir',
                            style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
