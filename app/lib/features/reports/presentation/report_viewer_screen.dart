import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdfx/pdfx.dart';

import '../../../core/theme/brand_colors.dart';
import '../application/reports_providers.dart';
import '../data/reports_repository.dart';

/// Visor del reporte PDF. Solo se muestra: no hay botones para descargar ni
/// compartir.
class ReportViewerScreen extends ConsumerStatefulWidget {
  const ReportViewerScreen({
    super.key,
    required this.childId,
    required this.reportId,
  });

  final int childId;
  final int reportId;

  @override
  ConsumerState<ReportViewerScreen> createState() => _ReportViewerState();
}

class _ReportViewerState extends ConsumerState<ReportViewerScreen> {
  Report? _report;
  PdfControllerPinch? _pdf;
  Object? _error;
  bool _missing = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _pdf?.dispose();
    super.dispose();
  }

  Future<Report?> _find() async {
    final list = await ref.read(reportsProvider(widget.childId).future);
    return list.where((r) => r.id == widget.reportId).firstOrNull;
  }

  Future<void> _load() async {
    setState(() {
      _error = null;
      _missing = false;
    });
    try {
      var report = await _find();
      if (report == null) {
        if (mounted) setState(() => _missing = true);
        return;
      }
      if (mounted) setState(() => _report = report);
      final load = ref.read(pdfLoaderProvider);
      Uint8List bytes;
      try {
        bytes = await load(report.url);
      } on DioException catch (e) {
        // El enlace firmado dura 15 minutos: si venció, se pide la lista
        // de nuevo y se intenta una vez más.
        final code = e.response?.statusCode;
        if (code != 401 && code != 403 && code != 410) rethrow;
        ref.invalidate(reportsProvider(widget.childId));
        report = await _find();
        if (report == null) {
          if (mounted) setState(() => _missing = true);
          return;
        }
        bytes = await load(report.url);
      }
      if (!mounted) return;
      final old = _pdf;
      setState(() {
        _report = report;
        _pdf = PdfControllerPinch(document: PdfDocument.openData(bytes));
      });
      old?.dispose();
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final pdf = _pdf;
    return Scaffold(
      appBar: AppBar(
        title: Text(_report?.title ?? 'Reporte'),
        titleTextStyle: Theme.of(context).textTheme.titleMedium
            ?.copyWith(fontWeight: FontWeight.w700),
      ),
      backgroundColor: PpdColors.paper,
      body: _missing
          ? const _Message(
              icon: Icons.description_outlined,
              text: 'Este reporte ya no está disponible.',
            )
          : _error != null
          ? _Message(
              icon: Icons.cloud_off,
              text: 'No se pudo abrir el reporte. Revise su conexión.',
              onRetry: _load,
            )
          : pdf == null
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Expanded(
                  child: PdfViewPinch(
                    controller: pdf,
                    builders: PdfViewPinchBuilders<DefaultBuilderOptions>(
                      options: const DefaultBuilderOptions(),
                      documentLoaderBuilder: (_) =>
                          const Center(child: CircularProgressIndicator()),
                      pageLoaderBuilder: (_) =>
                          const Center(child: CircularProgressIndicator()),
                      errorBuilder: (_, _) => _Message(
                        icon: Icons.error_outline,
                        text: 'No se pudo mostrar el reporte.',
                        onRetry: _load,
                      ),
                    ),
                  ),
                ),
                SafeArea(
                  top: false,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: PdfPageNumber(
                      controller: pdf,
                      builder: (_, _, page, pages) => Text(
                        pages == null ? '' : 'Página $page de $pages',
                        style: const TextStyle(color: PpdColors.muted),
                      ),
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.text, this.onRetry});

  final IconData icon;
  final String text;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 48, color: PpdColors.muted),
          const SizedBox(height: 12),
          Text(text, textAlign: TextAlign.center),
          if (onRetry != null) ...[
            const SizedBox(height: 16),
            OutlinedButton(onPressed: onRetry, child: const Text('Reintentar')),
          ],
        ],
      ),
    ),
  );
}
