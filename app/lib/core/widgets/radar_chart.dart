import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme/brand_colors.dart';
import '../theme/typography.dart';

/// Color de cada eje, en orden, como en la maqueta v3: oro, azul, tinta,
/// cuero y verde (se repite si hay más ejes).
const radarAxisColors = [
  PpdColors.star,
  PpdColors.cyan,
  Color(0xFF111111),
  PpdColors.leather,
  PpdColors.green,
];

Color radarAxisColor(int i) => radarAxisColors[i % radarAxisColors.length];

/// Evaluación como en la maqueta v3 (pantalla Atleta): título grande con la
/// escala a la derecha, radar a la izquierda y barras de color a la derecha.
class EvaluationPanel extends StatelessWidget {
  const EvaluationPanel({
    super.key,
    required this.title,
    required this.values,
    required this.max,
    this.header,
    this.footer,
  });

  final String title;

  /// (nombre, valor 0–[max] o null).
  final List<(String, int?)> values;
  final int max;

  /// Entre el título y la gráfica (p. ej. chips de deporte).
  final Widget? header;

  /// Debajo de la gráfica (p. ej. «Actualizada el…»).
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.only(top: 8, bottom: 4),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: PpdColors.hairline)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Text(
                  title.toUpperCase(),
                  style: PpdType.headline(22, italic: false),
                ),
              ),
              Text(
                max == 10 ? '1 a 10' : '0 a $max',
                style: const TextStyle(fontSize: 11, color: PpdColors.muted),
              ),
            ],
          ),
          ?header,
          LayoutBuilder(
            builder: (context, box) {
              // Radar de 236 px como en la maqueta; en pantallas angostas,
              // un poco menos para que quepan las barras.
              final w = math.min(236.0, box.maxWidth * .64);
              return Row(
                children: [
                  RadarChart(values: values, max: max, title: title, width: w),
                  const SizedBox(width: 4),
                  Expanded(
                    child: ExcludeSemantics(
                      child: Column(
                        children: [
                          for (var i = 0; i < values.length; i++) ...[
                            if (i > 0) const SizedBox(height: 7),
                            _Bar(
                              name: values[i].$1,
                              value: values[i].$2,
                              max: max,
                              color: radarAxisColor(i),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
          ?footer,
        ],
      ),
    );
  }
}

class _Bar extends StatelessWidget {
  const _Bar({
    required this.name,
    required this.value,
    required this.max,
    required this.color,
  });

  final String name;
  final int? value;
  final int max;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final f = ((value ?? 0) / max).clamp(0.0, 1.0);
    return Column(
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12),
              ),
            ),
            Text(
              value == null ? '—' : '$value',
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
            ),
          ],
        ),
        const SizedBox(height: 2),
        Container(
          height: 6,
          decoration: BoxDecoration(
            color: PpdColors.hairline,
            borderRadius: BorderRadius.circular(3),
          ),
          alignment: Alignment.centerLeft,
          child: FractionallySizedBox(
            widthFactor: f,
            child: Container(
              decoration: BoxDecoration(
                color: color,
                borderRadius: BorderRadius.circular(3),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Radar de la maqueta v3: pentágono gris claro, anillos punteados con la
/// escala, área verde y cada punta del color de su eje, con nombre y valor.
/// Se dibuja sobre el lienzo de la maqueta (296×256) escalado a [width].
class RadarChart extends StatelessWidget {
  const RadarChart({
    super.key,
    required this.values,
    this.width = 236,
    this.max = 100,
    this.title = 'Evaluación del coach',
  });

  /// (nombre, valor 0–[max]) en el orden de los ejes. null = sin valor
  /// (se dibuja en 0 y se rotula «—»).
  final List<(String, int?)> values;
  final double width;
  final int max;
  final String title;

  @override
  Widget build(BuildContext context) {
    final label = values
        .map((v) => '${v.$1} ${v.$2 ?? 'sin valor'}')
        .join(', ');
    final still = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    return Semantics(
      label: '$title: $label',
      excludeSemantics: true,
      child: SizedBox(
        width: width,
        height: width * 256 / 296,
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: still ? 1 : 0, end: 1),
          duration: const Duration(milliseconds: 900),
          curve: const Cubic(.2, .8, .2, 1),
          builder: (context, t, _) =>
              CustomPaint(painter: _RadarPainter(values, max, t)),
        ),
      ),
    );
  }
}

class _RadarPainter extends CustomPainter {
  _RadarPainter(this.values, this.max, this.t);

  final List<(String, int?)> values;
  final int max;

  /// Avance de la animación de entrada (0–1).
  final double t;

  static const _cx = 144.0, _cy = 128.0, _r = 84.0;
  static const _ring = Color(0xFFDAD6D3);

  @override
  void paint(Canvas canvas, Size size) {
    final n = values.length;
    if (n < 3) return;
    canvas.save();
    canvas.scale(size.width / 296);
    const c = Offset(_cx, _cy);
    Offset dir(int i) {
      final a = -math.pi / 2 + 2 * math.pi * i / n;
      return Offset(math.cos(a), math.sin(a));
    }

    Path poly(double Function(int) r) {
      final p = Path()
        ..addPolygon([for (var i = 0; i < n; i++) c + dir(i) * r(i)], true);
      return p;
    }

    // Fondo y borde exterior.
    canvas.drawPath(poly((_) => _r), Paint()..color = PpdColors.paper);
    canvas.drawPath(
      poly((_) => _r),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5
        ..color = const Color(0xFFBDB8B4),
    );
    // Anillos: 80 %, 40 % y 20 % punteados; 60 % continuo.
    final ring = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1
      ..color = _ring;
    for (final k in [4, 3, 2, 1]) {
      final path = poly((_) => _r * k / 5);
      if (k == 3) {
        canvas.drawPath(path, ring);
      } else {
        _dashed(canvas, path, ring);
      }
    }
    for (var i = 0; i < n; i++) {
      canvas.drawLine(c, c + dir(i) * _r, ring);
    }
    // Escala sobre el eje de arriba.
    for (var k = 1; k <= 5; k++) {
      final v = max * k / 5;
      _text(
        canvas,
        v == v.roundToDouble() ? '${v.round()}' : v.toStringAsFixed(1),
        const TextStyle(fontSize: 8, color: Color(0xFFA8A29E)),
        Offset(_cx + 4, _cy - _r * k / 5 + 3),
        _Anchor.start,
      );
    }

    // Área del atleta (crece desde el centro al entrar).
    double r(int i) => _r * t * ((values[i].$2 ?? 0) / max).clamp(0.0, 1.0);
    final area = poly(r);
    canvas.drawPath(area, Paint()..color = const Color(0x4725984D));
    canvas.drawPath(
      area,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5
        ..strokeJoin = StrokeJoin.round
        ..color = PpdColors.greenText,
    );
    for (var i = 0; i < n; i++) {
      final p = c + dir(i) * r(i);
      canvas.drawCircle(p, 5.5, Paint()..color = Colors.white);
      canvas.drawCircle(
        p,
        5.5,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3
          ..color = radarAxisColor(i),
      );
    }

    // Nombre y valor de cada eje, como en la maqueta.
    const name = TextStyle(
      fontFamily: PpdType.body,
      fontSize: 11,
      fontWeight: FontWeight.w600,
      color: Color(0xFF3A3735),
    );
    for (var i = 0; i < n; i++) {
      final d = dir(i), v = c + d * _r;
      final value = TextStyle(
        fontFamily: PpdType.display,
        fontSize: 15,
        fontWeight: FontWeight.w800,
        color: radarAxisColor(i),
      );
      final label = values[i].$1, num = '${values[i].$2 ?? '—'}';
      if (d.dx.abs() < .2) {
        // Arriba (o abajo): centrado, nombre y valor encima de la punta.
        final y = d.dy < 0 ? v.dy - 24 : v.dy + 22;
        _text(canvas, label, name, Offset(v.dx, y), _Anchor.middle);
        _text(canvas, num, value, Offset(v.dx, y + 13), _Anchor.middle);
      } else {
        final side = d.dx > 0 ? _Anchor.start : _Anchor.end;
        final x = v.dx + (d.dy < 0 ? 11 : 3.7) * d.dx.sign;
        final y = d.dy < 0 ? v.dy - 6.1 : v.dy + 22.1;
        _text(canvas, label, name, Offset(x, y), side);
        _text(canvas, num, value, Offset(x, y + 13), side);
      }
    }
    canvas.restore();
  }

  /// Escribe con la línea base en [at] (como `<text>` de SVG).
  static void _text(
    Canvas canvas,
    String text,
    TextStyle style,
    Offset at,
    _Anchor anchor,
  ) {
    final tp = TextPainter(
      textDirection: TextDirection.ltr,
      text: TextSpan(text: text, style: style),
    )..layout();
    final base = tp.computeDistanceToActualBaseline(TextBaseline.alphabetic);
    var x = switch (anchor) {
      _Anchor.start => at.dx,
      _Anchor.middle => at.dx - tp.width / 2,
      _Anchor.end => at.dx - tp.width,
    };
    // Que un nombre largo («Socioafectivo») no se salga por los lados.
    x = x.clamp(-14.0, 296 - tp.width);
    tp.paint(canvas, Offset(x, at.dy - base));
  }

  static void _dashed(Canvas canvas, Path path, Paint paint) {
    for (final m in path.computeMetrics()) {
      for (var d = 0.0; d < m.length; d += 6) {
        canvas.drawPath(m.extractPath(d, math.min(d + 3, m.length)), paint);
      }
    }
  }

  @override
  bool shouldRepaint(_RadarPainter old) =>
      old.values != values || old.max != max || old.t != t;
}

enum _Anchor { start, middle, end }
