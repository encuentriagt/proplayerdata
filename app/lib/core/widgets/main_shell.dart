import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../features/calendar/application/calendar_providers.dart';
import '../../features/invitations/application/invitations_providers.dart';
import '../../features/notifications/application/notifications_providers.dart';
import '../../features/notifications/data/notifications_repository.dart';
import '../../features/reports/application/reports_providers.dart';
import '../push/push_routes.dart';
import '../push/push_service.dart';
import '../theme/brand_colors.dart';

/// Pestañas principales: Inicio, Calendario, Deportes, Avisos y Atletas.
/// La pestaña activa se marca con una barra dorada (versión 3).
///
/// Además, al volver a la App actualiza la bandeja y los partidos (marcador
/// en vivo) y, si hay una lesión sin «Enterado», abre la alerta sola. No
/// consulta cada cierto tiempo: lo nuevo llega con el push o al abrir.
///
/// Push: registra el teléfono, pide el permiso (con pantalla previa), abre lo
/// que el padre tocó y refresca la bandeja cuando llega un aviso.
class MainShell extends ConsumerStatefulWidget {
  const MainShell({super.key, required this.shell});

  final StatefulNavigationShell shell;

  @override
  ConsumerState<MainShell> createState() => _MainShellState();
}

class _MainShellState extends ConsumerState<MainShell>
    with WidgetsBindingObserver {
  /// Alerta abierta en este momento (para no abrirla dos veces).
  int? _showing;
  final _subs = <StreamSubscription<Object?>>[];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _maybeAlert(ref.read(pendingInjuryProvider));
      _startPush();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    for (final s in _subs) {
      s.cancel();
    }
    super.dispose();
  }

  Future<void> _startPush() async {
    final push = ref.read(pushServiceProvider);
    final repo = ref.read(notificationsRepositoryProvider);
    Future<void> register(String token) => repo
        .registerDevice(token)
        .then((_) => debugPrint('Push: teléfono registrado'))
        .catchError((Object e) => debugPrint('Push: no se registró ($e)'));
    _subs
      ..add(push.tokenRefresh.listen(register))
      ..add(push.received.listen(_onReceived))
      ..add(push.opened.listen(_openPush));
    final token = await push.token();
    if (token != null) await register(token);
    final launch = await push.takeLaunchMessage();
    if (!mounted) return;
    if (launch != null) {
      _openPush(launch);
    } else if (await push.shouldAskPermission() && mounted) {
      unawaited(context.push('/permiso-avisos'));
    }
  }

  /// Llegó un aviso con la App abierta (ya se pintó en el teléfono).
  void _onReceived(PushMessage m) {
    ref.invalidate(notificationsProvider);
    switch (m.kind) {
      case 'live_score' ||
          'lineup' ||
          'substitution' ||
          'live_card' ||
          'player_rating' ||
          'not_called' ||
          'callup_correction' ||
          'match_result' ||
          'event_changed' ||
          'event_cancelled' ||
          'callup' ||
          'attendance':
        ref
          ..invalidate(upcomingEventsProvider)
          ..invalidate(childEventProvider);
      case 'report':
        ref.invalidate(reportsProvider);
      case 'link_invitation':
        ref.invalidate(invitationsProvider);
    }
  }

  /// El padre tocó un aviso: abrir lo que corresponde según `kind`.
  void _openPush(PushMessage m) {
    if (!mounted || m.kind == 'test') return;
    final n = notificationFromPush(m.data, title: m.title, body: m.body);
    if (m.kind == 'injury') {
      _maybeAlert(n);
      return;
    }
    if (n.id > 0) {
      _markRead(n.id);
    }
    final route = pushRoute(m.data);
    if (route == null) return;
    // Un aviso nuevo del mismo partido (ficha corregida, evaluación
    // actualizada) debe mostrar los datos nuevos, no los ya cargados.
    if (route.startsWith('/eventos/')) ref.invalidate(childEventProvider);
    // Las pestañas se abren con go; lo demás encima de la pestaña actual.
    const tabs = ['/', '/calendario', '/deportes', '/avisos', '/hijos'];
    tabs.contains(route) ? context.go(route) : context.push(route);
  }

  void _markRead(int id) {
    ref
        .read(notificationsRepositoryProvider)
        .markRead([id])
        .then((_) => ref.invalidate(notificationsProvider))
        .catchError((_) {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref
        ..invalidate(notificationsProvider)
        ..invalidate(upcomingEventsProvider)
        ..invalidate(childEventProvider);
    }
  }

  void _maybeAlert(AppNotification? n) {
    if (n == null || _showing != null || !mounted) return;
    _showing = n.id;
    context.push('/alerta', extra: n).whenComplete(() => _showing = null);
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(pendingInjuryProvider, (_, n) => _maybeAlert(n));
    // Lesiones ya confirmadas (aquí o en otro teléfono): dejar de repetir.
    ref.listen(notificationsProvider, (_, page) {
      final push = ref.read(pushServiceProvider);
      for (final n in page.value?.items ?? const <AppNotification>[]) {
        if (n.isInjury && n.ackedAt != null) push.stopInjuryRepeat(n.id);
      }
    });
    final shell = widget.shell;
    final pending = ref.watch(invitationsProvider).value?.length ?? 0;
    final unread = ref.watch(unreadNotificationsProvider);
    const tabs = [
      (Icons.home_outlined, Icons.home, 'Inicio'),
      (Icons.calendar_month_outlined, Icons.calendar_month, 'Calendario'),
      (Icons.sports_outlined, Icons.sports, 'Deportes'),
      (Icons.notifications_none, Icons.notifications, 'Avisos'),
      (Icons.star_outline, Icons.star, 'Atletas'),
    ];
    final badges = [0, 0, 0, unread, pending];

    return Scaffold(
      body: shell,
      bottomNavigationBar: DecoratedBox(
        decoration: const BoxDecoration(
          color: PpdColors.surface,
          border: Border(top: BorderSide(color: PpdColors.hairline)),
        ),
        child: SafeArea(
          top: false,
          child: SizedBox(
            height: 64,
            child: Row(
              children: [
                for (var i = 0; i < tabs.length; i++)
                  Expanded(
                    child: _Tab(
                      icon: tabs[i].$1,
                      selectedIcon: tabs[i].$2,
                      label: tabs[i].$3,
                      badge: badges[i],
                      selected: shell.currentIndex == i,
                      onTap: () => shell.goBranch(
                        i,
                        initialLocation: i == shell.currentIndex,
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

class _Tab extends StatelessWidget {
  const _Tab({
    required this.icon,
    required this.selectedIcon,
    required this.label,
    required this.badge,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final IconData selectedIcon;
  final String label;
  final int badge;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? PpdColors.ink : PpdColors.muted;
    return Semantics(
      selected: selected,
      button: true,
      label: badge > 0 ? '$label, $badge nuevos' : label,
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Badge(
              isLabelVisible: badge > 0,
              backgroundColor: PpdColors.star,
              textColor: PpdColors.ink,
              label: Text('$badge'),
              child: Icon(selected ? selectedIcon : icon, color: color),
            ),
            const SizedBox(height: 3),
            Text(
              label,
              maxLines: 1,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: color,
              ),
            ),
            const SizedBox(height: 3),
            AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              width: selected ? 18 : 0,
              height: 4,
              decoration: BoxDecoration(
                color: PpdColors.star,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
