import 'package:freezed_annotation/freezed_annotation.dart';

import '../../../core/time/guatemala_time.dart';
import '../../children/data/children_models.dart';

part 'event_models.freezed.dart';
part 'event_models.g.dart';

String? _asText(Object? value) => value?.toString();

/// Medio para ir o regresar del partido: bus, carro u otro (escrito).
String transportLabel(String? mode, [String? other]) => switch (mode) {
  'bus' => 'Bus',
  'car' => 'Carro',
  'other' => (other?.trim().isNotEmpty ?? false) ? other!.trim() : 'Otro',
  _ => 'Sin indicar',
};

/// Convocatoria de un hijo: `status` called|reserve|not_called, `response`
/// del padre (confirmed|declined) y, si asiste, el transporte.
@freezed
abstract class Callup with _$Callup {
  const Callup._();

  const factory Callup({
    required String status,
    String? response,

    /// Cómo va y cómo regresa del partido: `bus`, `car` u `other` (solo si
    /// asiste). Con `other`, el medio escrito por el padre.
    String? transportTo,
    String? transportFrom,
    String? transportToOther,
    String? transportFromOther,
  }) = _Callup;

  factory Callup.fromJson(Map<String, dynamic> json) => _$CallupFromJson(json);

  /// `called`, `reserve` o `not_called` (el coach avisó que no va).
  bool get isCalled => status != 'not_called';

  String get statusLabel => switch (status) {
    'reserve' => 'Reserva',
    'not_called' => 'No convocado',
    _ => 'Convocado',
  };

  String get responseLabel => switch (response) {
    'confirmed' => 'Asistencia confirmada',
    'declined' => 'No asistirá',
    _ => 'Sin respuesta',
  };
}

/// Un hijo dentro de un evento del calendario unificado.
@freezed
abstract class EventChild with _$EventChild {
  const factory EventChild({
    required int childId,
    required String firstName,
    Callup? callup,
  }) = _EventChild;

  factory EventChild.fromJson(Map<String, dynamic> json) =>
      _$EventChildFromJson(json);
}

@freezed
abstract class EventOrganization with _$EventOrganization {
  const factory EventOrganization({required int id, required String name}) =
      _EventOrganization;

  factory EventOrganization.fromJson(Map<String, dynamic> json) =>
      _$EventOrganizationFromJson(json);
}

/// Marcador en vivo: lo publica el coach con «Notificar» durante el
/// partido. Solo goles; no hay minuto.
@freezed
abstract class LiveScore with _$LiveScore {
  const factory LiveScore({
    @Default(0) int scoreUs,
    @Default(0) int scoreThem,
    String? updatedAt,
  }) = _LiveScore;

  factory LiveScore.fromJson(Map<String, dynamic> json) =>
      _$LiveScoreFromJson(json);
}

/// Evento publicado (partido, entreno u otro).
@freezed
abstract class CalendarEvent with _$CalendarEvent {
  const CalendarEvent._();

  const factory CalendarEvent({
    required int id,

    /// null en entrenos sin equipo (API v1.41): ver [audienceName].
    int? teamId,
    String? teamName,

    /// Entrenos sin equipo: `all` o `no_team`.
    String? audience,

    /// «Todos los jugadores» / «Sin equipo»; va donde va el equipo.
    String? audienceName,
    required String type,
    String? title,
    String? displayTitle,
    String? startsAt,
    String? endsAt,
    String? location,
    String? opponentName,
    String? homeAway,
    @Default('scheduled') String status,
    int? scoreUs,
    int? scoreThem,
    String? resultPublishedAt,
    @JsonKey(fromJson: _asText) String? seriesId,
    NamedRef? team,
    Sport? sport,
    EventOrganization? organization,
    @Default(<EventChild>[]) List<EventChild> children,

    /// null antes del primer «Notificar» o cuando ya hay resultado final.
    LiveScore? live,

    /// Partido decidido por default (API v1.35): `win`, `loss` o null.
    String? forfeit,
  }) = _CalendarEvent;

  factory CalendarEvent.fromJson(Map<String, dynamic> json) =>
      _$CalendarEventFromJson(json);

  bool get isMatch => type == 'match';
  bool get isTraining => type == 'training';
  bool get isCancelled => status == 'cancelled';
  bool get hasResult => scoreUs != null && scoreThem != null;

  /// «Ganado por default» / «Perdido por default», o null.
  String? get forfeitLabel => switch (forfeit) {
    'win' => 'Ganado por default',
    'loss' => 'Perdido por default',
    _ => null,
  };

  /// En juego con marcador publicado por el coach.
  bool get isLive => live != null && !hasResult;

  String get typeLabel => switch (type) {
    'match' => 'Partido',
    'training' => 'Entreno',
    _ => 'Actividad',
  };

  String get heading =>
      displayTitle ?? title ?? '${groupName ?? ''} · $typeLabel';

  /// Equipo, o «Todos los jugadores» / «Sin equipo» si no tiene.
  String? get groupName => team?.name ?? teamName ?? audienceName;

  String? get homeAwayLabel => switch (homeAway) {
    'home' => 'Local',
    'away' => 'Visitante',
    'neutral' => 'Cancha neutral',
    _ => null,
  };

  /// Inicio en hora de Guatemala.
  DateTime? get start =>
      startsAt == null ? null : GuatemalaTime.parse(startsAt!);

  /// Hijos convocados (o en reserva) a este evento.
  List<EventChild> get calledChildren =>
      children.where((c) => c.callup?.isCalled ?? false).toList();

  /// Hijos con convocatoria avisada, convocados o no (para el calendario).
  List<EventChild> get listedChildren =>
      children.where((c) => c.callup != null).toList();
}

/// Resultado del calendario: eventos + si el plan recortó el pasado.
class CalendarPage {
  const CalendarPage({required this.events, this.historyLimited = false});

  final List<CalendarEvent> events;
  final bool historyLimited;
}

/// Estadística del hijo en un partido.
@freezed
abstract class NamedStat with _$NamedStat {
  const factory NamedStat({
    required String code,
    required String name,
    required int value,
  }) = _NamedStat;

  factory NamedStat.fromJson(Map<String, dynamic> json) =>
      _$NamedStatFromJson(json);
}

@freezed
abstract class Attendance with _$Attendance {
  const Attendance._();

  const factory Attendance({
    required String status,
    String? note,

    /// Titular (true) o banca (false), solo si el coach ya lo avisó. null si
    /// todavía no se avisó o si no asiste.
    bool? isStarter,
  }) = _Attendance;

  factory Attendance.fromJson(Map<String, dynamic> json) =>
      _$AttendanceFromJson(json);

  String get label => attendanceLabel(status);
  bool get isInjury => status == 'injured';
}

String attendanceLabel(String status) => switch (status) {
  'present' => 'Asiste',
  'excused' => 'No asiste (con aviso)',
  // Desde la API v1.28: el niño no asiste porque está lesionado (ausencia
  // justificada; la alerta urgente «injury» es otra cosa).
  'injured' => 'Lesión (no asiste)',
  'absent' => 'No justificado',
  'late' => 'Llegó tarde',
  _ => status,
};

@freezed
abstract class ChildPlayed with _$ChildPlayed {
  const factory ChildPlayed({
    @Default(false) bool isStarter,
    int? minutesPlayed,
  }) = _ChildPlayed;

  factory ChildPlayed.fromJson(Map<String, dynamic> json) =>
      _$ChildPlayedFromJson(json);
}

/// Detalle de un evento para un hijo (`children/{id}/events/{eventId}`).
class ChildEventDetail {
  const ChildEventDetail({
    required this.event,
    this.callup,
    this.attendance,
    this.played,
    this.stats,
    this.shootoutUs,
    this.shootoutThem,
    this.childShotsTaken,
    this.childShotsScored,
    this.timeline = const [],
    this.rating,
  });

  final CalendarEvent event;
  final Callup? callup;
  final Attendance? attendance;
  final ChildPlayed? played;

  /// null mientras no se publique la ficha.
  final List<NamedStat>? stats;

  /// Tanda de penales (si hubo).
  final int? shootoutUs;
  final int? shootoutThem;

  /// Penales del hijo en la tanda.
  final int? childShotsTaken;
  final int? childShotsScored;

  /// Minuto a minuto del hijo (vacío hasta que se publique el resultado).
  final List<TimelineEntry> timeline;

  /// Evaluación del coach en este partido (1–10 por eje), o null.
  final MatchRating? rating;

  bool get hasShootout => shootoutUs != null && shootoutThem != null;

  factory ChildEventDetail.fromJson(Map<String, dynamic> json) {
    T? obj<T>(String key, T Function(Map<String, dynamic>) f) =>
        json[key] is Map
        ? f(Map<String, dynamic>.from(json[key] as Map))
        : null;
    final rawStats = json['child_stats'];
    final shootout = json['shootout'] is Map ? json['shootout'] as Map : null;
    final mine = json['child_shootout'] is Map
        ? json['child_shootout'] as Map
        : null;
    int? n(Object? v) => v is int ? v : int.tryParse('${v ?? ''}');
    return ChildEventDetail(
      event: CalendarEvent.fromJson(json),
      callup: obj('callup', Callup.fromJson),
      attendance: obj('attendance', Attendance.fromJson),
      played: obj('child_played', ChildPlayed.fromJson),
      stats: rawStats is List
          ? rawStats
                .whereType<Map>()
                .map((e) => NamedStat.fromJson(Map<String, dynamic>.from(e)))
                .toList()
          : null,
      shootoutUs: n(shootout?['score_us']),
      shootoutThem: n(shootout?['score_them']),
      childShotsTaken: n(mine?['taken']),
      childShotsScored: n(mine?['scored']),
      rating: json['rating'] is Map
          ? MatchRating.fromJson(
              Map<String, dynamic>.from(json['rating'] as Map),
            )
          : null,
      timeline: [
        if (json['child_timeline'] is List)
          for (final e in (json['child_timeline'] as List).whereType<Map>())
            TimelineEntry.fromJson(Map<String, dynamic>.from(e)),
      ]..sort(TimelineEntry.compare),
    );
  }
}

/// Evaluación del partido: cada eje de 1 a 10, o null.
///
/// Ejes del dueño, en este orden: Técnico, Táctico, Físico, Psicológico y
/// Socioafectivo (`technique`, `tactics`, `physical`, `psychological`,
/// `socio_affective`; API v1.40). En partidos viejos los dos últimos vienen
/// vacíos (o no vienen). Solo si llega `attitude` o `speed` (API v1.34) se
/// muestran los ejes viejos.
class MatchRating {
  const MatchRating(this.axes);

  /// (nombre, valor 1–10 o null) en el orden en que se dibujan.
  final List<(String, int?)> axes;

  static const _axes = [
    ('technique', 'Técnico'),
    ('tactics', 'Táctico'),
    ('physical', 'Físico'),
    ('psychological', 'Psicológico'),
    ('socio_affective', 'Socioafectivo'),
  ];

  static const _legacy = [
    ('tactics', 'Táctica'),
    ('attitude', 'Actitud'),
    ('speed', 'Velocidad'),
    ('technique', 'Técnica'),
    ('physical', 'Físico'),
  ];

  factory MatchRating.fromJson(Map<String, dynamic> json) {
    int? n(Object? v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}');
    final list = json['axes'];
    if (list is List) {
      return MatchRating([
        for (final a in list.whereType<Map>())
          ('${a['name'] ?? a['code'] ?? ''}', n(a['value'])),
      ]);
    }
    final isNew = !json.containsKey('attitude') && !json.containsKey('speed');
    return MatchRating([
      for (final (code, name) in isNew ? _axes : _legacy) (name, n(json[code])),
    ]);
  }
}

/// Una jugada del hijo en el minuto a minuto: una estadística (gol,
/// asistencia, tarjeta…) o un cambio (entró / salió).
class TimelineEntry {
  const TimelineEntry({
    required this.type,
    this.minute,
    this.period,
    this.statCode,
    this.statName,
    this.value,
  });

  /// `stat`, `sub_in` o `sub_out`.
  final String type;
  final int? minute;
  final int? period;
  final String? statCode;
  final String? statName;
  final int? value;

  String get label => switch (type) {
    'sub_in' => 'Entró a la cancha',
    'sub_out' => 'Salió de la cancha',
    _ =>
      (value ?? 1) > 1
          ? '${statName ?? statCode ?? ''} ×$value'
          : statName ?? statCode ?? '',
  };

  /// Por tiempo y minuto; las jugadas sin minuto van al final.
  static int compare(TimelineEntry a, TimelineEntry b) {
    if ((a.minute == null) != (b.minute == null)) {
      return a.minute == null ? 1 : -1;
    }
    final p = (a.period ?? 0).compareTo(b.period ?? 0);
    return p != 0 ? p : (a.minute ?? 0).compareTo(b.minute ?? 0);
  }

  factory TimelineEntry.fromJson(Map<String, dynamic> json) {
    int? n(Object? v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}');
    return TimelineEntry(
      type: '${json['type'] ?? 'stat'}',
      minute: n(json['minute']),
      period: n(json['period']),
      statCode: json['stat_code'] as String?,
      statName: json['stat_name'] as String?,
      value: n(json['value']),
    );
  }
}
