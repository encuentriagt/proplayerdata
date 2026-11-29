import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'app.dart';
import 'core/push/firebase_push_service.dart';
import 'core/push/push_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('es');
  // Avisos push (Firebase). Si no está disponible, la App sigue sin push.
  final push = await FirebasePushService.start();
  runApp(
    ProviderScope(
      overrides: [
        if (push != null) pushServiceProvider.overrideWithValue(push),
      ],
      child: const PpdApp(),
    ),
  );
}
