import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_json.dart';

/// Equipo en el que se ganó un logro.
class AchievementTeam {
  const AchievementTeam({required this.id, required this.name, this.sportCode});

  final int id;
  final String name;
  final String? sportCode;
}

/// Logro desbloqueado por un hijo (API v1.33). Los define el superadmin.
class Achievement {
  const Achievement({
    required this.id,
    required this.code,
    required this.title,
    this.description,
    this.icon = 'medal',
    this.awardedAt,
    this.team,
    this.isDemo = false,
  });

  final int id;
  final String code;
  final String title;
  final String? description;

  /// badge, medal, star o trophy.
  final String icon;
  final String? awardedAt;
  final AchievementTeam? team;
  final bool isDemo;

  factory Achievement.fromJson(Map<String, dynamic> json) {
    final team = json['team'];
    return Achievement(
      id: (json['id'] as num?)?.toInt() ?? 0,
      code: '${json['code'] ?? ''}',
      title: '${json['title'] ?? ''}',
      description: json['description'] as String?,
      icon: '${json['icon'] ?? 'medal'}',
      awardedAt: json['awarded_at'] as String?,
      team: team is Map
          ? AchievementTeam(
              id: (team['id'] as num?)?.toInt() ?? 0,
              name: '${team['name'] ?? ''}',
              sportCode: team['sport_code'] as String?,
            )
          : null,
      isDemo: json['is_demo'] == true,
    );
  }
}

class AchievementsRepository {
  AchievementsRepository(this._dio);

  final Dio _dio;

  /// Logros del hijo, los más recientes primero. `teamId` filtra por equipo.
  Future<List<Achievement>> list(int childId, {int? teamId}) =>
      guardApi(() async {
        final res = await _dio.get<Object?>(
          'app/children/$childId/achievements',
          queryParameters: {'team_id': ?teamId},
        );
        return [for (final a in apiList(res.data)) Achievement.fromJson(a)];
      });
}

final achievementsRepositoryProvider = Provider<AchievementsRepository>(
  (ref) => AchievementsRepository(ref.watch(dioProvider)),
);
