import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/push/push_service.dart';
import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../../core/time/guatemala_time.dart';
import '../../../core/widgets/motion.dart';
import '../../../core/widgets/slide_to_confirm.dart';
import '../../../core/widgets/sport_icon.dart';
import '../../children/application/children_providers.dart';
import '../../children/presentation/child_avatar.dart';
import '../application/notifications_providers.dart';
import '../data/notifications_repository.dart';

/// Modo alerta por lesión: pantalla completa en rojo. Solo se cierra
/// deslizando «Enterado» (así el padre confirma que lo vio). Mientras está
/// abierta, el teléfono vibra y suena cada minuto.
///
/// Con la App cerrada, la repite el aviso del teléfono (canal
/// «emergencias»); «Enterado» la detiene.
class InjuryAlertScreen extends ConsumerStatefulWidget {
  const InjuryAlertScreen({super.key, this.notification});

  final AppNotification? notification;

  @override
  ConsumerState<InjuryAlertScreen> createState() => _InjuryAlertScreenState();
}

class _InjuryAlertScreenState extends ConsumerState<InjuryAlertScreen> {
  Timer? _repeat;

  AppNotification? get n => widget.notification;
  bool get _acked => n?.ackedAt != null;

  @override
  void initState() {
    super.initState();
    // Con push, el teléfono ya repite el aviso cada minuto; sin push, la
    // pantalla vibra y suena por su cuenta.
    if (!_acked && !inTests && !ref.read(pushServiceProvider).repeatsInjuries) {
      _ring();
      _repeat = Timer.periodic(const Duration(minutes: 1), (_) => _ring());
    }
  }

  void _ring() {
    HapticFeedback.vibrate();
    SystemSound.play(SystemSoundType.alert);
  }

  @override
  void dispose() {
    _repeat?.cancel();
    super.dispose();
  }

  Future<void> _acknowledge() async {
    _repeat?.cancel();
    final id = n?.id;
    if (id != null && id > 0) {
      unawaited(
        ref.read(pushServiceProvider).stopInjuryRepeat(id).catchError((_) {}),
      );
      try {
        await ref.read(notificationsRepositoryProvider).acknowledge(id);
        ref.invalidate(notificationsProvider);
      } catch (_) {
        // Si falla la red, igual se cierra: la alerta vuelve a abrirse la
        // próxima vez que se actualice la bandeja.
      }
    }
    await Future<void>.delayed(const Duration(milliseconds: 500));
    _close();
  }

  void _close() {
    if (mounted) context.canPop() ? context.pop() : context.go('/avisos');
  }

  @override
  Widget build(BuildContext context) {
    final n = this.n;
    final name = n?.childName ?? 'Su hijo';
    final childId = n?.childIds.firstOrNull;
    final child = childId == null
        ? null
        : ref.watch(childProvider(childId)).value;
    final when = n?.createdAt == null
        ? null
        : GuatemalaTime.parse(n!.createdAt!);
    final ackedAt = n?.ackedAt == null
        ? null
        : GuatemalaTime.parse(n!.ackedAt!);
    final rows = <(String, String)>[
      if (n?.organizationName != null) ('Colegio', n!.organizationName!),
      if (n?.data['team_name'] != null) ('Equipo', n!.data['team_name']!),
      if (when != null)
        (
          'Hora',
          '${GuatemalaTime.shortDate(when)} ${GuatemalaTime.time(when)}',
        ),
      if (n?.data['note'] != null) ('Nota del coach', n!.data['note']!),
    ];
    const soft = Color(0xFFFFD9D5);

    return PopScope(
      canPop: _acked,
      child: Scaffold(
        backgroundColor: PpdColors.error,
        body: Container(
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Color(0xFFC62F25), PpdColors.error, Color(0xFF7E1812)],
            ),
          ),
          child: SafeArea(
            child: Stack(
              children: [
                if (n?.sportCode != null)
                  Positioned(
                    right: -60,
                    top: 120,
                    child: Opacity(
                      opacity: .14,
                      child: SportSilhouette(
                        code: n!.sportCode!,
                        color: Colors.white,
                        size: 330,
                        fade: true,
                      ),
                    ),
                  ),
                LayoutBuilder(
                  builder: (context, box) => SingleChildScrollView(
                    child: ConstrainedBox(
                      constraints: BoxConstraints(minHeight: box.maxHeight),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(24, 20, 24, 24),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(
                              children: [
                                Container(
                                  width: 10,
                                  height: 10,
                                  decoration: const BoxDecoration(
                                    color: Colors.white,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  'ALERTA DE LESIÓN',
                                  style: PpdType.label(color: soft),
                                ),
                              ],
                            ),
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 24),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (child != null)
                                    Container(
                                      decoration: BoxDecoration(
                                        shape: BoxShape.circle,
                                        border: Border.all(
                                          color: Colors.white,
                                          width: 4,
                                        ),
                                      ),
                                      child: ChildAvatar(
                                        child: child,
                                        radius: 52,
                                      ),
                                    )
                                  else
                                    const CircleAvatar(
                                      radius: 44,
                                      backgroundColor: Colors.white,
                                      child: Icon(
                                        Icons.warning_amber_rounded,
                                        color: PpdColors.error,
                                        size: 48,
                                      ),
                                    ),
                                  const SizedBox(height: 22),
                                  Semantics(
                                    header: true,
                                    child: Text(
                                      '$name se lesionó'.toUpperCase(),
                                      style: PpdType.headline(
                                        72,
                                        color: Colors.white,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 14),
                                  Text(
                                    n?.body ?? 'El coach registró una lesión.',
                                    style: const TextStyle(
                                      fontSize: 18,
                                      height: 1.45,
                                      color: Color(0xFFFFEDEA),
                                    ),
                                  ),
                                  if (rows.isNotEmpty) ...[
                                    const SizedBox(height: 18),
                                    for (final (label, value) in rows)
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          vertical: 10,
                                        ),
                                        decoration: const BoxDecoration(
                                          border: Border(
                                            top: BorderSide(
                                              color: Color(0x38FFFFFF),
                                            ),
                                          ),
                                        ),
                                        child: Row(
                                          children: [
                                            Text(
                                              label,
                                              style: const TextStyle(
                                                color: soft,
                                                fontSize: 15,
                                              ),
                                            ),
                                            const SizedBox(width: 16),
                                            Expanded(
                                              child: Text(
                                                value,
                                                textAlign: TextAlign.right,
                                                style: const TextStyle(
                                                  color: Colors.white,
                                                  fontSize: 15,
                                                  fontWeight: FontWeight.w700,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                  ],
                                ],
                              ),
                            ),
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                if (ackedAt != null) ...[
                                  SizedBox(
                                    width: double.infinity,
                                    child: FilledButton(
                                      onPressed: _close,
                                      style: FilledButton.styleFrom(
                                        backgroundColor: Colors.white,
                                        foregroundColor: PpdColors.error,
                                      ),
                                      child: const Text('Cerrar'),
                                    ),
                                  ),
                                  const SizedBox(height: 10),
                                  Center(
                                    child: Text(
                                      'Marcó enterado el '
                                      '${GuatemalaTime.shortDate(ackedAt)} a las '
                                      '${GuatemalaTime.time(ackedAt)}.',
                                      style: const TextStyle(
                                        color: soft,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ),
                                ] else ...[
                                  SlideToConfirm(
                                    label: 'Deslice para marcar enterado',
                                    onConfirmed: _acknowledge,
                                  ),
                                  const SizedBox(height: 10),
                                  const Center(
                                    child: Text(
                                      'Mientras no lo confirme, el aviso se repite cada '
                                      'minuto.',
                                      style: TextStyle(
                                        color: soft,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
