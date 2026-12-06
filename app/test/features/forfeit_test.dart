import 'package:app/features/calendar/data/event_models.dart';
import 'package:app/features/calendar/presentation/event_tile.dart';
import 'package:app/features/calendar/presentation/result_hero.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

CalendarEvent _match(String? forfeit, {int? us, int? them}) =>
    CalendarEvent.fromJson({
      'id': 1,
      'team_id': 5,
      'type': 'match',
      'opponent_name': 'Rival',
      'starts_at': '2026-12-01T10:00:00-06:00',
      'status': 'played',
      'score_us': us,
      'score_them': them,
      'forfeit': forfeit,
    });

void main() {
  setUpAll(() => initializeDateFormatting('es'));

  test('forfeit: texto y resultado', () {
    expect(_match('win').forfeitLabel, 'Ganado por default');
    expect(_match('loss').forfeitLabel, 'Perdido por default');
    expect(_match(null).forfeitLabel, isNull);
    // Aunque el marcador diga otra cosa, manda el default.
    expect(outcomeOf(_match('win', us: 0, them: 0)), MatchOutcome.won);
    expect(outcomeOf(_match('loss', us: 0, them: 0)), MatchOutcome.lost);
  });

  testWidgets('calendario: «Ganado por default» junto al marcador', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: EventTile(event: _match('win', us: 3, them: 0))),
      ),
    );
    expect(find.text('Resultado: 3 – 0 · Ganado por default'), findsOneWidget);
  });
}
