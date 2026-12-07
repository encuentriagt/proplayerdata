import 'dart:convert';

import 'package:app/app.dart';
import 'package:app/core/push/push_routes.dart';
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
import 'calendar_test.dart' show todayAt;

Map<String, dynamic> _match() => {
  'id': 100,
  'team_id': 3,
  'type': 'match',
  'display_title': 'Sub-12 vs Tigres',
  'starts_at': todayAt(23),
  'status': 'scheduled',
  'opponent_name': 'Tigres',
  'team': {'id': 3, 'name': 'Los Pinos'},
  'sport': {'id': 1, 'code': 'soccer', 'name': 'Soccer'},
  'organization': {'id': 1, 'name': 'Los Pinos'},
  'children': [
    {
      'child_id': 21,
      'first_name': 'Ana',
      'callup': {'status': 'called', 'response': null},
    },
  ],
};

FakeApi _api() => FakeApi((r) {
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
    case ('GET', 'app/events'):
      return FakeResponse(200, {
        'data': [_match()],
        'meta': {},
      });
    case ('GET', 'app/children/21/events/100'):
      return FakeResponse(200, {
        'data': {
          ..._match(),
          'attendance': {'status': 'present', 'is_starter': true},
        },
      });
    case ('GET', 'me/notifications'):
      return const FakeResponse(200, {
        'data': [],
        'meta': {'unread': 0},
      });
    default:
      return const FakeResponse(200, {'data': null});
  }
});

Future<void> _pump(
  WidgetTester tester,
  FakeApi api,
  FakePushService push,
) async {
  FlutterSecureStorage.setMockInitialValues({
    'ppd.token': 'tok',
    'ppd.profile': jsonEncode(profileJson()),
  });
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        api.providerOverride,
        push.providerOverride,
        FakeGoogleAuth(isAvailable: false).providerOverride,
        FakePhotoStore().providerOverride,
        FakeLinkSource().providerOverride,
      ],
      child: const PpdApp(),
    ),
  );
  await tester.pumpAndSettle();
}

int _count(FakeApi api, String method, String path) =>
    api.requests.where((r) => r.method == method && r.path == path).length;

void main() {
  setUpAll(() => initializeDateFormatting('es'));

  group('a dónde lleva cada aviso', () {
    test('tabla de §6', () {
      Map<String, String> d(String kind, [Map<String, String>? more]) => {
        'kind': kind,
        ...?more,
      };
      const ev = {'event_id': '100', 'player_id': '21'};
      for (final k in [
        'callup',
        'event_changed',
        'event_cancelled',
        'attendance',
        'match_result',
        'live_score',
        'lineup',
        'substitution',
        'live_card',
        'player_rating',
        'not_called',
        'callup_correction',
      ]) {
        expect(pushRoute(d(k, ev)), '/eventos/100?hijos=21', reason: k);
      }
      expect(pushRoute(d('trainings')), '/calendario');
      expect(
        pushRoute(d('report', {'player_id': '21', 'report_id': '7'})),
        '/reportes/21/7',
      );
      expect(pushRoute(d('link_invitation')), '/invitaciones');
      expect(pushRoute(d('test')), isNull);
      expect(pushRoute(d('injury', ev)), isNull);
      expect(pushRoute(d('otro')), '/avisos');
    });

    test('contexto y aviso de la bandeja', () {
      const data = {
        'kind': 'injury',
        'notification_id': '55',
        'organization_name': 'Colegio A',
        'child_name': 'Ana',
        'sport_code': 'soccer',
      };
      expect(pushContext(data), 'Colegio A · Ana · soccer');
      final n = notificationFromPush(data, title: 'Ana: lesión');
      expect(n.id, 55);
      expect(n.needsAck, isTrue);
      expect(n.title, 'Ana: lesión');
    });
  });

  testWidgets('registra el teléfono al entrar', (tester) async {
    final api = _api();
    await _pump(tester, api, FakePushService());
    final post = api.requests.firstWhere(
      (r) => r.method == 'POST' && r.path == 'me/devices',
    );
    expect(post.data, {'token': 'fcm-123', 'platform': 'android'});
  });

  testWidgets('App cerrada: el aviso tocado abre el partido', (tester) async {
    await _pump(
      tester,
      _api(),
      FakePushService(
        launch: const PushMessage(
          data: {
            'kind': 'callup',
            'notification_id': '9',
            'event_id': '100',
            'player_id': '21',
          },
        ),
      ),
    );
    expect(find.text('Partido'), findsWidgets);
    expect(find.text('Sub-12 vs Tigres'), findsWidgets);
  });

  testWidgets('aviso de alineación: abre el partido con «Titular»', (
    tester,
  ) async {
    await _pump(
      tester,
      _api(),
      FakePushService(
        launch: const PushMessage(
          title: 'Ana empieza de titular',
          data: {
            'kind': 'lineup',
            'notification_id': '12',
            'event_id': '100',
            'player_id': '21',
            'is_starter': 'true',
          },
        ),
      ),
    );
    expect(find.text('Alineación'), findsOneWidget);
    expect(find.text('Titular'), findsOneWidget);
  });

  testWidgets('aviso tocado de lesión: alerta y «Enterado» detiene la '
      'repetición', (tester) async {
    final api = _api();
    final push = FakePushService();
    await _pump(tester, api, push);
    push.openedCtrl.add(
      const PushMessage(
        title: 'Ana: lesión',
        body: 'El coach registró una lesión.',
        data: {
          'kind': 'injury',
          'notification_id': '55',
          'child_name': 'Ana',
          'player_id': '21',
          'note': 'Golpe en la rodilla',
        },
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('ANA SE LESIONÓ'), findsOneWidget);
    expect(find.text('Golpe en la rodilla'), findsOneWidget);

    final knob = find.byIcon(Icons.arrow_forward).last;
    await tester.ensureVisible(knob);
    await tester.pumpAndSettle();
    await tester.drag(knob, const Offset(900, 0));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(push.stopped, contains(55));
    expect(_count(api, 'POST', 'me/notifications/55/ack'), 1);
    expect(find.text('ANA SE LESIONÓ'), findsNothing);
  });

  testWidgets('aviso de prueba: no navega ni refresca', (tester) async {
    final api = _api();
    final push = FakePushService();
    await _pump(tester, api, push);
    push.openedCtrl.add(const PushMessage(data: {'kind': 'test'}));
    await tester.pumpAndSettle();
    expect(find.text('HOY JUEGA'), findsOneWidget);
  });

  testWidgets('gol en vivo con la App abierta: refresca bandeja y partidos', (
    tester,
  ) async {
    final api = _api();
    final push = FakePushService();
    await _pump(tester, api, push);
    final inbox = _count(api, 'GET', 'me/notifications');
    final events = _count(api, 'GET', 'app/events');
    push.receivedCtrl.add(
      const PushMessage(data: {'kind': 'live_score', 'event_id': '100'}),
    );
    await tester.pumpAndSettle();
    expect(_count(api, 'GET', 'me/notifications'), inbox + 1);
    expect(_count(api, 'GET', 'app/events'), greaterThan(events));
  });

  testWidgets('pantalla previa al permiso: «Ahora no» y «Activar avisos»', (
    tester,
  ) async {
    final push = FakePushService(askPermission: true);
    await _pump(tester, _api(), push);
    expect(find.text('ACTIVE LOS AVISOS'), findsOneWidget);
    await tester.tap(find.text('Activar avisos'));
    await tester.pumpAndSettle();
    expect(push.permissionRequests, 1);
    expect(find.text('ACTIVE LOS AVISOS'), findsNothing);
  });

  testWidgets('«Ahora no» no vuelve a preguntar', (tester) async {
    final push = FakePushService(askPermission: true);
    await _pump(tester, _api(), push);
    await tester.tap(find.text('Ahora no'));
    await tester.pumpAndSettle();
    expect(push.declines, 1);
    expect(find.text('ACTIVE LOS AVISOS'), findsNothing);
  });

  testWidgets('al cerrar sesión borra el teléfono antes que la sesión', (
    tester,
  ) async {
    final api = _api();
    await _pump(tester, api, FakePushService());
    await tester.tap(find.byTooltip('Opciones').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cerrar sesión'));
    await tester.pumpAndSettle();
    final paths = api.requests.map((r) => '${r.method} ${r.path}').toList();
    final del = paths.indexOf('DELETE me/devices');
    expect(del, isNot(-1));
    expect(api.requests[del].data, {'token': 'fcm-123'});
    final logout = paths.indexOf('POST auth/logout');
    if (logout != -1) expect(del, lessThan(logout));
  });
}
