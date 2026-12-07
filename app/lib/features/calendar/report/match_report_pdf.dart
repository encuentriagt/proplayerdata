import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;
import 'package:intl/intl.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../../../core/time/guatemala_time.dart';
import '../../children/data/children_models.dart';
import '../data/event_models.dart';
import '../presentation/result_hero.dart';

/// Datos del informe: el detalle del partido del hijo (recién pedido al
/// servidor), el partido (con deporte y colegio) y el hijo.
class MatchReportData {
  const MatchReportData({
    required this.detail,
    required this.event,
    required this.child,
    required this.generatedAt,
  });

  final ChildEventDetail detail;
  final CalendarEvent event;
  final Child? child;
  final DateTime generatedAt;
}

// Colores del reporte de la PC (artefacto «Reporte de asistencia»).
const _ink = PdfColor.fromInt(0xFF201E1D);
const _gray = PdfColor.fromInt(0xFF57524F);
const _soft = PdfColor.fromInt(0xFFB9B4B0);
const _line = PdfColor.fromInt(0xFFD6D3D1);
const _paper = PdfColor.fromInt(0xFFF3F2F2);
const _onInk = PdfColor.fromInt(0xFFF3F2F2);
const _green = PdfColor.fromInt(0xFF25984D);
const _greenText = PdfColor.fromInt(0xFF1F7A3E);
const _gold = PdfColor.fromInt(0xFFD28316);
const _goldLight = PdfColor.fromInt(0xFFF3B54A);
const _blue = PdfColor.fromInt(0xFF0088B0);
const _leather = PdfColor.fromInt(0xFF9A5328);
const _red = PdfColor.fromInt(0xFFB3261E);
const _cardYellow = PdfColor.fromInt(0xFFFACC15);
const _cardRed = PdfColor.fromInt(0xFFDC2626);
const _axisColors = [
  _gold,
  _blue,
  PdfColor.fromInt(0xFF111111),
  _leather,
  _green,
];

class _Fonts {
  _Fonts(this.body, this.semi, this.bold, this.cond);
  final pw.Font body, semi, bold, cond;
}

Future<_Fonts> _loadFonts() async {
  Future<pw.Font> f(String name) async =>
      pw.Font.ttf(await rootBundle.load('assets/fonts/$name'));
  return _Fonts(
    await f('Saira-Regular.ttf'),
    await f('Saira-SemiBold.ttf'),
    await f('Saira-Bold.ttf'),
    await f('SairaExtraCondensed-ExtraBold.ttf'),
  );
}

/// Nombre del archivo: «Informe Ana vs Tigres 2026-12-06.pdf».
String matchReportFileName(MatchReportData data) {
  final e = data.event;
  final when = e.start == null
      ? ''
      : ' ${DateFormat('yyyy-MM-dd').format(e.start!)}';
  final who = data.child?.firstName ?? 'partido';
  final rival = e.opponentName == null ? '' : ' vs ${e.opponentName}';
  return 'Informe $who$rival$when.pdf'.replaceAll(RegExp(r'[\\/:*?"<>|]'), '');
}

/// Arma el informe PDF del partido del hijo (tamaño Carta).
Future<Uint8List> buildMatchReport(MatchReportData data) async {
  final fonts = await _loadFonts();
  final logo = await rootBundle.loadString(
    'assets/brand/proplayer_mark_negative.svg',
  );
  final doc = pw.Document(
    title: matchReportFileName(data).replaceAll('.pdf', ''),
    author: 'ProPlayer Data',
    creator: 'ProPlayer Data',
  );
  final r = _Report(data, fonts, logo);
  doc.addPage(
    pw.MultiPage(
      pageFormat: PdfPageFormat.letter.copyWith(
        marginLeft: 42.5,
        marginRight: 42.5,
        marginTop: 42.5,
        marginBottom: 36,
      ),
      theme: pw.ThemeData.withFont(
        base: fonts.body,
        bold: fonts.bold,
      ).copyWith(defaultTextStyle: pw.TextStyle(font: fonts.body, fontSize: 9)),
      footer: r.footer,
      build: (_) => r.body(),
    ),
  );
  return doc.save();
}

class _Report {
  _Report(this.data, this.f, this.logo);

  final MatchReportData data;
  final _Fonts f;
  final String logo;

  ChildEventDetail get d => data.detail;
  CalendarEvent get e => data.event;

  String get childName => data.child?.fullName ?? 'Su hijo';
  String get school =>
      e.organization?.name ?? data.child?.organization.name ?? '';
  String get teamName => e.team?.name ?? e.teamName ?? '';
  String get rival => e.opponentName ?? 'Rival';
  String get sportCode => e.sport?.code ?? 'soccer';

  ChildTeam? get childTeam =>
      data.child?.teams.where((t) => t.id == e.teamId).firstOrNull;

  pw.TextStyle cond(double size, {PdfColor color = _ink}) =>
      pw.TextStyle(font: f.cond, fontSize: size, color: color, lineSpacing: 0);

  pw.TextStyle text(
    double size, {
    PdfColor color = _ink,
    bool semi = false,
    bool bold = false,
  }) => pw.TextStyle(
    font: bold ? f.bold : (semi ? f.semi : f.body),
    fontSize: size,
    color: color,
  );

  List<pw.Widget> body() => [
    _hero(),
    pw.SizedBox(height: 10),
    _kpis(),
    pw.SizedBox(height: 12),
    _block('Datos del partido', _facts()),
    if (d.stats != null && d.stats!.isNotEmpty) ...[
      pw.SizedBox(height: 12),
      _block('Estadísticas', _stats(), note: '${d.stats!.length} registradas'),
    ],
    if (d.rating != null) ...[
      pw.SizedBox(height: 12),
      _block(
        'Evaluación del partido',
        _rating(d.rating!),
        note: 'Escala 1 a 10',
      ),
    ],
    if (d.timeline.isNotEmpty) ...[
      pw.SizedBox(height: 12),
      _section('Minuto a minuto'),
      _timeline(),
    ],
    pw.SizedBox(height: 10),
    pw.Center(
      child: pw.Text(
        'FIN DEL INFORME · $childName'.toUpperCase(),
        style: cond(9, color: _gray),
      ),
    ),
  ];

  // ── Franja de marca ────────────────────────────────────────────────────
  pw.Widget _brand({double size = 40, double name = 24}) => pw.Row(
    mainAxisSize: pw.MainAxisSize.min,
    children: [
      pw.SvgImage(svg: logo, width: size, height: size),
      pw.SizedBox(width: 8),
      pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        mainAxisSize: pw.MainAxisSize.min,
        children: [
          pw.Text('PROPLAYER', style: cond(name, color: _onInk)),
          pw.Row(
            mainAxisSize: pw.MainAxisSize.min,
            children: [
              pw.Text(
                'DATA',
                style: text(
                  name * .3,
                  color: _onInk,
                  semi: true,
                ).copyWith(letterSpacing: name * .09),
              ),
              pw.SizedBox(width: 3),
              pw.SvgImage(
                svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-5 -5 10 10"><path fill="#D28316" d="M0 -4.8L1.076 -1.481L4.565 -1.483L1.741 .566L2.821 3.883L0 1.83L-2.821 3.883L-1.741 .566L-4.565 -1.483L-1.076 -1.481Z"/></svg>',
                width: name * .3,
                height: name * .3,
              ),
              pw.SizedBox(width: 3),
              pw.Text(
                'EN VIVO',
                style: text(
                  name * .3,
                  color: _onInk,
                  semi: true,
                ).copyWith(letterSpacing: name * .04),
              ),
            ],
          ),
        ],
      ),
    ],
  );

  pw.Widget _chip(String label, String value) => pw.Container(
    padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 2),
    decoration: pw.BoxDecoration(
      // Radio = media altura: uno mayor dibuja arcos fuera de la etiqueta.
      borderRadius: pw.BorderRadius.circular(7),
      border: pw.Border.all(color: PdfColor(0.95, 0.95, 0.95, .35), width: .75),
    ),
    child: pw.RichText(
      text: pw.TextSpan(
        children: [
          pw.TextSpan(
            text: '$label  ',
            style: text(8, color: _soft),
          ),
          pw.TextSpan(
            text: value,
            style: text(8, color: _onInk, semi: true),
          ),
        ],
      ),
    ),
  );

  pw.Widget _hero() {
    final start = e.start;
    final initials = school
        .split(RegExp(r'\s+'))
        .where((w) => w.length > 2 || w == w.toUpperCase())
        .take(2)
        .map((w) => w.isEmpty ? '' : w[0].toUpperCase())
        .join();
    return pw.Container(
      padding: const pw.EdgeInsets.fromLTRB(16, 13, 16, 12),
      decoration: pw.BoxDecoration(
        color: _ink,
        borderRadius: pw.BorderRadius.circular(6),
      ),
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              _brand(),
              pw.Row(
                children: [
                  pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.end,
                    children: [
                      pw.Text('Informe de', style: text(7, color: _soft)),
                      pw.Text(
                        childName,
                        style: text(10, color: _onInk, semi: true),
                      ),
                      if (school.isNotEmpty)
                        pw.Text(school, style: text(7, color: _soft)),
                    ],
                  ),
                  pw.SizedBox(width: 7),
                  pw.Container(
                    width: 26,
                    height: 26,
                    alignment: pw.Alignment.center,
                    decoration: pw.BoxDecoration(
                      color: _greenText,
                      shape: pw.BoxShape.circle,
                      border: pw.Border.all(color: _onInk, width: 1.25),
                    ),
                    child: pw.Text(
                      initials.isEmpty ? 'PP' : initials,
                      style: cond(11, color: PdfColors.white),
                    ),
                  ),
                ],
              ),
            ],
          ),
          pw.SizedBox(height: 14),
          pw.Text(
            'INFORME DEL PARTIDO',
            style: cond(31, color: PdfColors.white),
          ),
          pw.Text(
            '${teamName.isEmpty ? '' : '$teamName '}vs $rival'.toUpperCase(),
            style: cond(18, color: _goldLight),
          ),
          pw.SizedBox(height: 6),
          pw.SizedBox(
            width: 80,
            child: pw.Column(
              children: [
                for (final c in [_green, _goldLight, _blue]) ...[
                  pw.Container(height: 3, color: c),
                  pw.SizedBox(height: 2),
                ],
              ],
            ),
          ),
          pw.SizedBox(height: 9),
          pw.Row(
            crossAxisAlignment: pw.CrossAxisAlignment.center,
            children: [
              pw.Expanded(
                child: pw.Wrap(
                  spacing: 5,
                  runSpacing: 4,
                  children: [
                    if (e.sport != null) _chip('Deporte', e.sport!.name),
                    if (teamName.isNotEmpty) _chip('Equipo', teamName),
                    if (start != null)
                      _chip(
                        'Fecha',
                        '${GuatemalaTime.longDate(start)}, ${GuatemalaTime.time(start)}',
                      ),
                  ],
                ),
              ),
              pw.Text(
                'Generado el ${DateFormat("d 'de' MMM y, HH:mm", 'es').format(GuatemalaTime.toLocal(data.generatedAt))}',
                style: text(7.5, color: _soft),
              ),
            ],
          ),
        ],
      ),
    );
  }

  // ── Indicadores ────────────────────────────────────────────────────────
  int _stat(String code) =>
      d.stats
          ?.where((s) => s.code == code)
          .fold<int>(0, (a, s) => a + s.value) ??
      0;

  pw.Widget _kpi(
    String label,
    String value, {
    String? sub,
    bool dark = false,
    PdfColor? color,
    pw.Widget? extra,
  }) => pw.Expanded(
    child: pw.Container(
      padding: const pw.EdgeInsets.fromLTRB(9, 7, 9, 8),
      decoration: pw.BoxDecoration(
        color: dark ? _ink : _paper,
        borderRadius: pw.BorderRadius.circular(5),
        border: pw.Border.all(color: dark ? _ink : _line, width: .75),
      ),
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          pw.Text(
            label,
            style: text(7.5, color: dark ? _soft : _gray, semi: true),
          ),
          pw.SizedBox(height: 3),
          pw.Row(
            children: [
              pw.Text(
                value,
                style: cond(28, color: color ?? (dark ? _goldLight : _ink)),
              ),
              if (extra != null) ...[pw.SizedBox(width: 6), extra],
            ],
          ),
          if (sub != null)
            pw.Text(sub, style: text(7.5, color: dark ? _soft : _gray)),
        ],
      ),
    ),
  );

  pw.Widget _card(PdfColor color, {double w = 7, double h = 10}) =>
      pw.Transform.rotate(
        angle: -.2,
        child: pw.Container(
          width: w,
          height: h,
          decoration: pw.BoxDecoration(
            color: color,
            borderRadius: pw.BorderRadius.circular(1.2),
          ),
        ),
      );

  pw.Widget _kpis() {
    final score = e.hasResult ? '${e.scoreUs} – ${e.scoreThem}' : '—';
    final outcome = e.hasResult || e.forfeit != null
        ? switch (outcomeOf(
            e,
            shootoutUs: d.shootoutUs,
            shootoutThem: d.shootoutThem,
          )) {
            MatchOutcome.won => 'Ganaron',
            MatchOutcome.lost => 'Perdieron',
            MatchOutcome.draw => 'Empate',
          }
        : 'Sin resultado';
    final minutes = d.played?.minutesPlayed;
    final role = d.played == null
        ? (d.attendance?.label ?? 'Sin datos')
        : (d.played!.isStarter ? 'Titular' : 'Suplente');
    final isBasket = sportCode == 'basketball';
    final points =
        _stat('point_1') + 2 * _stat('point_2') + 3 * _stat('point_3');
    final yellow = _stat('yellow_card'), red = _stat('red_card');
    return pw.Row(
      children: [
        _kpi(
          'Resultado',
          score,
          dark: true,
          sub: [
            outcome,
            if (e.forfeitLabel != null) e.forfeitLabel!,
            if (d.hasShootout) 'Penales ${d.shootoutUs}–${d.shootoutThem}',
          ].join(' · '),
        ),
        pw.SizedBox(width: 7),
        _kpi(
          'Tiempo jugado',
          minutes == null ? '—' : "$minutes'",
          sub: role,
          color: _greenText,
        ),
        pw.SizedBox(width: 7),
        isBasket
            ? _kpi('Puntos', '$points', sub: 'anotados')
            : _kpi(
                'Goles · asistencias',
                '${_stat('goal')} · ${_stat('assist')}',
                sub: 'en el partido',
              ),
        pw.SizedBox(width: 7),
        _kpi(
          'Tarjetas',
          '${yellow + red}',
          sub:
              '$yellow amarilla${yellow == 1 ? '' : 's'} · $red roja${red == 1 ? '' : 's'}',
          color: red > 0 ? _red : _ink,
          extra: pw.Row(
            children: [
              _card(_cardYellow),
              pw.SizedBox(width: 3),
              _card(_cardRed),
            ],
          ),
        ),
      ],
    );
  }

  // ── Secciones ──────────────────────────────────────────────────────────
  /// Título con su contenido: si no cabe, pasan juntos a la hoja siguiente.
  pw.Widget _block(String title, pw.Widget child, {String? note}) =>
      pw.Inseparable(
        child: pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.stretch,
          children: [
            _section(title, note: note),
            child,
          ],
        ),
      );

  pw.Widget _section(String title, {String? note}) => pw.Padding(
    padding: const pw.EdgeInsets.only(bottom: 6),
    child: pw.Row(
      mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
      crossAxisAlignment: pw.CrossAxisAlignment.end,
      children: [
        pw.Text(title.toUpperCase(), style: cond(15)),
        if (note != null) pw.Text(note, style: text(7.5, color: _gray)),
      ],
    ),
  );

  pw.Widget _facts() {
    final start = e.start;
    final c = d.callup;
    final team = childTeam;
    final rows = <(String, String)>[
      (
        'Jugador',
        [
          childName,
          if (team?.jerseyNumber != null && team!.jerseyNumber!.isNotEmpty)
            'Dorsal ${team.jerseyNumber}',
          if (team?.position != null) team!.position!.name,
        ].join(' · '),
      ),
      ('Partido', '${teamName.isEmpty ? 'Equipo' : teamName} vs $rival'),
      if (start != null)
        (
          'Fecha y hora',
          '${GuatemalaTime.longDate(start)}, ${GuatemalaTime.time(start)}',
        ),
      if (e.location != null && e.location!.isNotEmpty) ('Lugar', e.location!),
      if (e.homeAwayLabel != null) ('Condición', e.homeAwayLabel!),
      (
        'Convocatoria',
        c == null
            ? 'No convocado'
            : [
                c.statusLabel,
                if (c.isCalled) c.responseLabel,
                if (c.response == 'confirmed' &&
                    (c.transportTo != null || c.transportFrom != null))
                  'Va: ${transportLabel(c.transportTo, c.transportToOther)} · '
                      'Regresa: ${transportLabel(c.transportFrom, c.transportFromOther)}',
              ].join(' · '),
      ),
      if (d.attendance != null)
        (
          'Asistencia',
          [
            d.attendance!.label,
            if (d.attendance!.note != null && d.attendance!.note!.isNotEmpty)
              d.attendance!.note!,
          ].join(' · '),
        ),
      if (d.played != null)
        (
          'Participación',
          [
            d.played!.isStarter ? 'Titular' : 'Suplente',
            if (d.played!.minutesPlayed != null)
              '${d.played!.minutesPlayed} minutos jugados',
          ].join(' · '),
        ),
      if (e.hasResult)
        (
          'Marcador',
          '${e.scoreUs} – ${e.scoreThem}${e.forfeitLabel == null ? '' : ' · ${e.forfeitLabel}'}',
        ),
      if (d.hasShootout)
        (
          'Penales',
          [
            'Tanda ${d.shootoutUs} – ${d.shootoutThem}',
            if ((d.childShotsTaken ?? 0) > 0)
              'cobró ${d.childShotsTaken}, anotó ${d.childShotsScored ?? 0}',
          ].join(' · '),
        ),
    ];
    return pw.Container(
      decoration: pw.BoxDecoration(
        borderRadius: pw.BorderRadius.circular(5),
        border: pw.Border.all(color: _line, width: .75),
      ),
      child: pw.Column(
        children: [
          for (var i = 0; i < rows.length; i++)
            pw.Container(
              padding: const pw.EdgeInsets.symmetric(
                horizontal: 9,
                vertical: 4,
              ),
              decoration: pw.BoxDecoration(
                color: i.isEven ? null : _paper,
                border: i == rows.length - 1
                    ? null
                    : const pw.Border(
                        bottom: pw.BorderSide(
                          color: PdfColor.fromInt(0xFFECEAE8),
                          width: .5,
                        ),
                      ),
              ),
              child: pw.Row(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.SizedBox(
                    width: 96,
                    child: pw.Text(
                      rows[i].$1,
                      style: text(8, color: _gray, semi: true),
                    ),
                  ),
                  pw.Expanded(child: pw.Text(rows[i].$2, style: text(9))),
                ],
              ),
            ),
        ],
      ),
    );
  }

  /// Ícono a color por código de estadística (mismo criterio que la App).
  pw.Widget _icon(String? code, {double size = 13}) {
    if (code == 'yellow_card' || code == 'red_card') {
      return _card(
        code == 'red_card' ? _cardRed : _cardYellow,
        w: size * .6,
        h: size * .85,
      );
    }
    // Mismos íconos que la App (StatIcon), dibujados en SVG: la fuente de
    // íconos de Material no se puede incrustar en el PDF.
    const green = '#1F7A3E', red = '#DC2626', gold = '#D28316';
    String ball(String c) =>
        '<circle cx="12" cy="12" r="9" fill="none" stroke="$c" stroke-width="2"/>'
        '<path d="M12 7.5L16 10.4L14.5 15.1L9.5 15.1L8 10.4Z" fill="$c"/>';
    final body = switch (code) {
      'goal' => ball(green),
      'own_goal' => ball(red),
      'assist' =>
        '<path d="M6 18L17 7M9 7L17 7L17 15" fill="none" stroke="$green" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
      'goal_conceded' =>
        '<path d="M3 20L3 5L21 5L21 20M3 10L21 10M3 15L21 15M8 5L8 20M13 5L13 20M18 5L18 20" fill="none" stroke="$red" stroke-width="1.6"/>',
      'save' =>
        '<path d="M7 21L7 14L5 11L5 7L8 7L8 10L8 4L11 4L11 10L11 3L14 3L14 10L14 5L17 5L17 14L15 21Z" fill="$green"/>',
      'point_1' || 'point_2' || 'point_3' =>
        '<circle cx="12" cy="12" r="9" fill="$gold"/><path d="M3 12L21 12M12 3L12 21M6 5.5C9 8.5 9 15.5 6 18.5M18 5.5C15 8.5 15 15.5 18 18.5" fill="none" stroke="#201E1D" stroke-width="1.2"/>',
      'sub_in' => '<path d="M14 4L19 4L19 20L14 20M3 12L14 12M10 8L14 12L10 16" fill="none" stroke="#25984D" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
      'sub_out' =>
        '<path d="M10 4L5 4L5 20L10 20M10 12L21 12M17 8L21 12L17 16" fill="none" stroke="$red" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
      _ =>
        '<path d="M12 2.5L14.9 8.7L21.5 9.4L16.5 13.9L17.9 20.5L12 17.2L6.1 20.5L7.5 13.9L2.5 9.4L9.1 8.7Z" fill="$gold"/>',
    };
    return pw.SvgImage(
      svg:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">$body</svg>',
      width: size,
      height: size,
    );
  }

  pw.Widget _stats() => pw.Wrap(
    spacing: 7,
    runSpacing: 7,
    children: [
      for (final s in d.stats!)
        pw.Container(
          width: 123,
          padding: const pw.EdgeInsets.fromLTRB(8, 6, 8, 6),
          decoration: pw.BoxDecoration(
            color: _paper,
            borderRadius: pw.BorderRadius.circular(5),
            border: pw.Border.all(color: _line, width: .75),
          ),
          child: pw.Row(
            children: [
              pw.SizedBox(
                width: 16,
                height: 16,
                child: pw.Center(child: _icon(s.code, size: 14)),
              ),
              pw.SizedBox(width: 6),
              pw.Text('${s.value}', style: cond(18)),
              pw.SizedBox(width: 5),
              pw.Expanded(
                child: pw.Text(s.name, style: text(8, semi: true), maxLines: 2),
              ),
            ],
          ),
        ),
    ],
  );

  // ── Evaluación (igual a la App: radar y barras) ────────────────────────
  pw.Widget _rating(MatchRating rating) {
    final axes = rating.axes;
    const w = 236.0, h = w * 256 / 296, s = w / 296;
    const cx = 144 * s, cy = 128 * s, rr = 84 * s;
    final n = axes.length;
    PdfPoint at(int i, double r) {
      final a = -math.pi / 2 + 2 * math.pi * i / n;
      return PdfPoint(cx + math.cos(a) * r, cy + math.sin(a) * r);
    }

    void poly(PdfGraphics g, double Function(int) r) {
      for (var i = 0; i < n; i++) {
        final p = at(i, r(i));
        // El lienzo del PDF tiene el origen abajo: se invierte la y.
        i == 0 ? g.moveTo(p.x, h - p.y) : g.lineTo(p.x, h - p.y);
      }
      g.closePath();
    }

    final chart = pw.CustomPaint(
      size: const PdfPoint(w, h),
      painter: (g, _) {
        if (n < 3) return;
        g
          ..setFillColor(_paper)
          ..setStrokeColor(const PdfColor.fromInt(0xFFBDB8B4))
          ..setLineWidth(1.2);
        poly(g, (_) => rr);
        g.fillAndStrokePath();
        g
          ..setStrokeColor(const PdfColor.fromInt(0xFFDAD6D3))
          ..setLineWidth(.8);
        for (final k in [4, 3, 2, 1]) {
          g.setLineDashPattern(k == 3 ? const [] : const [2.4, 2.4]);
          poly(g, (_) => rr * k / 5);
          g.strokePath();
        }
        g.setLineDashPattern(const []);
        for (var i = 0; i < n; i++) {
          final p = at(i, rr);
          g
            ..moveTo(cx, h - cy)
            ..lineTo(p.x, h - p.y)
            ..strokePath();
        }
        double r(int i) => rr * ((axes[i].$2 ?? 0) / 10).clamp(0.0, 1.0);
        g
          ..setFillColor(const PdfColor(37 / 255, 152 / 255, 77 / 255, .28))
          ..setStrokeColor(_greenText)
          ..setLineWidth(2)
          ..setLineJoin(PdfLineJoin.round);
        poly(g, r);
        g.fillAndStrokePath();
        for (var i = 0; i < n; i++) {
          final p = at(i, r(i));
          g
            ..setFillColor(PdfColors.white)
            ..setStrokeColor(_axisColors[i % 5])
            ..setLineWidth(2.4)
            ..drawEllipse(p.x, h - p.y, 4.4 * s / .8, 4.4 * s / .8)
            ..fillAndStrokePath();
        }
      },
    );

    // Nombre y valor de cada eje, como en la App.
    final labels = <pw.Widget>[];
    for (var i = 0; i < n; i++) {
      final a = -math.pi / 2 + 2 * math.pi * i / n;
      final dx = math.cos(a), dy = math.sin(a);
      final v = at(i, rr);
      final color = _axisColors[i % 5];
      final col = pw.Column(
        crossAxisAlignment: dx.abs() < .2
            ? pw.CrossAxisAlignment.center
            : (dx > 0
                  ? pw.CrossAxisAlignment.start
                  : pw.CrossAxisAlignment.end),
        children: [
          pw.Text(
            axes[i].$1,
            style: text(
              8.8 * .9,
              color: const PdfColor.fromInt(0xFF3A3735),
              semi: true,
            ),
          ),
          pw.Text('${axes[i].$2 ?? '—'}', style: cond(12, color: color)),
        ],
      );
      const bw = 80.0;
      if (dx.abs() < .2) {
        labels.add(
          pw.Positioned(
            left: v.x - bw / 2 + 15,
            top: v.y - 30 * s - 12 + 3,
            child: pw.SizedBox(width: bw, child: col),
          ),
        );
      } else {
        final x = v.x + (dy < 0 ? 9 : 3) * dx.sign;
        final top = dy < 0 ? v.y - 16 : v.y + 6;
        labels.add(
          pw.Positioned(
            left: (dx > 0 ? x : x - bw) + 15,
            top: top + 3,
            child: pw.SizedBox(width: bw, child: col),
          ),
        );
      }
    }

    final bars = pw.Column(
      children: [
        for (var i = 0; i < n; i++) ...[
          if (i > 0) pw.SizedBox(height: 7),
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text(axes[i].$1, style: text(9)),
              pw.Text(
                axes[i].$2 == null ? '—' : '${axes[i].$2}/10',
                style: text(9, bold: true),
              ),
            ],
          ),
          pw.SizedBox(height: 2),
          pw.Stack(
            children: [
              pw.Container(
                height: 6,
                decoration: pw.BoxDecoration(
                  color: const PdfColor.fromInt(0xFFE7E5E4),
                  borderRadius: pw.BorderRadius.circular(3),
                ),
              ),
              if ((axes[i].$2 ?? 0) > 0)
                pw.LayoutBuilder(
                  builder: (context, box) => pw.Container(
                    width:
                        (box?.maxWidth ?? 200) *
                        ((axes[i].$2 ?? 0) / 10).clamp(0.0, 1.0),
                    height: 6,
                    decoration: pw.BoxDecoration(
                      color: _axisColors[i % 5],
                      borderRadius: pw.BorderRadius.circular(3),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ],
    );

    return pw.Container(
      padding: const pw.EdgeInsets.fromLTRB(10, 8, 12, 8),
      decoration: pw.BoxDecoration(
        borderRadius: pw.BorderRadius.circular(5),
        border: pw.Border.all(color: _line, width: .75),
      ),
      child: pw.Row(
        children: [
          pw.SizedBox(
            width: w + 30,
            height: h + 6,
            child: pw.Stack(
              overflow: pw.Overflow.visible,
              children: [
                pw.Positioned(left: 15, top: 3, child: chart),
                ...labels,
              ],
            ),
          ),
          pw.SizedBox(width: 14),
          pw.Expanded(child: bars),
        ],
      ),
    );
  }

  pw.Widget _timeline() => pw.Container(
    decoration: pw.BoxDecoration(
      borderRadius: pw.BorderRadius.circular(5),
      border: pw.Border.all(color: _line, width: .75),
    ),
    child: pw.Column(
      children: [
        for (var i = 0; i < d.timeline.length; i++)
          pw.Container(
            padding: const pw.EdgeInsets.symmetric(horizontal: 9, vertical: 4),
            decoration: i == d.timeline.length - 1
                ? null
                : const pw.BoxDecoration(
                    border: pw.Border(
                      bottom: pw.BorderSide(
                        color: PdfColor.fromInt(0xFFECEAE8),
                        width: .5,
                      ),
                    ),
                  ),
            child: pw.Row(
              children: [
                pw.SizedBox(
                  width: 40,
                  child: pw.Text(
                    d.timeline[i].minute == null
                        ? ''
                        : "${d.timeline[i].minute}'",
                    style: cond(14),
                  ),
                ),
                pw.SizedBox(
                  width: 18,
                  height: 16,
                  child: pw.Center(
                    child: _icon(
                      d.timeline[i].type == 'stat'
                          ? d.timeline[i].statCode
                          : d.timeline[i].type,
                    ),
                  ),
                ),
                pw.SizedBox(width: 6),
                pw.Expanded(
                  child: pw.Text(
                    d.timeline[i].label,
                    style: text(9, semi: true),
                  ),
                ),
                if (d.timeline[i].period != null)
                  pw.Text(
                    '${d.timeline[i].period}.º tiempo',
                    style: text(7.5, color: _gray),
                  ),
              ],
            ),
          ),
      ],
    ),
  );

  // ── Pie ────────────────────────────────────────────────────────────────
  pw.Widget footer(pw.Context context) => pw.Container(
    padding: const pw.EdgeInsets.only(top: 5),
    decoration: const pw.BoxDecoration(
      border: pw.Border(top: pw.BorderSide(color: _line, width: .5)),
    ),
    child: pw.Row(
      children: [
        pw.Expanded(
          child: pw.Text(
            [
              school,
              '$teamName vs $rival',
            ].where((s) => s.isNotEmpty).join(' · '),
            style: text(7.5, color: _gray),
            maxLines: 1,
          ),
        ),
        pw.Container(
          width: 12,
          height: 12,
          padding: const pw.EdgeInsets.all(1),
          decoration: pw.BoxDecoration(
            color: _ink,
            borderRadius: pw.BorderRadius.circular(2),
          ),
          child: pw.SvgImage(svg: logo),
        ),
        pw.SizedBox(width: 4),
        pw.Text('PROPLAYER DATA · ppdguate.com', style: cond(9)),
        pw.Expanded(
          child: pw.Text(
            'Página ${context.pageNumber} de ${context.pagesCount}',
            style: text(7.5, color: _gray),
            textAlign: pw.TextAlign.right,
          ),
        ),
      ],
    ),
  );
}
