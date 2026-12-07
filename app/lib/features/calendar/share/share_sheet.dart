import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../children/application/children_providers.dart';
import '../../children/application/local_photos.dart';
import '../application/calendar_providers.dart';
import '../data/event_models.dart';
import 'share_card.dart';
import 'share_targets.dart';

/// El partido del detalle con lo que trae el calendario (deporte, equipo,
/// colegio).
CalendarEvent mergeShareEvent(CalendarEvent e, CalendarEvent? p) => p == null
    ? e
    : e.copyWith(
        sport: e.sport ?? p.sport,
        team: e.team ?? p.team,
        teamName: e.teamName ?? p.teamName,
        organization: e.organization ?? p.organization,
      );

/// Abre la hoja «El partido de …» (maqueta v3 · 11). Sin [detail], lo pide
/// al servidor (desde listas y calendario).
Future<void> showShareSheet(
  BuildContext context, {
  required int childId,
  required int eventId,
  ChildEventDetail? detail,
  CalendarEvent? preview,
}) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  backgroundColor: Colors.white,
  shape: const RoundedRectangleBorder(
    borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
  ),
  builder: (_) => ShareSheet(
    childId: childId,
    eventId: eventId,
    detail: detail,
    preview: preview,
  ),
);

class ShareSheet extends ConsumerStatefulWidget {
  const ShareSheet({
    super.key,
    required this.childId,
    required this.eventId,
    this.detail,
    this.preview,
  });

  final int childId;
  final int eventId;
  final ChildEventDetail? detail;
  final CalendarEvent? preview;

  @override
  ConsumerState<ShareSheet> createState() => _ShareSheetState();
}

class _ShareSheetState extends ConsumerState<ShareSheet> {
  final _boundary = GlobalKey();
  ShareFormat _format = ShareFormat.story;
  bool _photo = false;
  bool _lastName = false;
  bool _busy = false;
  String? _toast;
  Timer? _toastTimer;

  @override
  void dispose() {
    _toastTimer?.cancel();
    super.dispose();
  }

  void _show(String text) {
    _toastTimer?.cancel();
    setState(() => _toast = text);
    _toastTimer = Timer(const Duration(seconds: 2), () {
      if (mounted) setState(() => _toast = null);
    });
  }

  Future<(List<int>, String)> _capture(ChildEventDetail d) async {
    await WidgetsBinding.instance.endOfFrame;
    final box =
        _boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final image = await box.toImage();
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    final who = _childName();
    final rival = d.event.opponentName;
    final name = [
      'ProPlayer',
      ?who,
      if (rival != null) 'vs $rival',
    ].join(' ').replaceAll(RegExp(r'[\\/:*?"<>|]'), '');
    return (data!.buffer.asUint8List(), '$name.png');
  }

  String? _childName() => ref
      .read(childrenProvider)
      .value
      ?.where((c) => c.id == widget.childId)
      .firstOrNull
      ?.firstName;

  Future<void> _run(
    ChildEventDetail d,
    Future<void> Function(List<int> png, String name) action,
  ) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final (png, name) = await _capture(d);
      await action(png, name);
    } catch (_) {
      _show('No se pudo. Intente de nuevo.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _share(ChildEventDetail d, ShareTarget t) =>
      _run(d, (png, name) {
        if (t.package != null) _show('Abriendo ${t.label}…');
        return ref
            .read(shareTargetsProvider)
            .share(Uint8List.fromList(png), name, t);
      });

  Future<void> _save(ChildEventDetail d) => _run(d, (png, name) async {
    final ok = await ref
        .read(shareTargetsProvider)
        .save(Uint8List.fromList(png), name);
    _show(ok ? 'Imagen guardada en la galería' : 'No se pudo guardar.');
  });

  @override
  Widget build(BuildContext context) {
    final detail =
        widget.detail ??
        switch (ref.watch(
          childEventProvider((
            childId: widget.childId,
            eventId: widget.eventId,
          )),
        )) {
          AsyncData(:final value) => value,
          _ => null,
        };
    final child = ref
        .watch(childrenProvider)
        .value
        ?.where((c) => c.id == widget.childId)
        .firstOrNull;
    final photo = ref.watch(localPhotosProvider)[widget.childId];
    final title = 'El partido de ${child?.firstName ?? 'su atleta'}';

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 44,
                      height: 5,
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: PpdColors.line,
                        borderRadius: BorderRadius.circular(3),
                      ),
                    ),
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          title.toUpperCase(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: PpdType.headline(26),
                        ),
                      ),
                      IconButton(
                        tooltip: 'Cerrar',
                        style: IconButton.styleFrom(
                          backgroundColor: PpdColors.paper,
                        ),
                        onPressed: () => Navigator.of(context).pop(),
                        icon: const Icon(Icons.close),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  // Formato: píldoras como la maqueta.
                  Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: PpdColors.paper,
                      borderRadius: BorderRadius.circular(24),
                    ),
                    child: Row(
                      children: [
                        for (final (f, label) in const [
                          (ShareFormat.story, 'Historia 9:16'),
                          (ShareFormat.post, 'Publicación 4:5'),
                        ])
                          Expanded(
                            child: Semantics(
                              button: true,
                              selected: _format == f,
                              child: GestureDetector(
                                onTap: () => setState(() => _format = f),
                                child: AnimatedContainer(
                                  duration: const Duration(milliseconds: 200),
                                  height: 40,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: _format == f
                                        ? PpdColors.ink
                                        : Colors.transparent,
                                    borderRadius: BorderRadius.circular(20),
                                  ),
                                  child: Text(
                                    label,
                                    style: TextStyle(
                                      fontWeight: FontWeight.w700,
                                      color: _format == f
                                          ? Colors.white
                                          : PpdColors.ink,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    height: 248,
                    child: detail == null
                        ? const Center(child: CircularProgressIndicator())
                        : Center(
                            child: Container(
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(14),
                                boxShadow: const [
                                  BoxShadow(
                                    color: Color(0x38000000),
                                    blurRadius: 26,
                                    offset: Offset(0, 12),
                                  ),
                                ],
                              ),
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(14),
                                child: FittedBox(
                                  child: RepaintBoundary(
                                    key: _boundary,
                                    child: ExcludeSemantics(
                                      child: ShareCard(
                                        format: _format,
                                        data: ShareCardData(
                                          detail: detail,
                                          event: mergeShareEvent(
                                            detail.event,
                                            widget.preview,
                                          ),
                                          child: child,
                                          photoPath: _photo ? photo : null,
                                          showLastName: _lastName,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                  ),
                  const SizedBox(height: 10),
                  // Privacidad: por defecto solo el nombre y sin foto.
                  Wrap(
                    alignment: WrapAlignment.center,
                    spacing: 8,
                    children: [
                      if (photo != null)
                        FilterChip(
                          label: const Text('Con foto'),
                          selected: _photo,
                          onSelected: (v) => setState(() => _photo = v),
                        ),
                      FilterChip(
                        label: const Text('Con apellido'),
                        selected: _lastName,
                        onSelected: (v) => setState(() => _lastName = v),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      for (final t in ShareTarget.values)
                        Expanded(
                          child: _Destination(
                            target: t,
                            onTap: detail == null || _busy
                                ? null
                                : () => _share(detail, t),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(52),
                      backgroundColor: PpdColors.ink,
                      shape: const StadiumBorder(),
                    ),
                    onPressed: detail == null || _busy
                        ? null
                        : () => _save(detail),
                    icon: const Icon(Icons.download, color: PpdColors.gold),
                    label: const Text(
                      'Guardar imagen',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 16,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            if (_toast != null)
              Positioned(
                left: 0,
                right: 0,
                bottom: 66,
                child: Semantics(
                  liveRegion: true,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 12,
                    ),
                    decoration: BoxDecoration(
                      color: PpdColors.greenText,
                      borderRadius: BorderRadius.circular(14),
                      boxShadow: const [
                        BoxShadow(color: Color(0x40000000), blurRadius: 24),
                      ],
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.check, color: Colors.white, size: 18),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            _toast!,
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Destination extends StatelessWidget {
  const _Destination({required this.target, required this.onTap});

  final ShareTarget target;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final (BoxDecoration deco, Widget icon) = switch (target) {
      ShareTarget.instagram => (
        const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.bottomLeft,
            end: Alignment.topRight,
            colors: [Color(0xFFF58529), Color(0xFFDD2A7B), Color(0xFF8134AF)],
          ),
        ),
        const Icon(Icons.camera_alt_outlined, color: Colors.white, size: 28),
      ),
      ShareTarget.whatsapp => (
        const BoxDecoration(color: Color(0xFF25D366)),
        const Icon(Icons.chat_outlined, color: Colors.white, size: 28),
      ),
      ShareTarget.facebook => (
        const BoxDecoration(color: Color(0xFF1877F2)),
        const Text(
          'f',
          style: TextStyle(
            color: Colors.white,
            fontSize: 34,
            fontWeight: FontWeight.w800,
            height: 1.2,
          ),
        ),
      ),
      ShareTarget.more => (
        const BoxDecoration(color: PpdColors.paper),
        const Icon(Icons.more_horiz, color: PpdColors.ink, size: 28),
      ),
    };
    return Semantics(
      button: true,
      label: target == ShareTarget.more
          ? 'Más opciones para compartir'
          : 'Compartir en ${target.label}',
      excludeSemantics: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              Container(
                width: 58,
                height: 58,
                alignment: Alignment.center,
                decoration: deco.copyWith(
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x26000000),
                      blurRadius: 14,
                      offset: Offset(0, 6),
                    ),
                  ],
                ),
                child: icon,
              ),
              const SizedBox(height: 6),
              Text(
                target.label,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
