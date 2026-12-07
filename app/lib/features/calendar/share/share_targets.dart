import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

/// A dónde se manda la imagen del resultado.
enum ShareTarget {
  instagram('com.instagram.android', 'Instagram'),
  whatsapp('com.whatsapp', 'WhatsApp'),
  facebook('com.facebook.katana', 'Facebook'),
  more(null, 'Más');

  const ShareTarget(this.package, this.label);
  final String? package;
  final String label;
}

/// Comparte o guarda la imagen. Se cambia en las pruebas.
abstract class ShareTargets {
  /// Directo a la app; si no está instalada, abre la hoja de Android.
  Future<void> share(Uint8List png, String name, ShareTarget target);

  /// Guarda en la galería (Imágenes/ProPlayer). false si no se pudo.
  Future<bool> save(Uint8List png, String name);
}

class _AndroidShareTargets implements ShareTargets {
  static const _channel = MethodChannel('ppd/share');

  Future<File> _file(Uint8List png, String name) async {
    final dir = Directory('${(await getTemporaryDirectory()).path}/ppd_share');
    await dir.create(recursive: true);
    final file = File('${dir.path}/$name');
    await file.writeAsBytes(png, flush: true);
    return file;
  }

  @override
  Future<void> share(Uint8List png, String name, ShareTarget target) async {
    final file = await _file(png, name);
    if (target.package != null && Platform.isAndroid) {
      final ok = await _channel.invokeMethod<bool>('shareTo', {
        'path': file.path,
        'package': target.package,
      });
      if (ok ?? false) return;
    }
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'image/png', name: name)],
      ),
    );
  }

  @override
  Future<bool> save(Uint8List png, String name) async {
    if (!Platform.isAndroid) return false;
    final file = await _file(png, name);
    return await _channel.invokeMethod<bool>('saveImage', {
          'path': file.path,
          'name': name,
        }) ??
        false;
  }
}

final shareTargetsProvider = Provider<ShareTargets>(
  (ref) => _AndroidShareTargets(),
);
