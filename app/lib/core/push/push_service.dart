import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Un aviso push: título, texto y `data` (todo texto).
class PushMessage {
  const PushMessage({required this.data, this.title, this.body});

  final Map<String, String> data;
  final String? title;
  final String? body;

  String get kind => data['kind'] ?? '';
  int? get notificationId => int.tryParse(data['notification_id'] ?? '');
}

/// Avisos push del teléfono. En la App real es Firebase
/// ([FirebasePushService]); en las pruebas y donde no hay Firebase, no hace
/// nada.
abstract class PushService {
  /// Si el teléfono repite la alerta de lesión con avisos programados (si
  /// no, la pantalla de alerta vibra por su cuenta).
  bool get repeatsInjuries;

  /// Avisos que llegan con la App abierta (ya pintados en el teléfono).
  Stream<PushMessage> get received;

  /// Avisos que el padre tocó (App en segundo plano o aviso local).
  Stream<PushMessage> get opened;

  /// El aviso con el que se abrió la App cerrada (una sola vez).
  Future<PushMessage?> takeLaunchMessage();

  /// Token del teléfono para `POST /me/devices`.
  Future<String?> token();
  Stream<String> get tokenRefresh;

  /// Si hay que mostrar la pantalla previa al permiso.
  Future<bool> shouldAskPermission();

  /// Pide el permiso de avisos. Devuelve si quedó concedido.
  Future<bool> requestPermission();

  /// «Ahora no»: no volver a mostrar la pantalla previa.
  Future<void> declinePermission();

  /// Deja de repetir la alerta de esta lesión (tras «Enterado»).
  Future<void> stopInjuryRepeat(int notificationId);
}

class NoPushService implements PushService {
  const NoPushService();

  @override
  bool get repeatsInjuries => false;

  @override
  Stream<PushMessage> get received => const Stream.empty();
  @override
  Stream<PushMessage> get opened => const Stream.empty();
  @override
  Future<PushMessage?> takeLaunchMessage() async => null;
  @override
  Future<String?> token() async => null;
  @override
  Stream<String> get tokenRefresh => const Stream.empty();
  @override
  Future<bool> shouldAskPermission() async => false;
  @override
  Future<bool> requestPermission() async => false;
  @override
  Future<void> declinePermission() async {}
  @override
  Future<void> stopInjuryRepeat(int notificationId) async {}
}

/// Se reemplaza en `main.dart` por Firebase.
final pushServiceProvider = Provider<PushService>((_) => const NoPushService());
