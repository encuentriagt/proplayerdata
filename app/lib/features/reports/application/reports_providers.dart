import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../children/application/children_providers.dart';
import '../data/reports_repository.dart';

/// Reportes PDF de un hijo, del más reciente al más antiguo.
final reportsProvider = FutureProvider.family<List<Report>, int>((
  ref,
  childId,
) async {
  if (ref.watch(currentUserIdProvider) == null) return const [];
  final list = await ref.watch(reportsRepositoryProvider).reports(childId);
  return [...list]
    ..sort((a, b) => (b.createdAt ?? '').compareTo(a.createdAt ?? ''));
});
