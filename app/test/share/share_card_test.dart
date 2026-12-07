import 'dart:io';
import 'dart:ui' as ui;

import 'package:app/features/calendar/data/event_models.dart';
import 'package:app/features/calendar/share/share_card.dart';
import 'package:app/features/children/data/children_models.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

Future<void> _fonts() async {
  Future<void> load(String family, List<String> files) async {
    final l = FontLoader(family);
    for (final f in files) {
      l.addFont(rootBundle.load('assets/fonts/$f'));
    }
    await l.load();
  }

  await load('Saira', [
    'Saira-Regular.ttf',
    'Saira-Medium.ttf',
    'Saira-SemiBold.ttf',
    'Saira-Bold.ttf',
  ]);
  await load('SairaExtraCondensed', [
    'SairaExtraCondensed-SemiBold.ttf',
    'SairaExtraCondensed-ExtraBold.ttf',
  ]);
  final icons = FontLoader('MaterialIcons')
    ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'));
  await icons.load();
}

ChildEventDetail _detail({
  required int us,
  required int them,
  bool played = true,
  String sport = 'soccer',
}) => ChildEventDetail.fromJson({
  'id': 100,
  'team_id': 3,
  'type': 'match',
  'starts_at': '2026-11-22T10:00:00-06:00',
  'status': 'finished',
  'opponent_name': 'Liceo Uno',
  'score_us': us,
  'score_them': them,
  'team': {'id': 3, 'name': 'Sub-12 Femenino'},
  'sport': {
    'id': 1,
    'code': sport,
    'name': sport == 'soccer' ? 'Soccer' : 'Basketball',
  },
  'organization': {'id': 1, 'name': 'Colegio Demo ppd'},
  'attendance': {'status': 'present'},
  if (played) 'child_played': {'is_starter': true, 'minutes_played': 50},
  'child_stats': played
      ? [
          {'code': 'goal', 'name': 'Gol', 'value': 2},
          {'code': 'assist', 'name': 'Asistencia', 'value': 1},
          {'code': 'yellow_card', 'name': 'Tarjeta amarilla', 'value': 1},
        ]
      : [],
});

final _child = Child.fromJson({
  'id': 21,
  'first_name': 'Ana',
  'last_name': 'López',
  'organization': {'id': 1, 'name': 'Colegio Demo ppd'},
  'teams': [
    {
      'id': 3,
      'name': 'Sub-12 Femenino',
      'sport': {'id': 1, 'code': 'soccer', 'name': 'Soccer'},
      'jersey_number': '10',
      'position': {'id': 2, 'name': 'Delantera'},
    },
  ],
});

void main() {
  setUpAll(() async {
    await initializeDateFormatting('es');
    await _fonts();
  });

  final out = Platform.environment['PPD_SHARE_OUT'];
  final cases = {
    'gano_historia': (_detail(us: 3, them: 1), ShareFormat.story, true),
    'perdio_post': (
      _detail(us: 41, them: 48, played: false, sport: 'basketball'),
      ShareFormat.post,
      false,
    ),
    'empate_historia': (_detail(us: 2, them: 2), ShareFormat.story, false),
  };
  for (final c in cases.entries) {
    testWidgets('imagen para redes: ${c.key}', (tester) async {
      final (detail, format, lastName) = c.value;
      final key = GlobalKey();
      tester.view.physicalSize = Size(format.width, format.height);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          home: Center(
            child: RepaintBoundary(
              key: key,
              child: ShareCard(
                format: format,
                data: ShareCardData(
                  detail: detail,
                  event: detail.event,
                  child: _child,
                  showLastName: lastName,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 300)),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text(lastName ? 'ANA LÓPEZ' : 'ANA'), findsOneWidget);
      if (out == null) return;
      await tester.runAsync(() async {
        final box =
            key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
        final img = await box.toImage();
        final png = await img.toByteData(format: ui.ImageByteFormat.png);
        File('$out/${c.key}.png').writeAsBytesSync(png!.buffer.asUint8List());
      });
    });
  }
}
