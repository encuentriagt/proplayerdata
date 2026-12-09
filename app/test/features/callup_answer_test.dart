import 'dart:convert';

import 'package:app/app.dart';
import 'package:app/core/push/push_service.dart';
import 'package:app/core/widgets/radar_chart.dart';
import 'package:app/features/calendar/report/match_report_screen.dart';
import 'package:app/features/calendar/share/share_targets.dart';

import 'dart:typed_data';

import 'package:app/features/calendar/presentation/stat_icon.dart';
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
Map<String, dynamic> _match({
  String status = 'called',
  String? response,
  String? to,
  String? from,
}) => {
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
  'callup': {
    'status': status,
    'response': response,
    'transport_to': to,
    'transport_from': from,
  },
  'children': [
    {
      'child_id': 21,
      'first_name': 'Ana',
      'callup': {'status': status, 'response': null},
    },
  ],
};

FakeApi _api({
  String status = 'called',
  int answerStatus = 200,
  String? response,
  String? to,
  String? from,
  Map<String, dynamic> detailExtra = const {},
}) => FakeApi((r) {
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
      return FakeResponse(200, {
        'data': {
          ..._match(status: status, response: response, to: to, from: from),
          ...detailExtra,
        },
      });
    case ('POST', 'app/children/21/events/100/callup-response'):
      return FakeResponse(
        answerStatus,
        answerStatus == 200
            ? {'data': null}
            : apiError('event_closed', 'El partido ya está cerrado.'),
      );
    case ('GET', 'app/events'):
      return FakeResponse(200, {
        'data': [
          _match(status: status, response: response, to: to, from: from),
        ],
        'meta': {},
      });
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
Future<void> _openMatch(
  WidgetTester tester,
  FakeApi api, {
  bool home = false,
  ReportSharer? sharer,
  ShareTargets? targets,
}) async {
  FlutterSecureStorage.setMockInitialValues({
    'ppd.token': 'tok',
    'ppd.profile': jsonEncode(profileJson()),
  });
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        api.providerOverride,
        FakePushService(
          launch: home
              ? null
              : const PushMessage(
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
        if (sharer != null) reportSharerProvider.overrideWithValue(sharer),
        if (targets != null) shareTargetsProvider.overrideWithValue(targets),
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

  Finder button(String text) => find.widgetWithText(FilledButton, text);
  const enviar = 'Enviar respuesta';
  const rectificar = 'Enviar rectificación';
  bool enabled(WidgetTester t, Finder f) =>
      t.widget<FilledButton>(f).onPressed != null;

  testWidgets('arma la respuesta y la envía con un solo botón', (tester) async {
    final api = _api();
    await _openMatch(tester, api);
    expect(find.text('¿Ana asiste al partido?'), findsOneWidget);
    expect(find.text('¿Cómo va al partido?'), findsNothing);
    expect(enabled(tester, button(enviar)), isFalse);

    // Elegir no envía nada todavía.
    await _tap(tester, find.bySemanticsLabel('Asiste'));
    expect(find.text('¿Cómo va al partido?'), findsOneWidget);
    expect(find.text('¿Cómo regresa?'), findsOneWidget);
    await _tap(tester, find.bySemanticsLabel('Bus').first);
    expect(enabled(tester, button(enviar)), isFalse); // falta el regreso
    await _tap(tester, find.bySemanticsLabel('Otro').last);
    expect(find.text('¿Cuál?'), findsOneWidget);
    expect(enabled(tester, button(enviar)), isFalse); // falta escribir cuál
    await tester.enterText(find.byType(TextField), 'Moto');
    await tester.pump();
    expect(_answers(api), isEmpty);

    await _tap(tester, button(enviar));
    expect(_answers(api), [
      {
        'response': 'confirmed',
        'transport_to': 'bus',
        'transport_from': 'other',
        'transport_from_other': 'Moto',
      },
    ]);
    expect(find.text('Respuesta enviada al coach y al colegio'), findsWidgets);

    // Un cambio después de enviar se informa como rectificación.
    await _tap(tester, find.bySemanticsLabel('No asiste'));
    expect(find.text('¿Cómo va al partido?'), findsNothing);
    expect(button(rectificar), findsOneWidget);
    await _tap(tester, button(rectificar));
    expect(_answers(api).last, {'response': 'declined'});
    expect(
      find.text('Rectificación enviada al coach y al colegio'),
      findsOneWidget,
    );
  });

  testWidgets('«Asiste» sin transporte no cuenta como enviada', (tester) async {
    await _openMatch(tester, _api(response: 'confirmed'));
    expect(find.text('Respuesta enviada al coach y al colegio'), findsNothing);
    expect(button(enviar), findsOneWidget);
    expect(button(rectificar), findsNothing);
  });

  testWidgets('respuesta completa ya enviada: franja verde', (tester) async {
    await _openMatch(
      tester,
      _api(response: 'confirmed', to: 'bus', from: 'car'),
    );
    expect(
      find.text('Respuesta enviada al coach y al colegio'),
      findsOneWidget,
    );
    expect(button(enviar), findsNothing);
  });

  testWidgets('si el partido ya cerró, no queda como enviada', (tester) async {
    final api = _api(answerStatus: 422);
    await _openMatch(tester, api);
    await _tap(tester, find.bySemanticsLabel('No asiste'));
    await _tap(tester, button(enviar));
    expect(find.text('El partido ya está cerrado.'), findsOneWidget);
    expect(button(enviar), findsOneWidget);
  });

  testWidgets('inicio: la convocatoria se responde ahí y desaparece', (
    tester,
  ) async {
    final api = _api();
    await _openMatch(tester, api, home: true);
    final title = find.text('CONVOCATORIAS');
    await tester.scrollUntilVisible(
      title,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('1 por responder'), findsOneWidget);
    expect(find.text('¿Ana asiste al partido?'), findsOneWidget);

    await _tap(tester, find.bySemanticsLabel('No asiste'));
    await _tap(tester, button(enviar));
    expect(_answers(api), [
      {'response': 'declined'},
    ]);
    expect(title, findsNothing);
    expect(find.text('¿Ana asiste al partido?'), findsNothing);
  });

  testWidgets('no convocado: no pregunta si asiste', (tester) async {
    await _openMatch(tester, _api(status: 'not_called'));
    expect(find.text('No convocado'), findsOneWidget);
    expect(find.text('¿Ana asiste al partido?'), findsNothing);
  });

  testWidgets('partido finalizado: sin pregunta; evaluación, íconos y minuto '
      'a minuto', (tester) async {
    await _openMatch(
      tester,
      _api(
        detailExtra: {
          'status': 'finished',
          'score_us': 2,
          'score_them': 1,
          'attendance': {'status': 'present'},
          'child_stats': [
            {'code': 'yellow_card', 'name': 'Tarjeta amarilla', 'value': 1},
            {'code': 'goal', 'name': 'Gol', 'value': 2},
          ],
          'child_timeline': [
            {'type': 'stat', 'stat_code': 'goal', 'stat_name': 'Gol'},
            {
              'type': 'stat',
              'minute': 23,
              'stat_code': 'yellow_card',
              'stat_name': 'Tarjeta amarilla',
            },
          ],
          'rating': {
            'technique': 8,
            'tactics': 9,
            'physical': null,
            'psychological': 7,
            'socio_affective': 6,
          },
        },
      ),
    );
    expect(find.text('¿Ana asiste al partido?'), findsNothing);
    expect(button(enviar), findsNothing);

    await tester.scrollUntilVisible(
      find.text("23'"),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    final pills = tester.widgetList<StatPill>(find.byType(StatPill));
    expect(
      [for (final p in pills) '${p.value} ${p.name}'],
      ['1 Tarjeta amarilla', '2 Gol'],
    );
    expect(
      find.byWidgetPredicate((w) => w is StatIcon && w.code == 'yellow_card'),
      findsNWidgets(2),
    );
    // Con minuto primero; sin minuto, al final y sin raya.
    expect(find.text("23'"), findsOneWidget);
    // El minuto a minuto no pone raya: el único «—» es la barra sin valor.
    expect(find.text('—').evaluate().length, lessThanOrEqualTo(1));
    final minute = tester.getTopLeft(find.text("23'")).dy;
    final noMinute = tester.getTopLeft(find.text('Gol').last).dy;
    expect(minute < noMinute, isTrue);

    await tester.scrollUntilVisible(
      find.byType(RadarChart),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('EVALUACIÓN DEL PARTIDO'), findsOneWidget);
    expect(find.text('1 a 10'), findsOneWidget);
    // Barras: nombre y valor; sin valor, «—».
    expect(find.text('Socioafectivo'), findsOneWidget);
    expect(find.text('—'), findsOneWidget);
    expect(
      find.bySemanticsLabel(
        RegExp(
          'Evaluación del partido: Técnico 8, Táctico 9, Físico sin valor',
        ),
      ),
      findsOneWidget,
    );
  });

  testWidgets('sin evaluación no se muestra la sección', (tester) async {
    await _openMatch(tester, _api());
    expect(find.text('EVALUACIÓN DEL PARTIDO'), findsNothing);
  });

  testWidgets('partido con ficha: descarga el informe PDF', (tester) async {
    final shared = <(int, String)>[];
    final api = _api(
      detailExtra: {
        'status': 'finished',
        'score_us': 2,
        'score_them': 1,
        'attendance': {'status': 'present'},
        'child_played': {'is_starter': true, 'minutes_played': 60},
        'child_stats': [
          {'code': 'goal', 'name': 'Gol', 'value': 2},
        ],
      },
    );
    await _openMatch(
      tester,
      api,
      sharer: (bytes, name) async => shared.add((bytes.length, name)),
    );
    final button = find.text('DESCARGAR INFORME');
    await tester.scrollUntilVisible(
      button,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    final before = api.requests
        .where((r) => r.path == 'app/children/21/events/100')
        .length;
    await tester.ensureVisible(button);
    await tester.pumpAndSettle();
    await tester.tap(button);
    // Armar el PDF es trabajo real (fuentes y dibujo), fuera del reloj falso:
    // se alterna el reloj real con el de la prueba hasta que esté listo.
    for (var i = 0; i < 20; i++) {
      await tester.pump(const Duration(milliseconds: 50));
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 200)),
      );
      if (find.text('Guardar o compartir PDF').evaluate().isNotEmpty) break;
    }
    await tester.pump();
    expect(find.text('Informe del partido'), findsOneWidget);
    // Pide los datos de nuevo al servidor antes de armarlo.
    expect(
      api.requests.where((r) => r.path == 'app/children/21/events/100').length,
      greaterThan(before),
    );
    await tester.tap(find.text('Guardar o compartir PDF'));
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 200)),
    );
    await tester.pumpAndSettle();
    expect(shared, hasLength(1));
    expect(shared.single.$1, greaterThan(1000));
    expect(shared.single.$2, startsWith('Informe Ana vs Tigres'));
  });

  testWidgets('sin ficha no se ofrece el informe', (tester) async {
    await _openMatch(tester, _api());
    expect(find.text('DESCARGAR INFORME'), findsNothing);
  });

  testWidgets('partido con resultado: botón animado y hoja para compartir', (
    tester,
  ) async {
    final targets = _FakeTargets();
    await _openMatch(
      tester,
      _api(
        detailExtra: {
          'status': 'finished',
          'score_us': 2,
          'score_them': 1,
          'attendance': {'status': 'present'},
          'child_played': {'is_starter': true, 'minutes_played': 40},
          'child_stats': [
            {'code': 'goal', 'name': 'Gol', 'value': 2},
          ],
        },
      ),
      targets: targets,
    );
    // Justo debajo del marcador, con la línea según lo que hizo.
    expect(find.text('COMPARTIR RESULTADO'), findsOneWidget);
    expect(find.text('Que todos vean los 2 goles de Ana'), findsOneWidget);
    await tester.tap(find.text('COMPARTIR RESULTADO'));
    await tester.pumpAndSettle();
    expect(find.text('EL PARTIDO DE ANA'), findsOneWidget);
    expect(find.text('Historia 9:16'), findsOneWidget);
    await tester.tap(find.text('Publicación 4:5'));
    await tester.pumpAndSettle();

    Future<void> waitFor(bool Function() done) async {
      for (var i = 0; i < 20 && !done(); i++) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 100)),
        );
        await tester.pump(const Duration(milliseconds: 50));
      }
    }

    await tester.tap(find.bySemanticsLabel('Compartir en WhatsApp'));
    await waitFor(() => targets.shared.isNotEmpty);
    expect(targets.shared.single.$2, 'ProPlayer Ana vs Tigres.png');
    expect(targets.shared.single.$3, ShareTarget.whatsapp);
    expect(targets.shared.single.$1, greaterThan(1000));

    await tester.ensureVisible(find.text('Guardar imagen'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Guardar imagen'));
    await waitFor(() => targets.saved.isNotEmpty);
    expect(targets.saved, hasLength(1));
    await tester.pump();
    expect(find.text('Imagen guardada en la galería'), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));
  });
}

class _FakeTargets implements ShareTargets {
  final shared = <(int, String, ShareTarget)>[];
  final saved = <String>[];

  @override
  Future<void> share(Uint8List png, String name, ShareTarget target) async =>
      shared.add((png.length, name, target));

  @override
  Future<bool> save(Uint8List png, String name) async {
    saved.add(name);
    return true;
  }
}
