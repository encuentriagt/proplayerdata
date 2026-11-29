import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_json.dart';

/// Reporte PDF del coach (semanal o de temporada). La App solo lo muestra.
class Report {
  const Report({
    required this.id,
    required this.type,
    required this.title,
    required this.url,
    this.periodStart,
    this.periodEnd,
    this.teamName,
    this.sportCode,
    this.size,
    this.createdAt,
  });

  final int id;

  /// `weekly` o `season`.
  final String type;
  final String title;

  /// Enlace firmado que vence a los 15 minutos.
  final String url;
  final String? periodStart;
  final String? periodEnd;
  final String? teamName;
  final String? sportCode;

  /// Bytes.
  final int? size;
  final String? createdAt;

  String get typeLabel => type == 'season' ? 'Temporada' : 'Semanal';

  factory Report.fromJson(Map<String, dynamic> json) {
    final period = json['period'] is Map ? json['period'] as Map : const {};
    final team = json['team'] is Map ? json['team'] as Map : const {};
    final sport = team['sport'] is Map ? team['sport'] as Map : const {};
    return Report(
      id: (json['id'] as num).toInt(),
      type: '${json['type'] ?? 'weekly'}',
      title: '${json['title'] ?? 'Reporte'}',
      url: '${json['url'] ?? ''}',
      periodStart: period['start'] as String?,
      periodEnd: period['end'] as String?,
      teamName: team['name'] as String?,
      sportCode: sport['code'] as String?,
      size: (json['size'] as num?)?.toInt(),
      createdAt: json['created_at'] as String?,
    );
  }
}

class ReportsRepository {
  ReportsRepository(this._dio);

  final Dio _dio;

  Future<List<Report>> reports(int childId) => guardApi(() async {
    final res = await _dio.get<Object?>('app/children/$childId/reports');
    return apiList(res.data).map(Report.fromJson).toList();
  });
}

final reportsRepositoryProvider = Provider<ReportsRepository>(
  (ref) => ReportsRepository(ref.watch(dioProvider)),
);

/// Descarga el PDF desde el enlace firmado. Usa un cliente aparte, sin la
/// sesión de la App: el token no debe viajar al servidor de archivos.
typedef PdfLoader = Future<Uint8List> Function(String url);

final pdfLoaderProvider = Provider<PdfLoader>((ref) {
  final dio = Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 20),
      receiveTimeout: const Duration(seconds: 60),
      responseType: ResponseType.bytes,
    ),
  );
  ref.onDispose(dio.close);
  return (url) async {
    final res = await dio.get<List<int>>(url);
    return Uint8List.fromList(res.data ?? const []);
  };
});
