import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/push/push_service.dart';
import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';

/// Pantalla previa al permiso de avisos: explica para qué son antes de que
/// Android pregunte.
class PushPermissionScreen extends ConsumerStatefulWidget {
  const PushPermissionScreen({super.key});

  @override
  ConsumerState<PushPermissionScreen> createState() =>
      _PushPermissionScreenState();
}

class _PushPermissionScreenState extends ConsumerState<PushPermissionScreen> {
  bool _busy = false;

  Future<void> _activate() async {
    setState(() => _busy = true);
    try {
      await ref.read(pushServiceProvider).requestPermission();
    } finally {
      if (mounted) context.pop();
    }
  }

  Future<void> _later() async {
    await ref.read(pushServiceProvider).declinePermission();
    if (mounted) context.pop();
  }

  @override
  Widget build(BuildContext context) {
    const reasons = [
      (
        Icons.event_available,
        PpdColors.greenText,
        'Convocatorias y cambios de horario',
      ),
      (
        Icons.scoreboard_outlined,
        PpdColors.goldText,
        'Goles en vivo, resultados y reportes',
      ),
      (
        Icons.warning_amber_rounded,
        PpdColors.error,
        'Alerta si su atleta se lesiona: se repite hasta que la confirme',
      ),
    ];
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 32, 24, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 72,
                        height: 72,
                        decoration: const BoxDecoration(
                          color: PpdColors.goldSoft,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.notifications_active_outlined,
                          size: 38,
                          color: PpdColors.goldText,
                        ),
                      ),
                      const SizedBox(height: 24),
                      Semantics(
                        header: true,
                        child: Text(
                          'ACTIVE LOS AVISOS',
                          style: PpdType.headline(52),
                        ),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Así se entera al momento de lo que pasa con sus '
                        'atletas, en todos sus colegios y deportes.',
                        style: TextStyle(fontSize: 17, height: 1.4),
                      ),
                      const SizedBox(height: 24),
                      for (final (icon, color, text) in reasons)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 16),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Icon(icon, color: color, size: 26),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Text(
                                  text,
                                  style: const TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              ),
              FilledButton(
                onPressed: _busy ? null : _activate,
                child: const Text('Activar avisos'),
              ),
              const SizedBox(height: 8),
              TextButton(
                onPressed: _busy ? null : _later,
                child: const Text('Ahora no'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
