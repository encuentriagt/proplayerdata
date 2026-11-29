import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/brand_colors.dart';
import '../../../core/theme/typography.dart';
import '../../../core/widgets/sport_icon.dart';
import '../application/reports_providers.dart';
import '../data/reports_repository.dart';

/// Reportes PDF del hijo en su perfil. Si no hay, no se muestra nada.
class ReportsSection extends ConsumerWidget {
  const ReportsSection({super.key, required this.childId});

  final int childId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(reportsProvider(childId)).value ?? const [];
    if (list.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 20),
        Text(
          'REPORTES DEL COACH',
          style: PpdType.label(color: PpdColors.muted),
        ),
        const SizedBox(height: 8),
        for (final r in list)
          ReportTile(
            report: r,
            onTap: () => context.push('/reportes/$childId/${r.id}'),
          ),
      ],
    );
  }
}

class ReportTile extends StatelessWidget {
  const ReportTile({super.key, required this.report, required this.onTap});

  final Report report;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final r = report;
    final palette = sportPalette(r.sportCode ?? 'soccer');
    final meta = [
      r.typeLabel,
      ?periodLabel(r.periodStart, r.periodEnd),
      ?r.teamName,
      ?sizeLabel(r.size),
    ].join(' · ');
    return Card(
      child: ListTile(
        onTap: onTap,
        leading: Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(
            color: palette.soft,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(Icons.picture_as_pdf_outlined, color: palette.text),
        ),
        title: Text(
          r.title,
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
        subtitle: Text(meta),
        trailing: const Icon(Icons.chevron_right),
      ),
    );
  }
}

const _months = [
  'ene.',
  'feb.',
  'mar.',
  'abr.',
  'may.',
  'jun.',
  'jul.',
  'ago.',
  'sep.',
  'oct.',
  'nov.',
  'dic.',
];

/// «1–7 nov.», «28 oct.–3 nov.» o «ene.–nov. 2026».
String? periodLabel(String? start, String? end) {
  final a = start == null ? null : DateTime.tryParse(start);
  final b = end == null ? null : DateTime.tryParse(end);
  if (a == null || b == null) return null;
  if (b.difference(a).inDays > 45) {
    return '${_months[a.month - 1]}–${_months[b.month - 1]} ${b.year}';
  }
  if (a.month == b.month) return '${a.day}–${b.day} ${_months[b.month - 1]}';
  return '${a.day} ${_months[a.month - 1]}–${b.day} ${_months[b.month - 1]}';
}

/// «850 KB», «1,2 MB».
String? sizeLabel(int? bytes) {
  if (bytes == null || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return '${(bytes / 1024).ceil()} KB';
  final mb = (bytes / (1024 * 1024)).toStringAsFixed(1).replaceAll('.', ',');
  return '$mb MB';
}
