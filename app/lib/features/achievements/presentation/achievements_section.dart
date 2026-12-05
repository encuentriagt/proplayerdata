import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../../core/time/guatemala_time.dart';
import '../../../core/widgets/motion.dart';
import '../../../core/widgets/sport_icon.dart';
import '../../children/data/children_models.dart';
import '../application/achievements_providers.dart';
import '../data/achievements_repository.dart';

/// Ícono de la insignia según `icon` de la API; si no se conoce, medalla.
IconData achievementIcon(String icon) => switch (icon) {
  'badge' => Icons.verified,
  'star' => Icons.star_rounded,
  'trophy' => Icons.emoji_events,
  _ => Icons.military_tech,
};

/// «LOGROS» en la ficha del hijo, como en la maqueta v3: insignias
/// hexagonales doradas en fila, con nombre y descripción debajo. Al tocar
/// una se ve el equipo, el deporte y la fecha.
class AchievementsSection extends ConsumerWidget {
  const AchievementsSection({super.key, required this.child});

  final Child child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(achievementsProvider((child.id, null)));

    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('LOGROS', style: PpdType.label(color: PpdColors.muted)),
          const SizedBox(height: 10),
          switch (list) {
            AsyncData(:final value) when value.isEmpty => const Text(
              'Aún no tiene logros',
              style: TextStyle(color: PpdColors.muted),
            ),
            AsyncData(:final value) => LayoutBuilder(
              builder: (context, box) {
                // Cuatro por fila, como en la maqueta.
                final w = math.min(84.0, (box.maxWidth - 3 * 8) / 4);
                return Wrap(
                  spacing: 8,
                  runSpacing: 14,
                  alignment: value.length >= 4
                      ? WrapAlignment.spaceBetween
                      : WrapAlignment.start,
                  children: [
                    for (var i = 0; i < value.length; i++)
                      SizedBox(
                        width: w,
                        child: AchievementBadge(value[i], index: i),
                      ),
                  ],
                );
              },
            ),
            AsyncError() => const Text(
              'No se pudieron cargar los logros.',
              style: TextStyle(color: PpdColors.muted),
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

/// Una insignia: hexágono dorado con brillo, nombre y descripción.
class AchievementBadge extends StatelessWidget {
  const AchievementBadge(this.achievement, {super.key, this.index = 0});

  final Achievement achievement;
  final int index;

  @override
  Widget build(BuildContext context) {
    final a = achievement;
    final date = a.awardedAt == null ? null : GuatemalaTime.parse(a.awardedAt!);
    final label = [
      'Logro ${a.title}',
      if (a.description != null) a.description!,
      if (a.team != null) a.team!.name,
      if (date != null) GuatemalaTime.shortDate(date),
    ].join('. ');

    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () => _showDetail(context, a),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              _PopIn(
                delay: Duration(milliseconds: 80 * index),
                child: _Hexagon(icon: achievementIcon(a.icon), demo: a.isDemo),
              ),
              const SizedBox(height: 6),
              Text(
                a.title,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  height: 1.2,
                ),
              ),
              if (a.description != null && a.description!.isNotEmpty)
                Text(
                  a.description!,
                  textAlign: TextAlign.center,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 11,
                    color: PpdColors.muted,
                    height: 1.2,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

void _showDetail(BuildContext context, Achievement a) {
  final date = a.awardedAt == null ? null : GuatemalaTime.parse(a.awardedAt!);
  final sport = a.team?.sportCode;
  showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (context) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            _Hexagon(icon: achievementIcon(a.icon), demo: a.isDemo, size: 1.5),
            const SizedBox(height: 12),
            Text(
              a.title.toUpperCase(),
              textAlign: TextAlign.center,
              style: PpdType.headline(28, italic: false),
            ),
            if (a.description != null && a.description!.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(a.description!, textAlign: TextAlign.center),
            ],
            if (a.team != null || date != null) ...[
              const SizedBox(height: 14),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (sport != null) ...[
                    SportBadge(code: sport, size: 24),
                    const SizedBox(width: 8),
                  ],
                  Flexible(
                    child: Text(
                      [
                        if (a.team != null && a.team!.name.isNotEmpty)
                          a.team!.name,
                        if (date != null) GuatemalaTime.shortDate(date),
                      ].join(' · '),
                      style: const TextStyle(color: PpdColors.muted),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    ),
  );
}

/// Hexágono 64×70 con degradado dorado, borde interior y un brillo que
/// pasa de vez en cuando (solo si el teléfono permite animaciones).
class _Hexagon extends StatefulWidget {
  const _Hexagon({required this.icon, this.demo = false, this.size = 1});

  final IconData icon;
  final bool demo;
  final double size;

  @override
  State<_Hexagon> createState() => _HexagonState();
}

class _HexagonState extends State<_Hexagon>
    with SingleTickerProviderStateMixin {
  late final _shine = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 3200),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (continuousMotion(context)) {
      if (!_shine.isAnimating) _shine.repeat();
    } else {
      _shine.stop();
    }
  }

  @override
  void dispose() {
    _shine.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = 64 * widget.size;
    final h = 70 * widget.size;
    return SizedBox(
      width: w,
      height: h,
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.center,
        children: [
          SizedBox(
            width: w,
            height: h,
            child: ClipPath(
              clipper: const _HexClipper(),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [Color(0xFFF8CB6E), Color(0xFFC77510)],
                      ),
                    ),
                  ),
                  CustomPaint(painter: _InnerHexPainter()),
                  AnimatedBuilder(
                    animation: _shine,
                    builder: (context, _) {
                      // Igual que la maqueta: quieto el 70 % del ciclo.
                      final t = ((_shine.value - .7) / .3).clamp(0.0, 1.0);
                      if (t == 0) return const SizedBox.shrink();
                      return Transform.translate(
                        offset: Offset(-w + 2 * w * t, 0),
                        child: Transform.rotate(
                          angle: 20 * math.pi / 180,
                          child: Center(
                            child: Container(
                              width: 18 * widget.size,
                              height: h * 1.6,
                              color: const Color(0x8CFFFFFF),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                  Center(
                    child: Icon(
                      widget.icon,
                      color: PpdColors.onInk,
                      size: 28 * widget.size,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (widget.demo)
            Positioned(
              top: -6,
              right: -10,
              child: Container(
                height: 18,
                padding: const EdgeInsets.symmetric(horizontal: 6),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: PpdColors.ink,
                  borderRadius: BorderRadius.circular(9),
                ),
                child: const Text(
                  'Demo',
                  style: TextStyle(
                    color: PpdColors.onInk,
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

Path _hexPath(Size s, [double inset = 0]) {
  // Puntos de la maqueta (64×70): 32,2 61,18 61,52 32,68 3,52 3,18.
  final sx = s.width / 64, sy = s.height / 70;
  final i = inset;
  return Path()
    ..moveTo(32 * sx, (2 + i) * sy)
    ..lineTo((61 - i) * sx, (18 + i * .5) * sy)
    ..lineTo((61 - i) * sx, (52 - i * .5) * sy)
    ..lineTo(32 * sx, (68 - i) * sy)
    ..lineTo((3 + i) * sx, (52 - i * .5) * sy)
    ..lineTo((3 + i) * sx, (18 + i * .5) * sy)
    ..close();
}

class _HexClipper extends CustomClipper<Path> {
  const _HexClipper();

  @override
  Path getClip(Size size) => _hexPath(size);

  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}

class _InnerHexPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawPath(
      _hexPath(size, 6),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5 * size.width / 64
        ..color = const Color(0x8CFFFFFF),
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Aparece creciendo, una insignia tras otra (sin animación si el teléfono
/// pide reducir movimiento).
class _PopIn extends StatelessWidget {
  const _PopIn({required this.child, required this.delay});

  final Widget child;
  final Duration delay;

  @override
  Widget build(BuildContext context) {
    if (!continuousMotion(context)) return child;
    final total = delay + const Duration(milliseconds: 450);
    final start = delay.inMilliseconds / total.inMilliseconds;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: total,
      curve: Interval(start, 1, curve: const Cubic(.2, .8, .2, 1)),
      builder: (context, t, child) => Opacity(
        opacity: t.clamp(0.0, 1.0),
        child: Transform.scale(scale: .5 + .5 * t, child: child),
      ),
      child: child,
    );
  }
}
