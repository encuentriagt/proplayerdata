import 'dart:convert';

import 'package:app/app.dart';
import 'package:app/features/calendar/data/event_models.dart';
import 'package:app/features/calendar/presentation/result_hero.dart';
import 'package:app/core/widgets/radar_chart.dart';
import 'package:app/features/notifications/data/notifications_repository.dart';
import 'package:app/features/sports/data/sport_models.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import '../support/fake_api.dart';
import '../support/fake_google.dart';
import '../support/fake_links.dart';
import '../support/fake_photos.dart';
import 'calendar_test.dart' show todayAt;

Map<String, dynamic> _child() => {
  'id': 21,
  'first_name': 'Ana',
  'last_name': 'López',
  'organization': {'id': 1, 'name': 'Los Pinos'},
  'teams': [
    {
      'id': 3,
      'name': 'Sub-12',
      'jersey_number': 9,
      'sport': {'id': 1, 'code': 'soccer', 'name': 'Fútbol'},
    },
  ],
};

Map<String, dynamic> _match() => {
  'id': 100,
  'team_id': 3,
  'type': 'match',
  'display_title': 'Sub-12 vs Tigres',
  'starts_at': todayAt(23),
  'status': 'scheduled',
  'opponent_name': 'Tigres',
  'team': {'id': 3, 'name': 'Los Pinos'},
  'sport': {'id': 1, 'code': 'soccer', 'name': 'Fútbol'},
  'organization': {'id': 1, 'name': 'Los Pinos'},
  'children': [
    {
      'child_id': 21,
      'first_name': 'Ana',
      'callup': {'status': 'called', 'response': null},
    },
  ],
};

final _inbox = [
  {
    'id': 1,
    'kind': 'injury',
    'title': 'Ana: lesión',
    'body': 'El coach registró una lesión.',
    'acked_at': null,
    'data': {
      'status': 'injured',
      'team_name': 'Sub-12',
      'event_id': '100',
      'player_id': '21',
      'child_name': 'Ana',
      'organization_name': 'Los Pinos',
      'sport_code': 'soccer',
      'note': 'Golpe en el tobillo',
    },
    'read': false,
    'created_at': todayAt(10),
  },
  {
    'id': 2,
    'kind': 'callup',
    'title': 'Ana fue convocada',
    'body': 'Los Pinos vs Tigres',
    'data': {'event_id': '100', 'player_id': '21', 'child_name': 'Ana'},
    'read': true,
    'created_at': todayAt(9),
  },
];

/// Bandeja con la lesión ya confirmada (para que la alerta no se abra sola).
List<Map<String, dynamic>> _ackedInbox() => [
  {..._inbox.first, 'acked_at': todayAt(11), 'read': true},
  _inbox.last,
];

FakeApi _api({List<Map<String, dynamic>>? inbox}) => FakeApi((r) {
  switch ((r.method, r.path)) {
    case ('GET', 'auth/me'):
      return FakeResponse(200, {'data': profileJson()});
    case ('GET', 'app/children'):
      return FakeResponse(200, {
        'data': [_child()],
      });
    case ('GET', 'app/invitations'):
      return const FakeResponse(200, {'data': []});
    case ('GET', 'app/events'):
      return FakeResponse(200, {
        'data': [_match()],
        'meta': {},
      });
    case ('GET', 'me/notifications'):
      return FakeResponse(200, {
        'data': inbox ?? _ackedInbox(),
        'meta': {'unread': 0},
      });
    case ('POST', 'me/notifications/read'):
    case ('POST', 'me/notifications/1/ack'):
      return const FakeResponse(200, {'data': null});
    case ('GET', 'app/children/21/evaluation'):
      return const FakeResponse(200, {
        'data': {
          'sport_id': 1,
          'attributes': [
            {'code': 'attitude', 'name': 'Actitud', 'value': 90},
            {'code': 'speed', 'name': 'Velocidad', 'value': 72},
            {'code': 'technique', 'name': 'Técnica', 'value': 81},
            {'code': 'physical', 'name': 'Físico', 'value': 65},
            {'code': 'tactics', 'name': 'Táctica', 'value': 70},
          ],
          'updated_at': '2026-11-20T10:00:00-06:00',
        },
      });
    default:
      return const FakeResponse(200, {'data': []});
  }
});

Future<void> _pump(WidgetTester tester, FakeApi api) async {
  FlutterSecureStorage.setMockInitialValues({
    'ppd.token': 'tok',
    'ppd.profile': jsonEncode(profileJson()),
  });
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        api.providerOverride,
        FakeGoogleAuth(isAvailable: false).providerOverride,
        FakePhotoStore().providerOverride,
        FakeLinkSource().providerOverride,
      ],
      child: const PpdApp(),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  setUpAll(() => initializeDateFormatting('es'));

  group('resultado del partido', () {
    CalendarEvent match(int us, int them) => CalendarEvent.fromJson({
      ..._match(),
      'score_us': us,
      'score_them': them,
    });

    test('gana, pierde o empata por goles', () {
      expect(outcomeOf(match(3, 1)), MatchOutcome.won);
      expect(outcomeOf(match(0, 2)), MatchOutcome.lost);
      expect(outcomeOf(match(1, 1)), MatchOutcome.draw);
    });
    test('si empataron, deciden los penales', () {
      expect(
        outcomeOf(match(1, 1), shootoutUs: 4, shootoutThem: 3),
        MatchOutcome.won,
      );
      expect(
        outcomeOf(match(1, 1), shootoutUs: 2, shootoutThem: 3),
        MatchOutcome.lost,
      );
    });
  });

  test('el aviso injury es urgente hasta marcar enterado', () {
    final n = AppNotification.fromJson(_inbox.first);
    expect(n.isInjury, isTrue);
    expect(n.needsAck, isTrue);
    expect(AppNotification.fromJson(_ackedInbox().first).needsAck, isFalse);
    // La asistencia con lesión ya no es la alerta: llega su propio aviso.
    expect(
      AppNotification.fromJson({
        'id': 9,
        'kind': 'attendance',
        'title': 'x',
        'data': {'status': 'injured'},
      }).isInjury,
      isFalse,
    );
    expect(n.childIds, [21]);
    expect(n.childName, 'Ana');
    final callup = AppNotification.fromJson(_inbox.last);
    expect(callup.isInjury, isFalse);
    expect(callup.eventId, 100);
  });

  test('minuto a minuto ordenado por periodo y minuto', () {
    final d = ChildEventDetail.fromJson({
      ..._match(),
      'child_timeline': [
        {'minute': 12, 'period': 2, 'type': 'stat', 'stat_name': 'Gol'},
        {'minute': 30, 'period': 1, 'type': 'sub_out'},
        {
          'minute': 5,
          'period': 1,
          'type': 'stat',
          'stat_name': 'Asistencia',
          'value': 2,
        },
      ],
    });
    expect(d.timeline.map((t) => t.label), [
      'Asistencia ×2',
      'Salió de la cancha',
      'Gol',
    ]);
  });

  test('evaluación sin hacer: atributos null', () {
    final e = CoachEvaluation.fromJson({'sport_id': 1, 'attributes': null});
    expect(e.attributes, isNull);
  });

  testWidgets('inicio: próximo partido con marcador y atletas', (tester) async {
    await _pump(tester, _api());
    expect(find.text('Hola, Marta'), findsOneWidget);
    expect(find.text('HOY JUEGA'), findsOneWidget);
    expect(find.text('ANA.'), findsOneWidget);
    // Sin marcador en vivo: antes del partido solo los nombres.
    expect(find.text('VS'), findsOneWidget);
    expect(find.text('TIGRES'), findsOneWidget);
    expect(find.text('0'), findsNothing);
    expect(find.text('MIS ATLETAS'), findsOneWidget);
  });

  testWidgets('lesión sin confirmar: la alerta se abre sola y se confirma '
      'deslizando', (tester) async {
    final api = _api(inbox: _inbox);
    await _pump(tester, api);
    expect(find.text('ANA SE LESIONÓ'), findsOneWidget);
    expect(find.text('Golpe en el tobillo'), findsOneWidget);
    expect(find.text('Sub-12'), findsOneWidget);

    // El botón Atrás no la cierra.
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('ANA SE LESIONÓ'), findsOneWidget);

    // Un toque no basta: hay que deslizar hasta el final.
    final knob = find.byIcon(Icons.arrow_forward).last;
    await tester.ensureVisible(knob);
    await tester.pumpAndSettle();
    await tester.tap(knob);
    await tester.pumpAndSettle();
    expect(find.text('ANA SE LESIONÓ'), findsOneWidget);

    await tester.drag(knob, const Offset(900, 0));
    await tester.pumpAndSettle();
    // La alerta se cierra medio segundo después de confirmar.
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(
      api.requests.any(
        (r) => r.method == 'POST' && r.path == 'me/notifications/1/ack',
      ),
      isTrue,
    );
  });

  testWidgets('avisos: una lesión ya confirmada se abre y se cierra', (
    tester,
  ) async {
    await _pump(tester, _api());
    expect(find.text('ANA SE LESIONÓ'), findsNothing);
    await tester.tap(find.text('Avisos').first);
    await tester.pumpAndSettle();
    expect(find.text('ANA: LESIÓN'), findsOneWidget);
    expect(find.text('Ana fue convocada'), findsOneWidget);

    await tester.tap(find.text('ANA: LESIÓN'));
    await tester.pumpAndSettle();
    expect(find.text('ANA SE LESIONÓ'), findsOneWidget);
    expect(find.textContaining('Marcó enterado'), findsOneWidget);
    await tester.ensureVisible(find.text('Cerrar'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cerrar'));
    await tester.pumpAndSettle();
    expect(find.text('ANA SE LESIONÓ'), findsNothing);
  });

  testWidgets('perfil: radar de la evaluación del coach', (tester) async {
    await _pump(tester, _api());
    await tester.tap(find.text('Atletas').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ana López').first);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.byType(RadarChart),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('EVALUACIÓN DEL COACH'), findsOneWidget);
    expect(
      find.bySemanticsLabel(RegExp('Actitud 90, Velocidad 72')),
      findsOneWidget,
    );
  });
}
