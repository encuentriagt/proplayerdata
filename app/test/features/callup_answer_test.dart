import 'dart:convert';

import 'package:app/app.dart';
import 'package:app/core/push/push_service.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import '../support/fake_api.dart';
import '../support/fake_google.dart';
import '../support/fake_links.dart';
import '../support/fake_photos.dart';
import '../support/fake_push.dart';

/// Partido en dos días (siempre a futuro).
Map<String, dynamic> _match({String status = 'called'}) => {
  'id': 100,
  'team_id': 3,
  'type': 'match',
  'display_title': 'Sub-12 vs Tigres',
  'starts_at': DateTime.now()
      .toUtc()
      .add(const Duration(days: 2))
      .toIso8601String(),
  'status': 'scheduled',
  'opponent_name': 'Tigres',
  'team': {'id': 3, 'name': 'Los Pinos'},
  'sport': {'id': 1, 'code': 'soccer', 'name': 'Soccer'},
  'organization': {'id': 1, 'name': 'Los Pinos'},
  'callup': {'status': status, 'response': null},
  'children': [
    {
      'child_id': 21,
      'first_name': 'Ana',
      'callup': {'status': status, 'response': null},
    },
  ],
};

FakeApi _api({String status = 'called', int answerStatus = 200}) =>
    FakeApi((r) {
      switch ((r.method, r.path)) {
        case ('GET', 'auth/me'):
          return FakeResponse(200, {'data': profileJson()});
        case ('GET', 'app/children'):
          return const FakeResponse(200, {
            'data': [
              {
                'id': 21,
                'first_name': 'Ana',
                'last_name': 'López',
                'organization': {'id': 1, 'name': 'Los Pinos'},
                'teams': [
                  {
                    'id': 3,
                    'name': 'Sub-12',
                    'sport': {'id': 1, 'code': 'soccer', 'name': 'Soccer'},
                  },
                ],
              },
            ],
          });
        case ('GET', 'app/children/21/events/100'):
          return FakeResponse(200, {'data': _match(status: status)});
        case ('POST', 'app/children/21/events/100/callup-response'):
          return FakeResponse(
            answerStatus,
            answerStatus == 200
                ? {'data': null}
                : apiError('event_closed', 'El partido ya está cerrado.'),
          );
        case ('GET', 'me/notifications'):
          return const FakeResponse(200, {
            'data': [],
            'meta': {'unread': 0},
          });
        default:
          return const FakeResponse(200, {'data': []});
      }
    });

/// Abre la App directo en el detalle del partido (como al tocar el aviso).
Future<void> _openMatch(WidgetTester tester, FakeApi api) async {
  FlutterSecureStorage.setMockInitialValues({
    'ppd.token': 'tok',
    'ppd.profile': jsonEncode(profileJson()),
  });
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        api.providerOverride,
        FakePushService(
          launch: const PushMessage(
            data: {
              'kind': 'callup',
              'notification_id': '5',
              'event_id': '100',
              'player_id': '21',
            },
          ),
        ).providerOverride,
        FakeGoogleAuth(isAvailable: false).providerOverride,
        FakePhotoStore().providerOverride,
        FakeLinkSource().providerOverride,
      ],
      child: const PpdApp(),
    ),
  );
  await tester.pumpAndSettle();
}

List<Object?> _answers(FakeApi api) => [
  for (final r in api.requests)
    if (r.path.endsWith('callup-response')) r.data,
];

Future<void> _tap(WidgetTester tester, Finder f) async {
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

void main() {
  setUpAll(() => initializeDateFormatting('es'));

  testWidgets('asiste y elige cómo va y cómo regresa (bus o carro)', (
    tester,
  ) async {
    final api = _api();
    await _openMatch(tester, api);
    expect(find.text('¿Ana asiste al partido?'), findsOneWidget);
    // Antes de decir que asiste no pregunta el transporte.
    expect(find.text('¿Cómo va al partido?'), findsNothing);

    await _tap(tester, find.bySemanticsLabel('Asiste'));
    expect(_answers(api).last, {'response': 'confirmed'});
    expect(find.text('¿Cómo va al partido?'), findsOneWidget);
    expect(find.text('¿Cómo regresa?'), findsOneWidget);

    await _tap(tester, find.bySemanticsLabel('Bus').first);
    expect(_answers(api).last, {
      'response': 'confirmed',
      'transport_to': 'bus',
    });
    await _tap(tester, find.bySemanticsLabel('Carro').last);
    expect(_answers(api).last, {
      'response': 'confirmed',
      'transport_to': 'bus',
      'transport_from': 'car',
    });

    // «Otro» en el regreso: aparece el campo y se guarda con Guardar.
    expect(find.text('¿Cuál?'), findsNothing);
    await _tap(tester, find.bySemanticsLabel('Otro').last);
    expect(find.text('¿Cuál?'), findsOneWidget);
    expect(_answers(api).length, 3); // tocar «Otro» todavía no guarda
    await tester.enterText(find.byType(TextField), 'Moto');
    await tester.pump();
    await _tap(tester, find.text('Guardar'));
    expect(_answers(api).last, {
      'response': 'confirmed',
      'transport_to': 'bus',
      'transport_from': 'other',
      'transport_from_other': 'Moto',
    });

    // Si cambia a «No asiste», ya no pregunta el transporte.
    await _tap(tester, find.bySemanticsLabel('No asiste'));
    expect(_answers(api).last, {'response': 'declined'});
    expect(find.text('¿Cómo va al partido?'), findsNothing);
  });

  testWidgets('si el partido ya cerró, la respuesta vuelve atrás', (
    tester,
  ) async {
    final api = _api(answerStatus: 422);
    await _openMatch(tester, api);
    await _tap(tester, find.bySemanticsLabel('Asiste'));
    expect(find.text('El partido ya está cerrado.'), findsOneWidget);
    expect(find.text('¿Cómo va al partido?'), findsNothing);
  });

  testWidgets('no convocado: no pregunta si asiste', (tester) async {
    await _openMatch(tester, _api(status: 'not_called'));
    expect(find.text('No convocado'), findsOneWidget);
    expect(find.text('¿Ana asiste al partido?'), findsNothing);
  });
}
