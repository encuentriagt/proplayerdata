import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/brand_colors.dart';
import 'push_routes.dart';
import 'push_service.dart';

/// Canal de los avisos normales (convocatorias, resultados, goles…).
const _general = AndroidNotificationChannel(
  'general',
  'Avisos',
  description:
      'Convocatorias, cambios de horario, goles, resultados y reportes',
  importance: Importance.high,
);

/// Canal urgente: lesión. Sonido propio y suena aunque el teléfono esté en
/// volumen de avisos bajo (usa el volumen de alarma).
final _emergencias = AndroidNotificationChannel(
  'emergencias',
  'Emergencias (lesiones)',
  description: 'Se repite cada minuto hasta que marque «Enterado»',
  importance: Importance.max,
  sound: const RawResourceAndroidNotificationSound('emergencia'),
  vibrationPattern: Int64List.fromList([0, 600, 300, 600, 300, 900]),
  audioAttributesUsage: AudioAttributesUsage.alarm,
);

const _icon = 'ic_stat_ppd';
const _askedKey = 'ppd.push_asked';

NotificationDetails _details(Map<String, String> data) {
  final injury = data['kind'] == 'injury';
  final context = pushContext(data);
  final android = injury
      ? AndroidNotificationDetails(
          _emergencias.id,
          _emergencias.name,
          channelDescription: _emergencias.description,
          importance: Importance.max,
          priority: Priority.max,
          sound: _emergencias.sound,
          vibrationPattern: _emergencias.vibrationPattern,
          audioAttributesUsage: AudioAttributesUsage.alarm,
          category: AndroidNotificationCategory.alarm,
          fullScreenIntent: true,
          icon: _icon,
          color: PpdColors.error,
          subText: context.isEmpty ? null : context,
        )
      : AndroidNotificationDetails(
          _general.id,
          _general.name,
          channelDescription: _general.description,
          importance: Importance.high,
          priority: Priority.high,
          icon: _icon,
          color: PpdColors.gold,
          subText: context.isEmpty ? null : context,
        );
  return NotificationDetails(android: android);
}

/// Id del aviso local: el de la bandeja (así «Enterado» lo cancela).
int _localId(Map<String, String> data) =>
    (int.tryParse(data['notification_id'] ?? '') ??
        DateTime.now().millisecondsSinceEpoch) &
    0x7fffffff;

Map<String, String> _text(Map<String, dynamic> data) => {
  for (final e in data.entries)
    if (e.value != null) e.key: '${e.value}',
};

Future<void> _initLocal(
  FlutterLocalNotificationsPlugin local, {
  DidReceiveNotificationResponseCallback? onTap,
}) async {
  await local.initialize(
    settings: const InitializationSettings(
      android: AndroidInitializationSettings(_icon),
      iOS: DarwinInitializationSettings(
        requestAlertPermission: false,
        requestBadgePermission: false,
        requestSoundPermission: false,
      ),
    ),
    onDidReceiveNotificationResponse: onTap,
  );
  final android = local
      .resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin
      >();
  await android?.createNotificationChannel(_general);
  await android?.createNotificationChannel(_emergencias);
}

/// Repite la alerta de lesión cada minuto hasta «Enterado».
Future<void> _repeatInjury(
  FlutterLocalNotificationsPlugin local,
  Map<String, String> data,
  String? title,
  String? body,
) => local.periodicallyShow(
  id: _localId(data),
  title: title ?? data['title'] ?? 'Alerta de lesión',
  body: body ?? data['body'],
  repeatInterval: RepeatInterval.everyMinute,
  notificationDetails: _details(data),
  // Sin permiso de alarmas exactas (Google Play lo limita): Android puede
  // atrasar un poco la repetición si el teléfono está en reposo.
  androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
  payload: jsonEncode(data),
);

/// Aviso con la App cerrada o en segundo plano: el sistema ya lo pintó;
/// aquí solo se programa la repetición de la lesión.
@pragma('vm:entry-point')
Future<void> firebaseBackgroundHandler(RemoteMessage message) async {
  final data = _text(message.data);
  if (data['kind'] != 'injury') return;
  await Firebase.initializeApp();
  final local = FlutterLocalNotificationsPlugin();
  await _initLocal(local);
  await _repeatInjury(
    local,
    data,
    message.notification?.title,
    message.notification?.body,
  );
}

/// Avisos push con Firebase Cloud Messaging + avisos locales.
class FirebasePushService implements PushService {
  FirebasePushService._();

  final _messaging = FirebaseMessaging.instance;
  final _local = FlutterLocalNotificationsPlugin();
  final _storage = const FlutterSecureStorage();
  final _received = StreamController<PushMessage>.broadcast();
  final _opened = StreamController<PushMessage>.broadcast();

  /// Avisos ya mostrados (el servidor puede reintentar el envío).
  final _seen = <String>{};
  final _tokens = StreamController<String>.broadcast();
  PushMessage? _pendingOpen;
  String? _token;

  /// Inicia Firebase. Si no está configurado en este teléfono (p. ej. iOS
  /// todavía), devuelve null y la App sigue sin push.
  static Future<FirebasePushService?> start() async {
    try {
      await Firebase.initializeApp();
    } catch (e) {
      debugPrint('Push: Firebase no disponible ($e)');
      return null;
    }
    FirebaseMessaging.onBackgroundMessage(firebaseBackgroundHandler);
    final service = FirebasePushService._();
    await service._init();
    return service;
  }

  Future<void> _init() async {
    await _initLocal(
      _local,
      onTap: (response) {
        final raw = response.payload;
        if (raw == null) return;
        _emitOpen(_fromPayload(raw));
      },
    );
    // Token del teléfono: llega al registrarse y cada vez que FCM lo renueva.
    _messaging.onRegistered.listen((t) {
      _token = t;
      _tokens.add(t);
    });
    unawaited(
      _messaging.register().catchError((Object e) async {
        debugPrint('Push: no se pudo registrar ($e)');
        // Respaldo: la forma anterior de pedir el token.
        try {
          // ignore: deprecated_member_use
          final t = await _messaging.getToken();
          if (t != null) {
            _token = t;
            _tokens.add(t);
          }
        } catch (e) {
          debugPrint('Push: tampoco con getToken ($e)');
        }
      }),
    );
    // En primer plano FCM no pinta el aviso: lo pinta la App.
    FirebaseMessaging.onMessage.listen(_onForeground);
    FirebaseMessaging.onMessageOpenedApp.listen(
      (m) => _emitOpen(_fromRemote(m)),
    );
    final initial = await _messaging.getInitialMessage();
    if (initial != null) {
      _pendingOpen = _fromRemote(initial);
    } else {
      final launch = await _local.getNotificationAppLaunchDetails();
      final payload = launch?.notificationResponse?.payload;
      if (launch?.didNotificationLaunchApp == true && payload != null) {
        _pendingOpen = _fromPayload(payload);
      }
    }
  }

  PushMessage _fromRemote(RemoteMessage m) => PushMessage(
    data: _text(m.data),
    title: m.notification?.title,
    body: m.notification?.body,
  );

  PushMessage _fromPayload(String raw) {
    final data = _text(jsonDecode(raw) as Map<String, dynamic>);
    return PushMessage(data: data, title: data['title'], body: data['body']);
  }

  void _emitOpen(PushMessage m) {
    if (_opened.hasListener) {
      _opened.add(m);
    } else {
      _pendingOpen = m;
    }
  }

  Future<void> _onForeground(RemoteMessage remote) async {
    final m = _fromRemote(remote);
    final key = m.data['notification_id'] ?? remote.messageId;
    if (key != null && !_seen.add(key)) return;
    // Título y texto van en el payload para poder abrir el aviso después.
    final data = {...m.data, 'title': ?m.title, 'body': ?m.body};
    if (m.kind == 'injury') {
      await _local.show(
        id: _localId(data),
        title: m.title,
        body: m.body,
        notificationDetails: _details(data),
        payload: jsonEncode(data),
      );
      await _repeatInjury(_local, data, m.title, m.body);
    } else {
      await _local.show(
        id: _localId(data),
        title: m.title,
        body: m.body,
        notificationDetails: _details(data),
        payload: jsonEncode(data),
      );
    }
    // `test` solo se muestra: no va a la bandeja ni navega.
    if (m.kind != 'test') _received.add(m);
  }

  @override
  bool get repeatsInjuries => true;

  @override
  Stream<PushMessage> get received => _received.stream;

  @override
  Stream<PushMessage> get opened => _opened.stream;

  @override
  Future<PushMessage?> takeLaunchMessage() async {
    final m = _pendingOpen;
    _pendingOpen = null;
    return m;
  }

  @override
  Future<String?> token() async {
    if (_token != null) return _token;
    try {
      return await _tokens.stream.first.timeout(const Duration(seconds: 20));
    } catch (e) {
      debugPrint('Push: sin token ($e)');
      return null;
    }
  }

  @override
  Stream<String> get tokenRefresh => _tokens.stream;

  @override
  Future<bool> shouldAskPermission() async {
    final settings = await _messaging.getNotificationSettings();
    if (settings.authorizationStatus == AuthorizationStatus.authorized) {
      return false;
    }
    return await _storage.read(key: _askedKey) == null;
  }

  @override
  Future<bool> requestPermission() async {
    await _storage.write(key: _askedKey, value: '1');
    final settings = await _messaging.requestPermission();
    return settings.authorizationStatus == AuthorizationStatus.authorized;
  }

  @override
  Future<void> declinePermission() =>
      _storage.write(key: _askedKey, value: '1');

  @override
  Future<void> stopInjuryRepeat(int notificationId) =>
      _local.cancel(id: notificationId & 0x7fffffff);
}
