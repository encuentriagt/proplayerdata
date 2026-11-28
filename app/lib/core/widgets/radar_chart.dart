import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme/brand_colors.dart';

/// Radar de la evaluación del coach (0–100 por atributo): cinco anillos de
/// guía, los ejes con su nombre y valor, y el área en el color del deporte.
class RadarChart extends StatelessWidget {
  const RadarChart({
    super.key,
    required this.values,
    required this.color,
    this.size = 280,
  });

  /// (nombre, valor 0–100) en el orden en que se dibujan los ejes.
  final List<(String, int)> values;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) {
    final label = values.map((v) => '${v.$1} ${v.$2}').join(', ');
    return Semantics(
      label: 'Evaluación del coach: $label',
      excludeSemantics: true,
      child: SizedBox(
        width: size,
        height: size,
        child: CustomPaint(painter: _RadarPainter(values, color)),
      ),
    );
  }
}

class _RadarPainter extends CustomPainter {
  _RadarPainter(this.values, this.color);

  final List<(String, int)> values;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final n = values.length;
    if (n < 3) return;
    final center = size.center(Offset.zero);
    // Espacio para los nombres alrededor.
    final radius = size.shortestSide / 2 - 44;
    Offset at(int i, double r) {
      final a = -math.pi / 2 + 2 * math.pi * i / n;
      return center + Offset(math.cos(a), math.sin(a)) * r;
    }

    Path polygon(double Function(int) r) {
      final p = Path()..moveTo(at(0, r(0)).dx, at(0, r(0)).dy);
      for (var i = 1; i < n; i++) {
        p.lineTo(at(i, r(i)).dx, at(i, r(i)).dy);
      }
      return p..close();
    }

    // Anillos cada 20 puntos (el de 100 más marcado) y ejes.
    for (var k = 1; k <= 5; k++) {
      canvas.drawPath(
        polygon((_) => radius * k / 5),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = k == 5 ? 1.4 : 1
          ..color = k == 5 ? PpdColors.line : PpdColors.hairline,
      );
    }
    final axis = Paint()
      ..color = PpdColors.hairline
      ..strokeWidth = 1;
    for (var i = 0; i < n; i++) {
      canvas.drawLine(center, at(i, radius), axis);
    }

    // Área del hijo.
    double r(int i) => radius * values[i].$2 / 100;
    final area = polygon(r);
    canvas.drawPath(area, Paint()..color = color.withValues(alpha: .22));
    canvas.drawPath(
      area,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5
        ..strokeJoin = StrokeJoin.round
        ..color = color,
    );
    for (var i = 0; i < n; i++) {
      canvas.drawCircle(at(i, r(i)), 4.5, Paint()..color = color);
      canvas.drawCircle(at(i, r(i)), 2, Paint()..color = Colors.white);
    }

    // Nombre y valor de cada eje.
    for (var i = 0; i < n; i++) {
      final tp = TextPainter(
        textAlign: TextAlign.center,
        textDirection: TextDirection.ltr,
        text: TextSpan(
          children: [
            TextSpan(
              text: '${values[i].$2}\n',
              style: TextStyle(
                fontFamily: 'SairaExtraCondensed',
                fontWeight: FontWeight.w800,
                fontStyle: FontStyle.italic,
                fontSize: 20,
                height: 1,
                color: color,
              ),
            ),
            TextSpan(
              text: values[i].$1.toUpperCase(),
              style: const TextStyle(
                fontFamily: 'Saira',
                fontWeight: FontWeight.w600,
                fontSize: 10.5,
                letterSpacing: 1.2,
                color: PpdColors.muted,
              ),
            ),
          ],
        ),
      )..layout(maxWidth: 90);
      final p = at(i, radius + 26);
      tp.paint(canvas, p - Offset(tp.width / 2, tp.height / 2));
    }
  }

  @override
  bool shouldRepaint(_RadarPainter old) =>
      old.values != values || old.color != color;
}
