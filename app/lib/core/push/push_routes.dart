import '../../features/notifications/data/notifications_repository.dart';

/// Datos de un push (todo texto) como aviso de la bandeja.
AppNotification notificationFromPush(
  Map<String, String> data, {
  String? title,
  String? body,
}) => AppNotification.fromJson({
  'id': int.tryParse(data['notification_id'] ?? '') ?? 0,
  'kind': data['kind'] ?? '',
  'title': title ?? data['title'] ?? '',
  'body': body ?? data['body'],
  'data': data,
});

/// A dónde lleva tocar un aviso, según `kind` (docs/agentes/APP.md §6).
/// null: no navega (`test`) o se maneja aparte (`injury` abre la alerta).
String? pushRoute(Map<String, String> data) {
  final kind = data['kind'] ?? '';
  final event = data['event_id'];
  final child = data['player_id'];
  switch (kind) {
    case 'test':
    case 'injury':
      return null;
    case 'callup':
    case 'event_changed':
    case 'event_cancelled':
    case 'attendance':
    case 'match_result':
    case 'live_score':
    case 'lineup':
    case 'substitution':
    case 'live_card':
    case 'player_rating':
    case 'not_called':
    case 'callup_correction':
      if (event == null || event.isEmpty) return '/avisos';
      return child == null || child.isEmpty
          ? '/eventos/$event'
          : '/eventos/$event?hijos=$child';
    case 'trainings':
      return '/calendario';
    case 'report':
      final report = data['report_id'];
      if (child == null || report == null) return '/avisos';
      return '/reportes/$child/$report';
    case 'link_invitation':
      return '/invitaciones';
    default:
      return '/avisos';
  }
}

/// «Colegio A · Ana · Soccer» (se omite lo que no venga).
String pushContext(Map<String, String> data) => [
  data['organization_name'],
  data['child_name'],
  data['sport_code'],
].whereType<String>().where((s) => s.isNotEmpty).join(' · ');
