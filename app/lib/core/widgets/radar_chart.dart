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
    this.max = 100,
    this.title = 'Evaluación del coach',
  });

  /// (nombre, valor 0–[max]) en el orden en que se dibujan los ejes. Un
  /// valor null se dibuja en 0 y se rotula «—».
  final List<(String, int?)> values;
  final Color color;
  final double size;
  final int max;
  final String title;

  @override
  Widget build(BuildContext context) {
    final label = values
        .map((v) => '${v.$1} ${v.$2 ?? 'sin valor'}')
        .join(', ');
    return Semantics(
      label: '$title: $label',
      excludeSemantics: true,
      child: SizedBox(
        width: size,
        height: size,
        child: CustomPaint(painter: _RadarPainter(values, color, max)),
      ),
    );
  }
}

class _RadarPainter extends CustomPainter {
  _RadarPainter(this.values, this.color, this.max);

  final List<(String, int?)> values;
  final Color color;
  final int max;

  @override
  void paint(Canvas canvas, Size size) {
    final n = values.length;
    if (n < 3) return;
    final center = size.center(Offset.zero);
    // Espacio para los nombres alrededor: más si alguno es largo
    // («SOCIOAFECTIVO»), para que no se salga por los lados.
    final widest = values
        .map((v) => _name(v.$1).width)
        .fold<double>(0, math.max);
    final radius = size.shortestSide / 2 - math.max(44, widest / 2 + 24);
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
    double r(int i) => radius * ((values[i].$2 ?? 0) / max).clamp(0.0, 1.0);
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
              text: '${values[i].$2 ?? '—'}\n',
              style: TextStyle(
                fontFamily: 'SairaExtraCondensed',
                fontWeight: FontWeight.w800,
                fontStyle: FontStyle.italic,
                fontSize: 20,
                height: 1,
                color: color,
              ),
            ),
            TextSpan(text: values[i].$1.toUpperCase(), style: _nameStyle),
          ],
        ),
      )..layout(maxWidth: 130);
      final p = at(i, radius + 26);
      tp.paint(canvas, p - Offset(tp.width / 2, tp.height / 2));
    }
  }

  static const _nameStyle = TextStyle(
    fontFamily: 'Saira',
    fontWeight: FontWeight.w600,
    fontSize: 10.5,
    letterSpacing: .8,
    color: PpdColors.muted,
  );

  static TextPainter _name(String text) => TextPainter(
    textDirection: TextDirection.ltr,
    text: TextSpan(text: text.toUpperCase(), style: _nameStyle),
  )..layout(maxWidth: 130);

  @override
  bool shouldRepaint(_RadarPainter old) =>
      old.values != values || old.color != color || old.max != max;
}
