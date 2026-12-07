import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdfx/pdfx.dart';
import 'package:share_plus/share_plus.dart';

import '../../../core/theme/brand_colors.dart';
import '../../../core/widgets/motion.dart';
import '../../children/application/children_providers.dart';
import '../application/calendar_providers.dart';
import '../data/event_models.dart';
import 'match_report_pdf.dart';

/// Guarda o comparte el PDF (Android abre «Compartir»: Archivos, Drive,
/// WhatsApp, correo…). Se puede cambiar en las pruebas.
typedef ReportSharer = Future<void> Function(Uint8List bytes, String name);

final reportSharerProvider = Provider<ReportSharer>(
  (ref) => (bytes, name) async {
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/$name');
    await file.writeAsBytes(bytes, flush: true);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'application/pdf', name: name)],
        title: name.replaceAll('.pdf', ''),
      ),
    );
  },
);

/// El partido está terminado y el coach ya llenó la ficha.
bool canDownloadMatchReport(ChildEventDetail d) =>
    d.event.isMatch &&
    !d.event.isCancelled &&
    (d.event.hasResult ||
        d.event.forfeit != null ||
        d.event.status == 'finished') &&
    d.stats != null;

/// Informe PDF del partido del hijo: la App lo arma al pedirlo, con los
/// datos recién traídos del servidor, y se puede guardar o compartir.
class MatchReportScreen extends ConsumerStatefulWidget {
  const MatchReportScreen({
    super.key,
    required this.childId,
    required this.eventId,
    this.preview,
  });

  final int childId;
  final int eventId;

  /// El partido del calendario (trae deporte, equipo y colegio).
  final CalendarEvent? preview;

  @override
  ConsumerState<MatchReportScreen> createState() => _MatchReportState();
}

class _MatchReportState extends ConsumerState<MatchReportScreen> {
  Uint8List? _bytes;
  String? _name;
  PdfControllerPinch? _pdf;
  Object? _error;
  bool _sharing = false;

  @override
  void initState() {
    super.initState();
    // Después del primer cuadro: pedir datos cambia proveedores.
    WidgetsBinding.instance.addPostFrameCallback((_) => _build());
  }

  @override
  void dispose() {
    _pdf?.dispose();
    super.dispose();
  }

  Future<void> _build() async {
    setState(() => _error = null);
    try {
      // Siempre lo último del servidor (puede haber una ficha corregida).
      final detail = await ref.refresh(
        childEventProvider((childId: widget.childId, eventId: widget.eventId))
            .future,
      );
      final children = await ref.read(childrenProvider.future);
      final p = widget.preview;
      final event = p == null
          ? detail.event
          : detail.event.copyWith(
              sport: detail.event.sport ?? p.sport,
              team: detail.event.team ?? p.team,
              teamName: detail.event.teamName ?? p.teamName,
              organization: detail.event.organization ?? p.organization,
              location: detail.event.location ?? p.location,
              homeAway: detail.event.homeAway ?? p.homeAway,
            );
      final data = MatchReportData(
        detail: detail,
        event: event,
        child: children.where((c) => c.id == widget.childId).firstOrNull,
        generatedAt: DateTime.now(),
      );
      final bytes = await buildMatchReport(data);
      if (!mounted) return;
      final old = _pdf;
      setState(() {
        _bytes = bytes;
        _name = matchReportFileName(data);
        _pdf = inTests
            ? null
            : PdfControllerPinch(document: PdfDocument.openData(bytes));
      });
      old?.dispose();
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _share() async {
    final bytes = _bytes, name = _name;
    if (bytes == null || name == null) return;
    setState(() => _sharing = true);
    try {
      await ref.read(reportSharerProvider)(bytes, name);
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No se pudo guardar el informe.')),
        );
      }
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ready = _bytes != null;
    return Scaffold(
      backgroundColor: PpdColors.paper,
      appBar: AppBar(
        title: const Text('Informe del partido'),
        actions: [
          if (ready)
            IconButton(
              tooltip: 'Guardar o compartir',
              onPressed: _sharing ? null : _share,
              icon: const Icon(Icons.ios_share),
            ),
        ],
      ),
      body: _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.cloud_off,
                      size: 48,
                      color: PpdColors.muted,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'No se pudo armar el informe. Revise su conexión.',
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: _build,
                      child: const Text('Intentar de nuevo'),
                    ),
                  ],
                ),
              ),
            )
          : !ready
          ? const Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 12),
                  Text('Armando el informe…'),
                ],
              ),
            )
          : Column(
              children: [
                Expanded(
                  child: _pdf == null
                      ? Center(child: Text(_name ?? ''))
                      : PdfViewPinch(controller: _pdf!),
                ),
                SafeArea(
                  top: false,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(52),
                      ),
                      onPressed: _sharing ? null : _share,
                      icon: const Icon(Icons.download),
                      label: const Text('Guardar o compartir PDF'),
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
