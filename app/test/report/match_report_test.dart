import 'dart:io';

import 'package:app/features/calendar/data/event_models.dart';
import 'package:app/features/calendar/report/match_report_pdf.dart';
import 'package:app/features/children/data/children_models.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';

Map<String, dynamic> _detail() => {
  'id': 100,
  'team_id': 3,
  'type': 'match',
  'starts_at': '2026-12-05T10:00:00-06:00',
  'status': 'finished',
  'opponent_name': 'Liceo Norte',
  'location': 'Campo Los Pinos',
  'home_away': 'home',
  'score_us': 3,
  'score_them': 1,
  'team': {'id': 3, 'name': 'Sub-15'},
  'sport': {'id': 1, 'code': 'soccer', 'name': 'Soccer'},
  'organization': {'id': 1, 'name': 'Colegio Demo ppd'},
  'callup': {
    'status': 'called',
    'response': 'confirmed',
    'transport_to': 'bus',
    'transport_from': 'car',
  },
  'attendance': {'status': 'present', 'is_starter': true},
  'child_played': {'is_starter': true, 'minutes_played': 72},
  'child_stats': [
    {'code': 'goal', 'name': 'Gol', 'value': 2},
    {'code': 'assist', 'name': 'Asistencia', 'value': 1},
    {'code': 'yellow_card', 'name': 'Tarjeta amarilla', 'value': 1},
    {'code': 'save', 'name': 'Atajada', 'value': 0},
  ],
  'child_timeline': [
    {
      'type': 'stat',
      'minute': 12,
      'period': 1,
      'stat_code': 'goal',
      'stat_name': 'Gol',
    },
    {
      'type': 'stat',
      'minute': 23,
      'period': 1,
      'stat_code': 'yellow_card',
      'stat_name': 'Tarjeta amarilla',
    },
    {
      'type': 'stat',
      'minute': 51,
      'period': 2,
      'stat_code': 'assist',
      'stat_name': 'Asistencia',
    },
    {'type': 'sub_out', 'minute': 72, 'period': 2},
    {'type': 'stat', 'stat_code': 'goal', 'stat_name': 'Gol'},
  ],
  'rating': {
    'technique': 8,
    'tactics': 7,
    'physical': 9,
    'psychological': 6,
    'socio_affective': null,
  },
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() => initializeDateFormatting('es'));

  test('arma el informe PDF del partido', () async {
    final detail = ChildEventDetail.fromJson(_detail());
    final data = MatchReportData(
      detail: detail,
      event: detail.event,
      child: Child.fromJson({
        'id': 21,
        'first_name': 'Ana',
        'last_name': 'López',
        'organization': {'id': 1, 'name': 'Colegio Demo ppd'},
        'teams': [
          {
            'id': 3,
            'name': 'Sub-15',
            'sport': {'id': 1, 'code': 'soccer', 'name': 'Soccer'},
            'jersey_number': '9',
            'position': {'id': 2, 'name': 'Delantera'},
          },
        ],
      }),
      generatedAt: DateTime.utc(2026, 12, 6, 18, 30),
    );
    final bytes = await buildMatchReport(data);
    expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
    expect(
      matchReportFileName(data),
      'Informe Ana vs Liceo Norte 2026-12-05.pdf',
    );
    final out = Platform.environment['PPD_REPORT_OUT'];
    if (out != null) File(out).writeAsBytesSync(bytes);
  });
}
