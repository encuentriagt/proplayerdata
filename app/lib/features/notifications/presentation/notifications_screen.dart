import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../../core/widgets/error_view.dart';
import '../../../core/widgets/sport_icon.dart';
import '../../../core/widgets/v3.dart';
import '../../calendar/application/calendar_providers.dart';
import '../application/notifications_providers.dart';
import '../data/notifications_repository.dart';

/// Pestaña Avisos: bandeja de todos los hijos y colegios. Cada aviso se borra
/// deslizándolo a la izquierda (pide confirmación).
class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  /// Avisos ya borrados (se ocultan mientras la bandeja se actualiza).
  final _removed = <int>{};

  Future<bool> _confirmDelete(AppNotification n) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('¿Borrar este aviso?'),
        content: Text(n.title),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            style: FilledButton.styleFrom(backgroundColor: PpdColors.error),
            child: const Text('Borrar'),
          ),
        ],
      ),
    );
    if (ok != true) return false;
    try {
      await ref.read(notificationsRepositoryProvider).delete(n.id);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('No se pudo borrar el aviso. ${e.message}')),
        );
      }
      return false;
    }
    return true;
  }

  void _removedNow(AppNotification n) {
    setState(() => _removed.add(n.id));
    ref.invalidate(notificationsProvider);
    ScaffoldMessenger.of(context)
        .showSnackBar(const SnackBar(content: Text('Aviso borrado')));
  }

  /// Para lectores de pantalla (no pueden deslizar).
  Future<void> _deleteFromAction(AppNotification n) async {
    if (await _confirmDelete(n) && mounted) _removedNow(n);
  }

  Future<void> _markAll(WidgetRef ref, BuildContext context) async {
    try {
      await ref.read(notificationsRepositoryProvider).markRead();
      ref.invalidate(notificationsProvider);
    } on ApiException catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _open(
    WidgetRef ref,
    BuildContext context,
    AppNotification n,
  ) async {
    // La lesión se marca leída con «Enterado», dentro de la alerta.
    if (!n.read && !n.isInjury) {
      // Marcar leído no debe impedir abrir el aviso.
      ref
          .read(notificationsRepositoryProvider)
          .markRead([n.id])
          .then((_) => ref.invalidate(notificationsProvider))
          .catchError((_) {});
    }
    if (n.isInjury) {
      context.push('/alerta', extra: n);
    } else if (n.kind == 'report' &&
        n.childIds.isNotEmpty &&
        int.tryParse(n.data['report_id'] ?? '') != null) {
      context.push('/reportes/${n.childIds.first}/${n.data['report_id']}');
    } else if (n.kind == 'link_invitation') {
      context.push('/invitaciones');
    } else if (n.kind == 'trainings') {
      // «Se programaron N entrenos…»: se revisan en el calendario.
      context.go('/calendario');
    } else if (n.eventId != null) {
      // Siempre con datos frescos: puede ser una corrección del partido.
      ref.invalidate(childEventProvider);
      final ids = n.childIds.join(',');
      context.push('/eventos/${n.eventId}${ids.isEmpty ? '' : '?hijos=$ids'}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final inbox = ref.watch(notificationsProvider);
    final unread = ref.watch(unreadNotificationsProvider);
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          onRefresh: () => ref.refresh(notificationsProvider.future),
          child: ListView(
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              BigTitle(
                'Avisos',
                trailing: unread > 0
                    ? TextButton(
                        onPressed: () => _markAll(ref, context),
                        child: const Text(
                          'Marcar todo leído',
                          style: TextStyle(
                            decoration: TextDecoration.underline,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      )
                    : null,
              ),
              ...switch (inbox) {
                AsyncData(:final value) when value.items.isEmpty => [
                  const _Empty(),
                ],
                AsyncData(:final value) => [
                  for (final n in value.items)
                    if (!_removed.contains(n.id))
                      // Una lesión sin «Enterado» no se borra: primero se
                      // confirma en la alerta.
                      n.needsAck
                          ? _NotificationTile(
                              notification: n,
                              onTap: () => _open(ref, context, n),
                            )
                          : Dismissible(
                              key: ValueKey('aviso-${n.id}'),
                              direction: DismissDirection.endToStart,
                              confirmDismiss: (_) => _confirmDelete(n),
                              onDismissed: (_) => _removedNow(n),
                              background: const _DeleteBackground(),
                              child: Semantics(
                                customSemanticsActions: {
                                  const CustomSemanticsAction(
                                    label: 'Borrar aviso',
                                  ): () =>
                                      _deleteFromAction(n),
                                },
                                child: _NotificationTile(
                                  notification: n,
                                  onTap: () => _open(ref, context, n),
                                ),
                              ),
                            ),
                  const Divider(height: 1),
                ],
                AsyncError(:final error) => [
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: ErrorView(
                      error: error,
                      onRetry: () => ref.invalidate(notificationsProvider),
                    ),
                  ),
                ],
                _ => [
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(child: CircularProgressIndicator()),
                  ),
                ],
              },
            ],
          ),
        ),
      ),
    );
  }
}

/// Fondo rojo con «Borrar» que aparece al deslizar el aviso.
class _DeleteBackground extends StatelessWidget {
  const _DeleteBackground();

  @override
  Widget build(BuildContext context) => Container(
    color: PpdColors.error,
    alignment: Alignment.centerRight,
    padding: const EdgeInsets.symmetric(horizontal: 24),
    child: const Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.delete_outline, color: Colors.white),
        SizedBox(width: 8),
        Text(
          'Borrar',
          style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
        ),
      ],
    ),
  );
}

class _NotificationTile extends StatelessWidget {
  const _NotificationTile({required this.notification, required this.onTap});

  final AppNotification notification;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final n = notification;
    final injury = n.isInjury;
    final cancelled = n.kind == 'event_cancelled';
    final meta = [
      ?n.organizationName,
      ?n.childName,
      relativeTime(n.createdAt),
    ].where((s) => s.isNotEmpty).join(' · ');
    final fg = injury ? PpdColors.onInk : PpdColors.ink;

    return Material(
      color: injury ? PpdColors.error : PpdColors.surface,
      child: InkWell(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 14),
          decoration: const BoxDecoration(
            border: Border(top: BorderSide(color: PpdColors.hairline)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _KindIcon(notification: n),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (meta.isNotEmpty)
                      Kicker(
                        meta,
                        color: injury
                            ? const Color(0xFFFFD9D5)
                            : PpdColors.muted,
                        size: 11,
                      ),
                    const SizedBox(height: 2),
                    Text(
                      injury ? n.title.toUpperCase() : n.title,
                      style: injury
                          ? PpdType.headline(28, color: fg)
                          : TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                              color: fg,
                              decoration: cancelled
                                  ? TextDecoration.lineThrough
                                  : null,
                            ),
                    ),
                    if (n.body != null && n.body!.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        n.body!,
                        style: TextStyle(
                          fontSize: 14,
                          color: injury
                              ? const Color(0xFFFFEDEA)
                              : const Color(0xFF3A3735),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (!n.read && !injury)
                Semantics(
                  label: 'No leído',
                  child: Container(
                    width: 9,
                    height: 9,
                    margin: const EdgeInsets.only(top: 8, left: 8),
                    decoration: const BoxDecoration(
                      color: PpdColors.star,
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Ícono del aviso con el color de su significado.
class _KindIcon extends StatelessWidget {
  const _KindIcon({required this.notification});

  final AppNotification notification;

  @override
  Widget build(BuildContext context) {
    final n = notification;
    final code = n.sportCode ?? 'soccer';
    if (n.isInjury) {
      return const _Circle(
        color: PpdColors.surface,
        child: Icon(Icons.warning_amber_rounded, color: PpdColors.error),
      );
    }
    return switch (n.kind) {
      'match_result' => const _Circle(
        color: PpdColors.gold,
        child: Icon(Icons.emoji_events_outlined, color: PpdColors.ink),
      ),
      'callup' => SportBadge(code: code),
      'not_called' => const _Circle(
        color: PpdColors.surface,
        border: true,
        child: Icon(Icons.person_off_outlined, color: PpdColors.muted),
      ),
      'callup_correction' => const _Circle(
        color: PpdColors.cyan,
        child: Icon(Icons.edit_note, color: PpdColors.onInk),
      ),
      // Cambio: entró (flecha verde hacia arriba) o salió (gris hacia abajo).
      'substitution' when n.data['direction'] == 'out' => const _Circle(
        color: PpdColors.paper,
        child: Icon(Icons.south, color: PpdColors.muted),
      ),
      'substitution' => const _Circle(
        color: PpdColors.green,
        child: Icon(Icons.north, color: PpdColors.onInk),
      ),
      // Tarjeta en vivo: amarilla o roja según `card`.
      'live_card' => _Circle(
        color: PpdColors.paper,
        child: _CardIcon(red: n.data['card'] == 'red'),
      ),
      'player_rating' => const _Circle(
        color: PpdColors.ink,
        child: Icon(Icons.radar, color: PpdColors.gold),
      ),
      'lineup' => const _Circle(
        color: PpdColors.green,
        child: Icon(Icons.sports, color: PpdColors.onInk),
      ),
      'live_score' => const _Circle(
        color: PpdColors.ink,
        child: Icon(Icons.scoreboard_outlined, color: PpdColors.gold),
      ),
      'report' => const _Circle(
        color: PpdColors.cyan,
        child: Icon(Icons.picture_as_pdf_outlined, color: PpdColors.onInk),
      ),
      'trainings' || 'event_changed' => const _Circle(
        color: PpdColors.cyan,
        child: Icon(Icons.event_repeat, color: PpdColors.onInk),
      ),
      'event_cancelled' => const _Circle(
        color: PpdColors.surface,
        border: true,
        child: Icon(Icons.block, color: PpdColors.muted),
      ),
      'link_invitation' => const _Circle(
        color: PpdColors.ink,
        child: Icon(Icons.mail_outline, color: PpdColors.onInk),
      ),
      _ => const _Circle(
        color: PpdColors.paper,
        child: Icon(Icons.notifications_none, color: PpdColors.ink),
      ),
    };
  }
}

/// Tarjeta de árbitro (amarilla o roja), un poco inclinada.
class _CardIcon extends StatelessWidget {
  const _CardIcon({required this.red});

  final bool red;

  @override
  Widget build(BuildContext context) => Transform.rotate(
    angle: .2,
    child: Container(
      width: 16,
      height: 22,
      decoration: BoxDecoration(
        color: red ? const Color(0xFFD32F2F) : const Color(0xFFFFC928),
        borderRadius: BorderRadius.circular(3),
        border: Border.all(color: const Color(0x33000000)),
      ),
    ),
  );
}

class _Circle extends StatelessWidget {
  const _Circle({
    required this.color,
    required this.child,
    this.border = false,
  });

  final Color color;
  final Widget child;
  final bool border;

  @override
  Widget build(BuildContext context) => Container(
    width: 44,
    height: 44,
    decoration: BoxDecoration(
      color: color,
      shape: BoxShape.circle,
      border: border ? Border.all(color: PpdColors.line, width: 1.5) : null,
    ),
    alignment: Alignment.center,
    child: ExcludeSemantics(child: child),
  );
}

class _Empty extends StatelessWidget {
  const _Empty();

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.fromLTRB(24, 48, 24, 24),
    child: Column(
      children: [
        Icon(Icons.notifications_none, size: 48, color: PpdColors.muted),
        SizedBox(height: 12),
        Text(
          'No tiene avisos',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
        ),
        SizedBox(height: 6),
        Text(
          'Aquí verá las convocatorias, cambios de horario y resultados de '
          'sus hijos.',
          textAlign: TextAlign.center,
        ),
      ],
    ),
  );
}
