import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/achievements_repository.dart';

/// Logros de un hijo: `(hijo, equipo o null para todos)`. Se vuelven a pedir
/// al abrir la ficha; si fallan no se reintenta solo (se muestra el aviso).
final achievementsProvider = FutureProvider.autoDispose
    .family<List<Achievement>, (int, int?)>(
      (ref, key) => ref
          .watch(achievementsRepositoryProvider)
          .list(key.$1, teamId: key.$2),
      retry: (_, _) => null,
    );
