import 'package:app/features/calendar/data/event_models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('ejes nuevos: Técnico, Táctico, Físico, Psicológico, Socioafectivo', () {
    final r = MatchRating.fromJson({
      'technique': 8,
      'tactics': 7,
      'physical': 6,
      'psychological': 9,
      'socio_affective': null,
    });
    expect(r.axes, [
      ('Técnico', 8),
      ('Táctico', 7),
      ('Físico', 6),
      ('Psicológico', 9),
      ('Socioafectivo', null),
    ]);
  });

  test('axes del servidor y ejes viejos (v1.34)', () {
    expect(
      MatchRating.fromJson({
        'axes': [
          {'code': 'x', 'name': 'Técnico', 'value': 5},
        ],
      }).axes,
      [('Técnico', 5)],
    );
    // v1.34: sin psychological → ejes viejos.
    expect(MatchRating.fromJson({'tactics': 8, 'attitude': 7}).axes.first, (
      'Táctica',
      8,
    ));
    // Partido viejo con la API nueva: los dos últimos vacíos.
    expect(
      MatchRating.fromJson({
        'technique': 7,
        'tactics': 8,
        'physical': 6,
        'psychological': null,
        'socio_affective': null,
      }).axes.last,
      ('Socioafectivo', null),
    );
    // Si los vacíos no vienen, igual son los 5 ejes nuevos.
    expect(
      MatchRating.fromJson({'technique': 7, 'tactics': 8}).axes
          .map((a) => a.$1),
      ['Técnico', 'Táctico', 'Físico', 'Psicológico', 'Socioafectivo'],
    );
  });
}
