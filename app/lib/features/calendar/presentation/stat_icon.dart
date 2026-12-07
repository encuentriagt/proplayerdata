import 'package:material_ui/material_ui.dart';

import '../../../core/theme/brand_colors.dart';
import '../../../core/widgets/sport_icon.dart';

const statYellow = Color(0xFFFACC15);
const statRed = Color(0xFFDC2626);

/// Ícono a color de una estadística (`stat_code`) o de un cambio
/// (`sub_in`/`sub_out`). Lo que no se reconoce lleva un ícono genérico con
/// el color del deporte.
class StatIcon extends StatelessWidget {
  const StatIcon({
    super.key,
    required this.code,
    this.sportCode,
    this.size = 20,
  });

  final String? code;
  final String? sportCode;
  final double size;

  @override
  Widget build(BuildContext context) {
    final team = sportCode == null
        ? PpdColors.goldText
        : sportPalette(sportCode!).text;
    Widget icon(IconData i, Color c) => Icon(i, size: size, color: c);
    return ExcludeSemantics(
      child: SizedBox(
        width: size,
        height: size,
        child: Center(
          child: switch (code) {
            'yellow_card' => _Card(color: statYellow, size: size),
            'red_card' => _Card(color: statRed, size: size),
            'goal' => icon(Icons.sports_soccer, team),
            'own_goal' => icon(Icons.sports_soccer, statRed),
            'assist' => icon(Icons.call_made, team),
            'goal_conceded' => icon(Icons.grid_4x4, statRed),
            'save' => icon(Icons.back_hand, team),
            'point_1' ||
            'point_2' ||
            'point_3' => icon(Icons.sports_basketball, team),
            'point' || 'ace' => icon(Icons.sports_volleyball, team),
            'touchdown' ||
            'extra_point' ||
            'two_point' ||
            'field_goal' => icon(Icons.sports_football, team),
            'run' ||
            'hit' ||
            'home_run' ||
            'rbi' => icon(Icons.sports_baseball, team),
            'sub_in' => icon(Icons.login, PpdColors.green),
            'sub_out' => icon(Icons.logout, statRed),
            _ => icon(Icons.star_rounded, team),
          },
        ),
      ),
    );
  }
}

/// Tarjeta de árbitro, un poco inclinada.
class _Card extends StatelessWidget {
  const _Card({required this.color, required this.size});

  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Transform.rotate(
    angle: .2,
    child: Container(
      width: size * .62,
      height: size * .86,
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(size * .12),
        border: Border.all(color: const Color(0x33000000)),
      ),
    ),
  );
}

/// «⚽ 2 Gol» en una pastilla.
class StatPill extends StatelessWidget {
  const StatPill({
    super.key,
    required this.code,
    required this.name,
    required this.value,
    this.sportCode,
  });

  final String code;
  final String name;
  final int value;
  final String? sportCode;

  @override
  Widget build(BuildContext context) => Semantics(
    label: '$value $name',
    excludeSemantics: true,
    child: Container(
      padding: const EdgeInsets.fromLTRB(10, 8, 14, 8),
      decoration: BoxDecoration(
        color: PpdColors.paper,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          StatIcon(code: code, sportCode: sportCode, size: 22),
          const SizedBox(width: 8),
          Text(
            '$value',
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
          ),
          const SizedBox(width: 6),
          Text(name, style: const TextStyle(fontWeight: FontWeight.w600)),
        ],
      ),
    ),
  );
}
