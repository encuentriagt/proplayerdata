import 'dart:convert';

import 'package:app/features/achievements/presentation/achievements_section.dart';
import 'package:app/app.dart';
import 'package:app/features/calendar/data/event_models.dart';
import 'package:app/features/calendar/presentation/result_hero.dart';
import 'package:app/core/widgets/radar_chart.dart';
import 'package:app/features/notifications/data/notifications_repository.dart';
import 'package:app/features/sports/data/sport_models.dart';
import 'package:app/features/reports/data/reports_repository.dart';
import 'package:app/features/reports/presentation/reports_section.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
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

FakeApi _api({
  List<Map<String, dynamic>>? inbox,
  Map<String, dynamic>? live,
  int deleteStatus = 200,
}) => FakeApi((r) {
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
        'data': [
          {..._match(), 'live': ?live},
        ],
        'meta': {},
      });
    case ('GET', 'me/notifications'):
      return FakeResponse(200, {
        'data': inbox ?? _ackedInbox(),
        'meta': {'unread': 0},
      });
    case ('DELETE', 'me/notifications/2'):
      return FakeResponse(
        deleteStatus,
        deleteStatus == 200
            ? {'data': null}
            : apiError('server_error', 'Intente de nuevo.'),
      );
    case ('POST', 'me/notifications/read'):
    case ('POST', 'me/notifications/1/ack'):
      return const FakeResponse(200, {'data': null});
    case ('GET', 'app/children/21/reports'):
      return const FakeResponse(200, {
        'data': [
          {
            'id': 7,
            'type': 'weekly',
            'title': 'Reporte semanal',
            'period': {'start': '2026-11-16', 'end': '2026-11-22'},
            'team': {
              'id': 3,
              'name': 'Sub-12',
              'sport': {'id': 1, 'code': 'soccer', 'name': 'Soccer'},
            },
            'size': 1258291,
            'created_at': '2026-11-23T08:00:00-06:00',
            'url': 'https://archivos.example/r7.pdf?firma=1',
          },
        ],
      });
    case ('GET', 'app/children/21/achievements'):
      return const FakeResponse(200, {
        'data': [
          {
            'id': 1,
            'code': 'demo_inscrito',
            'title': 'Inscrito',
            'description': 'Forma parte de Sub-12.',
            'icon': 'badge',
            'awarded_at': '2026-11-02T09:00:00-06:00',
            'team': {'id': 5, 'name': 'Sub-12', 'sport_code': 'soccer'},
            'is_demo': true,
          },
        ],
      });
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

Future<void> _pump(WidgetTester tester, FakeApi api, {PdfLoader? pdf}) async {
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
        if (pdf != null) pdfLoaderProvider.overrideWithValue(pdf),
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

  test('no convocado: sale en el calendario pero no cuenta como que juega', () {
    final e = CalendarEvent.fromJson({
      ..._match(),
      'children': [
        {
          'child_id': 21,
          'first_name': 'Ana',
          'callup': {'status': 'not_called', 'response': null},
        },
        {
          'child_id': 22,
          'first_name': 'Luis',
          'callup': {'status': 'called', 'response': null},
        },
      ],
    });
    expect(e.calledChildren.map((c) => c.firstName), ['Luis']);
    expect(e.listedChildren.length, 2);
    final ana = e.children.first.callup!;
    expect(ana.isCalled, isFalse);
    expect(ana.statusLabel, 'No convocado');
  });

  test('marcador en vivo solo mientras no hay resultado final', () {
    final live = CalendarEvent.fromJson({
      ..._match(),
      'live': {'score_us': 2, 'score_them': 1, 'updated_at': todayAt(23)},
    });
    expect(live.isLive, isTrue);
    expect(live.live!.scoreUs, 2);
    final done = live.copyWith(scoreUs: 3, scoreThem: 1);
    expect(done.isLive, isFalse);
    expect(CalendarEvent.fromJson(_match()).isLive, isFalse);
  });

  test('periodo y tamaño del reporte', () {
    expect(periodLabel('2026-11-16', '2026-11-22'), '16–22 nov.');
    expect(periodLabel('2026-10-28', '2026-11-03'), '28 oct.–3 nov.');
    expect(periodLabel('2026-01-10', '2026-11-20'), 'ene.–nov. 2026');
    expect(sizeLabel(1258291), '1,2 MB');
    expect(sizeLabel(870000), '850 KB');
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
    await tester.scrollUntilVisible(
      find.text('MIS ATLETAS'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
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

  testWidgets('inicio: marcador en vivo notificado por el coach', (
    tester,
  ) async {
    await _pump(
      tester,
      _api(live: {'score_us': 2, 'score_them': 1, 'updated_at': todayAt(23)}),
    );
    expect(find.text('EN VIVO'), findsOneWidget);
    expect(find.text('2'), findsOneWidget);
    expect(find.text('1'), findsOneWidget);
    expect(find.text('Tigres'), findsOneWidget);
  });

  testWidgets('perfil: reporte PDF; si el enlace venció se pide de nuevo', (
    tester,
  ) async {
    final api = _api();
    final urls = <String>[];
    await _pump(
      tester,
      api,
      pdf: (url) async {
        urls.add(url);
        if (urls.length == 1) {
          throw DioException(
            requestOptions: RequestOptions(path: url),
            response: Response(
              requestOptions: RequestOptions(path: url),
              statusCode: 403,
            ),
          );
        }
        throw Exception('sin conexión');
      },
    );
    await tester.tap(find.text('Atletas').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ana López').first);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Reporte semanal'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('REPORTES DEL COACH'), findsOneWidget);
    expect(find.text('Semanal · 16–22 nov. · Sub-12 · 1,2 MB'), findsOneWidget);

    await tester.ensureVisible(find.text('Reporte semanal'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Reporte semanal'));
    await tester.pumpAndSettle();
    expect(urls.length, 2);
    expect(
      api.requests.where((r) => r.path == 'app/children/21/reports').length,
      greaterThanOrEqualTo(2),
    );
    expect(find.textContaining('No se pudo abrir el reporte'), findsOneWidget);
    // Solo se ve: no hay botones de descargar ni compartir.
    expect(find.byIcon(Icons.download), findsNothing);
    expect(find.byIcon(Icons.share), findsNothing);
  });

  testWidgets('avisos: se borran deslizando y piden confirmación', (
    tester,
  ) async {
    final api = _api();
    await _pump(tester, api);
    await tester.tap(find.text('Avisos').first);
    await tester.pumpAndSettle();
    final tile = find.text('Ana fue convocada');

    // Cancelar: el aviso se queda.
    await tester.drag(tile, const Offset(-600, 0));
    await tester.pumpAndSettle();
    expect(find.text('¿Borrar este aviso?'), findsOneWidget);
    await tester.tap(find.text('Cancelar'));
    await tester.pumpAndSettle();
    expect(tile, findsOneWidget);
    expect(api.requests.any((r) => r.method == 'DELETE'), isFalse);

    // Borrar: se va y llama a la API.
    await tester.drag(tile, const Offset(-600, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Borrar'));
    await tester.pumpAndSettle();
    expect(tile, findsNothing);
    expect(find.text('Aviso borrado'), findsOneWidget);
    expect(
      api.requests.any(
        (r) => r.method == 'DELETE' && r.path == 'me/notifications/2',
      ),
      isTrue,
    );
  });

  testWidgets('avisos: si no se puede borrar, el aviso vuelve', (tester) async {
    await _pump(tester, _api(deleteStatus: 500));
    await tester.tap(find.text('Avisos').first);
    await tester.pumpAndSettle();
    await tester.drag(find.text('Ana fue convocada'), const Offset(-600, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Borrar'));
    await tester.pumpAndSettle();
    expect(find.text('Ana fue convocada'), findsOneWidget);
    expect(find.textContaining('No se pudo borrar'), findsOneWidget);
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

  testWidgets('perfil: logros como medallas', (tester) async {
    await _pump(tester, _api());
    await tester.tap(find.text('Atletas').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ana López').first);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Inscrito'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('LOGROS'), findsOneWidget);
    expect(find.text('Forma parte de Sub-12.'), findsOneWidget);
    expect(find.text('Demo'), findsOneWidget);
    expect(find.byIcon(Icons.verified), findsOneWidget);

    await tester.ensureVisible(find.byType(AchievementBadge));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(AchievementBadge));
    await tester.pumpAndSettle();
    expect(find.text('INSCRITO'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byType(BottomSheet),
        matching: find.textContaining('Sub-12 · '),
      ),
      findsOneWidget,
    );
  });

  testWidgets('avisos: tarjeta en vivo con su color y abre el partido', (
    tester,
  ) async {
    final api = _api(
      inbox: [
        ..._ackedInbox(),
        {
          'id': 3,
          'kind': 'live_card',
          'title': 'Ana recibió tarjeta amarilla (min. 23)',
          'body': 'Los Pinos vs Tigres',
          'data': {
            'event_id': '100',
            'player_id': '21',
            'child_name': 'Ana',
            'card': 'yellow',
            'minute': '23',
          },
          'read': true,
          'created_at': todayAt(12),
        },
      ],
    );
    await _pump(tester, api);
    await tester.tap(find.text('Avisos').first);
    await tester.pumpAndSettle();
    final yellow = find.byWidgetPredicate(
      (w) =>
          w is Container &&
          w.decoration is BoxDecoration &&
          (w.decoration! as BoxDecoration).color == const Color(0xFFFFC928),
    );
    expect(yellow, findsOneWidget);
    await tester.tap(find.text('Ana recibió tarjeta amarilla (min. 23)'));
    await tester.pumpAndSettle();
    expect(
      api.requests.any((r) => r.path == 'app/children/21/events/100'),
      isTrue,
    );
  });

  testWidgets('avisos: la ficha corregida no se descarta y abre datos nuevos', (
    tester,
  ) async {
    Map<String, dynamic> result(int id, String title, {bool fixed = false}) => {
      'id': id,
      'kind': 'match_result',
      'title': title,
      'body': 'Los Pinos vs Tigres',
      'data': {
        'event_id': '100',
        'player_id': '21',
        'child_name': 'Ana',
        if (fixed) 'corrected': 'true',
      },
      'read': true,
      'created_at': todayAt(fixed ? 13 : 12),
    };
    final api = _api(
      inbox: [
        ..._ackedInbox(),
        result(4, 'Ganaron 2 a 1'),
        result(5, 'Ficha corregida: ganaron 3 a 1', fixed: true),
      ],
    );
    await _pump(tester, api);
    await tester.tap(find.text('Avisos').first);
    await tester.pumpAndSettle();
    // Dos avisos del mismo partido: los dos en la bandeja.
    expect(find.text('Ganaron 2 a 1'), findsOneWidget);
    expect(find.text('Ficha corregida: ganaron 3 a 1'), findsOneWidget);

    int detailCalls() => api.requests
        .where((r) => r.path == 'app/children/21/events/100')
        .length;
    await tester.tap(find.text('Ganaron 2 a 1'));
    await tester.pumpAndSettle();
    final first = detailCalls();
    expect(first, greaterThan(0));
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ficha corregida: ganaron 3 a 1'));
    await tester.pumpAndSettle();
    expect(detailCalls(), greaterThan(first));
  });

  testWidgets('avisos: «Se programaron entrenos» abre el calendario', (
    tester,
  ) async {
    await _pump(
      tester,
      _api(
        inbox: [
          ..._ackedInbox(),
          {
            'id': 6,
            'kind': 'trainings',
            'title': 'Se programaron 30 entrenos de Sub-12',
            'body': 'Lunes y jueves, 3:00 p. m., del 1 al 31 de marzo.',
            'data': {'series_id': 'abc', 'count': '30'},
            'read': true,
            'created_at': todayAt(12),
          },
        ],
      ),
    );
    await tester.tap(find.text('Avisos').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Se programaron 30 entrenos de Sub-12'));
    await tester.pumpAndSettle();
    final router = GoRouter.of(tester.element(find.byType(Scaffold).last));
    expect(router.state.uri.path, '/calendario');
  });
}
