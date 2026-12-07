import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../../core/theme/brand_colors.dart';
import '../../children/application/children_providers.dart';
import '../../children/application/local_photos.dart';
import '../data/event_models.dart';
import 'share_card.dart';

/// Comparte la imagen en PNG (hoja de Android: Instagram, WhatsApp,
/// Facebook…). Se puede cambiar en las pruebas.
typedef ImageSharer = Future<void> Function(Uint8List png, String name);

final imageSharerProvider = Provider<ImageSharer>(
  (ref) => (png, name) async {
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/$name');
    await file.writeAsBytes(png, flush: true);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'image/png', name: name)],
      ),
    );
  },
);

/// Se puede compartir el resultado: es un partido con resultado publicado
/// (o ganado/perdido por default).
bool canShareMatch(ChildEventDetail d) =>
    d.event.isMatch &&
    !d.event.isCancelled &&
    (d.event.hasResult || d.event.forfeit != null);

/// Vista previa de la imagen para redes, con opciones de privacidad: por
/// defecto solo el nombre y sin foto (son menores).
class ShareMatchScreen extends ConsumerStatefulWidget {
  const ShareMatchScreen({
    super.key,
    required this.detail,
    required this.childId,
    this.preview,
  });

  final ChildEventDetail detail;
  final int childId;
  final CalendarEvent? preview;

  @override
  ConsumerState<ShareMatchScreen> createState() => _ShareMatchState();
}

class _ShareMatchState extends ConsumerState<ShareMatchScreen> {
  final _boundary = GlobalKey();
  ShareFormat _format = ShareFormat.story;
  bool _photo = false;
  bool _lastName = false;
  bool _busy = false;

  CalendarEvent get _event {
    final e = widget.detail.event, p = widget.preview;
    if (p == null) return e;
    return e.copyWith(
      sport: e.sport ?? p.sport,
      team: e.team ?? p.team,
      teamName: e.teamName ?? p.teamName,
      organization: e.organization ?? p.organization,
    );
  }

  Future<void> _share() async {
    setState(() => _busy = true);
    try {
      await WidgetsBinding.instance.endOfFrame;
      final box =
          _boundary.currentContext!.findRenderObject()!
              as RenderRepaintBoundary;
      final image = await box.toImage();
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      image.dispose();
      final e = _event;
      final who = ref
          .read(childrenProvider)
          .value
          ?.where((c) => c.id == widget.childId)
          .firstOrNull
          ?.firstName;
      final name = [
        'ProPlayer',
        ?who,
        if (e.opponentName != null) 'vs ${e.opponentName}',
      ].join(' ').replaceAll(RegExp(r'[\\/:*?"<>|]'), '');
      await ref.read(imageSharerProvider)(
        bytes!.buffer.asUint8List(),
        '$name.png',
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No se pudo compartir la imagen.')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final child = ref
        .watch(childrenProvider)
        .value
        ?.where((c) => c.id == widget.childId)
        .firstOrNull;
    final photo = ref.watch(localPhotosProvider)[widget.childId];
    final data = ShareCardData(
      detail: widget.detail,
      event: _event,
      child: child,
      photoPath: _photo ? photo : null,
      showLastName: _lastName,
    );
    return Scaffold(
      backgroundColor: PpdColors.paper,
      appBar: AppBar(title: const Text('Compartir en redes')),
      body: Column(
        children: [
          Expanded(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
              child: Center(
                child: Semantics(
                  label: 'Vista previa de la imagen (${_format.label})',
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: FittedBox(
                      child: RepaintBoundary(
                        key: _boundary,
                        child: ExcludeSemantics(
                          child: ShareCard(data: data, format: _format),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SegmentedButton<ShareFormat>(
                    segments: [
                      for (final f in ShareFormat.values)
                        ButtonSegment(value: f, label: Text(f.label)),
                    ],
                    selected: {_format},
                    onSelectionChanged: (s) =>
                        setState(() => _format = s.first),
                  ),
                  const SizedBox(height: 4),
                  if (photo != null)
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Incluir la foto'),
                      value: _photo,
                      onChanged: (v) => setState(() => _photo = v),
                    ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Incluir el apellido'),
                    value: _lastName,
                    onChanged: (v) => setState(() => _lastName = v),
                  ),
                  const SizedBox(height: 4),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(52),
                    ),
                    onPressed: _busy ? null : _share,
                    icon: const Icon(Icons.share),
                    label: const Text('Compartir imagen'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
