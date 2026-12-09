import 'dart:io';
import 'dart:math' as math;

import 'package:flutter_svg/flutter_svg.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/typography.dart';
import '../../../core/widgets/sport_icon.dart';
import '../../children/data/children_models.dart';
import '../data/event_models.dart';
import '../presentation/result_hero.dart';

/// Formato de la imagen para redes (maqueta v3 · «Redes»).
enum ShareFormat {
  story(1080, 1920, 'Historia'),
  post(1080, 1350, 'Publicación');

  const ShareFormat(this.width, this.height, this.label);
  final double width, height;
  final String label;
}

/// Lo que se muestra en la imagen.
class ShareCardData {
  const ShareCardData({
    required this.detail,
    required this.event,
    required this.child,
    this.photoPath,
    this.showLastName = false,
  });

  final ChildEventDetail detail;
  final CalendarEvent event;
  final Child? child;

  /// Foto local del hijo; null = silueta del deporte.
  final String? photoPath;
  final bool showLastName;
}

const _gold = Color(0xFFF3B54A);
const _ink = Color(0xFF201E1D);
const _paper = Color(0xFFF3F2F2);
const _green = Color(0xFF25984D);
const _greenText = Color(0xFF1F7A3E);
const _blue = Color(0xFF0088B0);
const _blueText = Color(0xFF006F8F);
const _muted = Color(0xFF6B6560);

/// Imagen para compartir el resultado del partido en redes, igual a la
/// maqueta: se dibuja a tamaño real (1080 px de ancho) y se guarda en PNG.
class ShareCard extends StatelessWidget {
  const ShareCard({super.key, required this.data, required this.format});

  final ShareCardData data;
  final ShareFormat format;

  bool get _story => format == ShareFormat.story;

  /// Escala de la publicación respecto a la historia (como la maqueta).
  double get _k => _story ? 1 : .78;

  @override
  Widget build(BuildContext context) {
    final d = data.detail, e = data.event;
    final outcome = outcomeOf(
      e,
      shootoutUs: d.shootoutUs,
      shootoutThem: d.shootoutThem,
    );
    final colors = switch (outcome) {
      MatchOutcome.won => const [
        Color(0xFF2FA65B),
        _greenText,
        Color(0xFF0E2618),
      ],
      MatchOutcome.lost => const [Color(0xFF3A3735), _ink, Color(0xFF0E0D0C)],
      MatchOutcome.draw => const [
        Color(0xFF0B9BC6),
        _blueText,
        Color(0xFF0B2A36),
      ],
    };
    final code = e.sport?.code ?? 'soccer';
    final pad = _story
        ? const EdgeInsets.fromLTRB(80, 250, 80, 250)
        : const EdgeInsets.all(64);

    return MediaQuery(
      data: const MediaQueryData(textScaler: TextScaler.noScaling),
      child: DefaultTextStyle(
        style: const TextStyle(
          fontFamily: PpdType.body,
          color: Colors.white,
          decoration: TextDecoration.none,
        ),
        child: SizedBox(
          width: format.width,
          height: format.height,
          child: DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: const Alignment(-.5, -1),
                end: const Alignment(.5, 1),
                colors: colors,
                stops: const [0, .42, 1],
              ),
            ),
            child: Stack(
              clipBehavior: Clip.hardEdge,
              children: [
                Positioned.fill(
                  child: CustomPaint(
                    painter: _FieldPainter(basketball: code == 'basketball'),
                  ),
                ),
                if (sportSilhouetteAsset(code) != null)
                  Positioned(
                    right: -140,
                    bottom: format.height * .2,
                    child: Opacity(
                      opacity: .09,
                      child: SvgPicture.asset(
                        sportSilhouetteAsset(code)!,
                        width: 777,
                        height: 777,
                        colorFilter: const ColorFilter.mode(
                          Colors.white,
                          BlendMode.srcIn,
                        ),
                      ),
                    ),
                  ),
                Positioned(
                  left: -24,
                  top: format.height * .36,
                  child: Text(
                    'PROPLAYER',
                    softWrap: false,
                    style: PpdType.headline(_story ? 360 : 300).copyWith(
                      foreground: Paint()
                        ..style = PaintingStyle.stroke
                        ..strokeWidth = 3
                        ..color = Colors.white.withValues(alpha: .08),
                    ),
                  ),
                ),
                if (outcome == MatchOutcome.won) ..._confetti(),
                Positioned(
                  left: 0,
                  right: 0,
                  top: 0,
                  height: format.height * .35,
                  child: const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: RadialGradient(
                        center: Alignment.topCenter,
                        radius: .9,
                        colors: [Color(0x24FFFFFF), Color(0x00FFFFFF)],
                      ),
                    ),
                  ),
                ),
                Positioned.fill(
                  child: Padding(
                    padding: pad,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        _header(),
                        _player(code),
                        _played() ? _stats() : _attendance(),
                        _result(outcome),
                        _footer(),
                      ],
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

  // Papelitos de la maqueta (solo si ganaron).
  List<Widget> _confetti() {
    final s = _story ? 1.0 : .7;
    const bits = [
      (86.0, 326.0, 14.0, 26.0, _gold, 20.0),
      (216.0, 211.0, 10.0, 10.0, Colors.white, 0.0),
      (929.0, 269.0, 12.0, 24.0, _gold, -30.0),
      (1004.0, 461.0, 10.0, 10.0, Color(0xFF2FB5D9), 15.0),
      (778.0, 154.0, 8.0, 18.0, Colors.white, 40.0),
      (54.0, 634.0, 9.0, 9.0, Color(0xFF8FD3A8), 0.0),
      (1026.0, 768.0, 8.0, 20.0, Colors.white, -15.0),
      (378.0, 115.0, 12.0, 12.0, Color(0xFF2FB5D9), 30.0),
    ];
    return [
      for (final (x, y, w, h, c, a) in bits)
        Positioned(
          left: x,
          top: y * s,
          child: Transform.rotate(
            angle: a * math.pi / 180,
            child: Container(
              width: w,
              height: h,
              decoration: BoxDecoration(
                color: c.withValues(alpha: .85),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
        ),
    ];
  }

  TextStyle _cond(double size, {Color color = Colors.white}) =>
      PpdType.headline(size * _k, color: color, height: .86);

  TextStyle _k2(double size, {Color color = _muted}) => TextStyle(
    fontSize: size * _k,
    fontWeight: FontWeight.w600,
    letterSpacing: .16 * size * _k,
    color: color,
  );

  Widget _header() {
    final e = data.event;
    final school = e.organization?.name ?? data.child?.organization.name ?? '';
    final team = e.team?.name ?? e.teamName ?? '';
    final initials = school
        .split(RegExp(r'\s+'))
        .where((w) => w.isNotEmpty && (w.length > 2 || w == w.toUpperCase()))
        .take(2)
        .map((w) => w[0].toUpperCase())
        .join();
    final crest = 84 * _k;
    return Row(
      children: [
        SvgPicture.asset(
          'assets/brand/proplayer_mark_negative.svg',
          width: 96 * _k,
          height: 96 * _k,
        ),
        SizedBox(width: 17 * _k),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('PROPLAYER', style: _cond(56, color: _paper)),
            SizedBox(height: 7 * _k),
            Row(
              children: [
                Text(
                  'DATA',
                  style: TextStyle(
                    fontFamily: PpdType.display,
                    fontStyle: FontStyle.italic,
                    fontWeight: FontWeight.w600,
                    fontSize: 15 * _k,
                    letterSpacing: 4.5 * _k,
                    color: _paper,
                  ),
                ),
                Icon(Icons.star, size: 15 * _k, color: const Color(0xFFD28316)),
                SizedBox(width: 6 * _k),
                Text(
                  'EN VIVO',
                  style: TextStyle(
                    fontFamily: PpdType.display,
                    fontStyle: FontStyle.italic,
                    fontWeight: FontWeight.w600,
                    fontSize: 15 * _k,
                    letterSpacing: 2.1 * _k,
                    color: _paper,
                  ),
                ),
              ],
            ),
          ],
        ),
        const Spacer(),
        Flexible(
          flex: 3,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                school,
                textAlign: TextAlign.right,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 26 * _k,
                  fontWeight: FontWeight.w700,
                  height: 1.15,
                ),
              ),
              if (team.isNotEmpty)
                Text(
                  team,
                  style: TextStyle(
                    fontSize: 20 * _k,
                    fontWeight: FontWeight.w500,
                    color: Colors.white.withValues(alpha: .75),
                  ),
                ),
            ],
          ),
        ),
        SizedBox(width: 14 * _k),
        Container(
          width: crest,
          height: crest,
          decoration: BoxDecoration(
            color: const Color(0xFF0B3D91),
            shape: BoxShape.circle,
            border: Border.all(color: _paper, width: 4),
          ),
          alignment: Alignment.center,
          child: Text(initials.isEmpty ? 'PP' : initials, style: _cond(35)),
        ),
      ],
    );
  }

  ChildTeam? get _team =>
      data.child?.teams.where((t) => t.id == data.event.teamId).firstOrNull;

  bool _played() => data.detail.played != null;

  Widget _player(String code) {
    final c = data.child;
    final name = c == null
        ? 'Su atleta'
        : (data.showLastName ? c.fullName : c.firstName);
    // 370 (la maqueta usa 400): las letras de Flutter son un poco más altas.
    final size = 330 * _k;
    final played = data.detail.played;
    final jersey = _team?.jerseyNumber;
    final position = _team?.position?.name;
    final role = played == null
        ? null
        : [
            played.isStarter ? 'Titular' : 'Suplente',
            if (played.minutesPlayed != null && played.minutesPlayed! > 0)
              "${played.minutesPlayed}'",
          ].join(' · ');
    final photo = data.photoPath;
    return Column(
      children: [
        Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: _blue,
            border: Border.all(color: _gold, width: 12 * _k),
            boxShadow: const [
              BoxShadow(
                color: Color(0x59000000),
                blurRadius: 60,
                offset: Offset(0, 20),
              ),
            ],
          ),
          clipBehavior: Clip.antiAlias,
          alignment: Alignment.center,
          child: photo != null
              ? Image.file(
                  File(photo),
                  width: size,
                  height: size,
                  fit: BoxFit.cover,
                )
              : sportSilhouetteAsset(code) == null
              ? Icon(Icons.person, size: size * .6, color: Colors.white)
              : SvgPicture.asset(
                  sportSilhouetteAsset(code)!,
                  width: size * .7,
                  height: size * .7,
                  colorFilter: const ColorFilter.mode(
                    Colors.white,
                    BlendMode.srcIn,
                  ),
                ),
        ),
        SizedBox(height: 30 * _k),
        Text(
          'ATLETA',
          style: _k2(26, color: Colors.white.withValues(alpha: .8)),
        ),
        SizedBox(height: 18 * _k),
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(
            name.toUpperCase(),
            // Altura 1.05: deja lugar al acento de las mayúsculas (Ó, Í).
            style: _cond(140).copyWith(
              height: 1.05,
              shadows: const [Shadow(color: Color(0x4D000000), blurRadius: 24)],
            ),
          ),
        ),
        SizedBox(height: 20 * _k),
        Wrap(
          alignment: WrapAlignment.center,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 16 * _k,
          runSpacing: 12 * _k,
          children: [
            if ((jersey != null && jersey.isNotEmpty) || position != null)
              Text.rich(
                TextSpan(
                  children: [
                    if (jersey != null && jersey.isNotEmpty)
                      TextSpan(
                        text: '#$jersey',
                        style: const TextStyle(color: _gold),
                      ),
                    if (jersey != null && jersey.isNotEmpty && position != null)
                      const TextSpan(text: ' · '),
                    if (position != null) TextSpan(text: position),
                  ],
                ),
                style: TextStyle(
                  fontSize: 40 * _k,
                  fontWeight: FontWeight.w700,
                ),
              ),
            if (role != null)
              Container(
                padding: EdgeInsets.symmetric(
                  horizontal: 22 * _k,
                  vertical: 8 * _k,
                ),
                decoration: BoxDecoration(
                  color: played!.isStarter ? _blue : _ink,
                  borderRadius: BorderRadius.circular(28 * _k),
                  border: Border.all(
                    color: Colors.white.withValues(alpha: .35),
                    width: 2,
                  ),
                ),
                child: Text(
                  role,
                  style: TextStyle(
                    fontSize: 28 * _k,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }

  int _stat(String code) =>
      data.detail.stats
          ?.where((s) => s.code == code)
          .fold<int>(0, (a, s) => a + s.value) ??
      0;

  Widget _stats() {
    final basket = data.event.sport?.code == 'basketball';
    final points =
        _stat('point_1') + 2 * _stat('point_2') + 3 * _stat('point_3');
    final yellow = _stat('yellow_card'), red = _stat('red_card');
    final minutes = data.detail.played?.minutesPlayed;
    final code = data.event.sport?.code ?? 'soccer';
    Widget circle(Color c, Widget child) => Container(
      width: 56 * _k,
      height: 56 * _k,
      decoration: BoxDecoration(color: c, shape: BoxShape.circle),
      alignment: Alignment.center,
      child: child,
    );
    Widget cardIcon(Color c) => SizedBox(
      width: 56 * _k,
      height: 56 * _k,
      child: Center(
        child: Transform.rotate(
          angle: -8 * math.pi / 180,
          child: Container(
            width: 24 * _k,
            height: 34 * _k,
            decoration: BoxDecoration(
              color: c,
              borderRadius: BorderRadius.circular(4 * _k),
              border: Border.all(color: _ink.withValues(alpha: .25)),
            ),
          ),
        ),
      ),
    );
    final tiles = [
      (
        _gold,
        circle(
          _green,
          sportSilhouetteAsset(code) == null
              ? Icon(Icons.sports, color: Colors.white, size: 36 * _k)
              : SvgPicture.asset(
                  sportSilhouetteAsset(code)!,
                  width: 40 * _k,
                  height: 40 * _k,
                  colorFilter: const ColorFilter.mode(
                    Colors.white,
                    BlendMode.srcIn,
                  ),
                ),
        ),
        basket ? '$points' : '${_stat('goal')}',
        _ink,
        basket ? 'PUNTOS' : 'GOLES',
      ),
      (
        const Color(0xFFDCEFF5),
        circle(
          _blue,
          Icon(Icons.arrow_forward, color: Colors.white, size: 30 * _k),
        ),
        '${_stat('assist')}',
        _blueText,
        'ASIST.',
      ),
      (
        Colors.white,
        cardIcon(red > 0 ? const Color(0xFFDC2626) : _gold),
        '${yellow + red}',
        yellow + red > 0 ? const Color(0xFFA8620A) : _ink,
        yellow + red == 1 && red == 0
            ? 'AMARILLA'
            : (yellow + red == 1 ? 'ROJA' : 'TARJETAS'),
      ),
      (
        Colors.white,
        circle(_ink, Icon(Icons.schedule, color: _gold, size: 32 * _k)),
        minutes == null ? '—' : "$minutes'",
        _ink,
        'MINUTOS',
      ),
    ];
    return Row(
      children: [
        for (var i = 0; i < tiles.length; i++) ...[
          if (i > 0) SizedBox(width: 14 * _k),
          Expanded(
            child: Container(
              padding: EdgeInsets.fromLTRB(22 * _k, 22 * _k, 22 * _k, 17 * _k),
              decoration: BoxDecoration(
                color: tiles[i].$1,
                borderRadius: BorderRadius.circular(22 * _k),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  tiles[i].$2,
                  SizedBox(height: 14 * _k),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Text(
                      tiles[i].$3,
                      style: _cond(84, color: tiles[i].$4).copyWith(height: 1),
                    ),
                  ),
                  SizedBox(height: 7 * _k),
                  Text(tiles[i].$5, style: _k2(22)),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }

  /// Sin participación: su asistencia, como en la maqueta «Perdieron».
  Widget _attendance() {
    final a = data.detail.attendance;
    final present = a == null || a.status == 'present' || a.status == 'late';
    final (title, line) = switch (a?.status) {
      'present' || null => ('Asistió', 'Estuvo con el equipo.'),
      'late' => ('Asistió', 'Llegó tarde y estuvo con el equipo.'),
      'injured' => ('Lesión', 'No jugó por lesión. ¡Pronta recuperación!'),
      'excused' => ('Con permiso', 'No asistió, con permiso.'),
      _ => ('No asistió', 'No estuvo en este partido.'),
    };
    final fg = present ? _greenText : _ink;
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 30 * _k, vertical: 22 * _k),
      decoration: BoxDecoration(
        color: present ? const Color(0xFFDCEFE2) : _paper,
        borderRadius: BorderRadius.circular(22 * _k),
      ),
      child: Row(
        children: [
          Container(
            width: 95 * _k,
            height: 95 * _k,
            decoration: BoxDecoration(
              color: present ? _green : _muted,
              shape: BoxShape.circle,
            ),
            child: Icon(
              present ? Icons.check : Icons.event_busy,
              color: Colors.white,
              size: 52 * _k,
            ),
          ),
          SizedBox(width: 24 * _k),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('SU ASISTENCIA', style: _k2(22, color: fg)),
                SizedBox(height: 12 * _k),
                Text(title.toUpperCase(), style: _cond(96, color: fg)),
                SizedBox(height: 6 * _k),
                Text(
                  line,
                  style: TextStyle(
                    fontSize: 30 * _k,
                    color: const Color(0xFF3A3735),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _result(MatchOutcome outcome) {
    final e = data.event;
    final title = switch (outcome) {
      MatchOutcome.won => '¡GANARON!',
      MatchOutcome.lost => 'PERDIERON.',
      MatchOutcome.draw => 'EMPATE.',
    };
    final when = e.start == null
        ? null
        : DateFormat('d MMM y', 'es').format(e.start!).replaceAll('.', '');
    final kicker = [
      'FINAL',
      if (e.sport != null) e.sport!.name.toUpperCase(),
      if (when != null) when.toUpperCase(),
    ].join(' · ');
    final team = e.team?.name ?? e.teamName ?? '';
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 36 * _k, vertical: 30 * _k),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: .26),
        borderRadius: BorderRadius.circular(32 * _k),
        border: Border.all(
          color: Colors.white.withValues(alpha: .14),
          width: 2,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(title, style: _cond(112)),
                    ),
                    SizedBox(height: 12 * _k),
                    Row(
                      children: [
                        for (final c in const [_green, _gold, _blue]) ...[
                          Container(width: 56 * _k, height: 6, color: c),
                          SizedBox(width: 6 * _k),
                        ],
                      ],
                    ),
                    SizedBox(height: 14 * _k),
                    Text(
                      kicker,
                      style: TextStyle(
                        fontSize: 26 * _k,
                        fontWeight: FontWeight.w600,
                        letterSpacing: 3 * _k,
                        color: Colors.white.withValues(alpha: .8),
                      ),
                    ),
                    if (e.forfeitLabel != null)
                      Text(
                        e.forfeitLabel!.toUpperCase(),
                        style: TextStyle(
                          fontSize: 24 * _k,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 2 * _k,
                          color: _gold,
                        ),
                      ),
                  ],
                ),
              ),
              SizedBox(width: 24 * _k),
              if (e.hasResult)
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Text('${e.scoreUs}', style: _cond(150, color: _gold)),
                    SizedBox(width: 14 * _k),
                    Text(
                      '–',
                      style: _cond(
                        67,
                        color: Colors.white.withValues(alpha: .45),
                      ),
                    ),
                    SizedBox(width: 14 * _k),
                    Text('${e.scoreThem}', style: _cond(150)),
                  ],
                ),
            ],
          ),
          if (data.detail.hasShootout)
            Text(
              'Penales ${data.detail.shootoutUs} – ${data.detail.shootoutThem}',
              style: TextStyle(fontSize: 26 * _k, fontWeight: FontWeight.w600),
            ),
          Container(
            margin: EdgeInsets.only(top: 16 * _k),
            padding: EdgeInsets.only(top: 14 * _k),
            decoration: BoxDecoration(
              border: Border(
                top: BorderSide(
                  color: Colors.white.withValues(alpha: .14),
                  width: 2,
                ),
              ),
            ),
            width: double.infinity,
            child: Text.rich(
              TextSpan(
                children: [
                  if (team.isNotEmpty)
                    TextSpan(
                      text: '$team ',
                      style: const TextStyle(color: _gold),
                    ),
                  TextSpan(
                    text: 'vs ',
                    style: TextStyle(color: Colors.white.withValues(alpha: .6)),
                  ),
                  TextSpan(text: e.opponentName ?? 'Rival'),
                ],
              ),
              style: TextStyle(
                fontSize: 30 * _k,
                fontWeight: FontWeight.w600,
                height: 1.25,
                color: Colors.white.withValues(alpha: .92),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _footer() => Row(
    mainAxisAlignment: MainAxisAlignment.center,
    children: [
      Icon(Icons.star, size: 22 * _k, color: _gold),
      SizedBox(width: 14 * _k),
      Text(
        'PPDGUATE.COM',
        style: TextStyle(
          fontFamily: PpdType.display,
          fontStyle: FontStyle.italic,
          fontWeight: FontWeight.w800,
          fontSize: 32 * _k,
          letterSpacing: 2 * _k,
        ),
      ),
      SizedBox(width: 14 * _k),
      Icon(Icons.star, size: 22 * _k, color: _gold),
    ],
  );
}

/// Líneas de la cancha al 13 % (fútbol o básquetbol), como en la maqueta.
class _FieldPainter extends CustomPainter {
  const _FieldPainter({required this.basketball});

  final bool basketball;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..color = Colors.white.withValues(alpha: .13);
    final w = size.width, h = size.height, cx = w / 2, cy = h / 2;
    canvas.drawLine(Offset(0, cy), Offset(w, cy), p);
    if (basketball) {
      canvas.drawCircle(Offset(cx, cy), w * .17, p);
      canvas.drawRect(Rect.fromLTWH(w * .32, -4, w * .36, h * .2), p);
      canvas.drawPath(
        Path()
          ..moveTo(w * .06, -4)
          ..lineTo(w * .06, h * .12)
          ..arcToPoint(
            Offset(w * .94, h * .12),
            radius: Radius.circular(w * .44),
            clockwise: false,
          )
          ..lineTo(w * .94, -4),
        p,
      );
      return;
    }
    canvas.drawCircle(Offset(cx, cy), w * .2, p);
    canvas.drawCircle(
      Offset(cx, cy),
      8,
      Paint()..color = Colors.white.withValues(alpha: .2),
    );
    canvas.drawRect(Rect.fromLTWH(w * .22, -4, w * .56, h * .11), p);
    canvas.drawRect(Rect.fromLTWH(w * .36, -4, w * .28, h * .045), p);
    canvas.drawRect(Rect.fromLTWH(w * .22, h * .892, w * .56, h * .11), p);
  }

  @override
  bool shouldRepaint(_FieldPainter old) => old.basketball != basketball;
}
