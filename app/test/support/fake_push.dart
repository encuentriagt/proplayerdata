import 'dart:async';

import 'package:app/core/push/push_service.dart';
import 'package:flutter_riverpod/misc.dart';

/// Push simulado: las pruebas mandan avisos y toques a mano.
class FakePushService implements PushService {
  FakePushService({this.askPermission = false, this.launch});

  bool askPermission;
  PushMessage? launch;
  final receivedCtrl = StreamController<PushMessage>.broadcast();
  final openedCtrl = StreamController<PushMessage>.broadcast();
  final tokenCtrl = StreamController<String>.broadcast();
  final stopped = <int>[];
  int permissionRequests = 0;
  int declines = 0;

  @override
  bool get repeatsInjuries => true;
  @override
  Stream<PushMessage> get received => receivedCtrl.stream;
  @override
  Stream<PushMessage> get opened => openedCtrl.stream;
  @override
  Future<PushMessage?> takeLaunchMessage() async {
    final m = launch;
    launch = null;
    return m;
  }

  @override
  Future<String?> token() async => 'fcm-123';
  @override
  Stream<String> get tokenRefresh => tokenCtrl.stream;
  @override
  Future<bool> shouldAskPermission() async => askPermission;
  @override
  Future<bool> requestPermission() async {
    permissionRequests++;
    askPermission = false;
    return true;
  }

  @override
  Future<void> declinePermission() async {
    declines++;
    askPermission = false;
  }

  @override
  Future<void> stopInjuryRepeat(int notificationId) async =>
      stopped.add(notificationId);

  Override get providerOverride => pushServiceProvider.overrideWithValue(this);
}
