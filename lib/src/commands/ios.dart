import 'package:args/command_runner.dart';
import 'package:get_it/get_it.dart';
import 'package:path/path.dart' as p;
import 'package:tint/tint.dart';

import 'package:rush/src/commands/build/descriptor.dart';
import 'package:rush/src/commands/build/ios.dart';
import 'package:rush/src/services/file_service.dart';
import 'package:rush/src/services/logger.dart';
import 'package:rush/src/utils/file_extension.dart';

/// Writes the iOS code that is still missing in ios/: a Swift class for each
/// component and each dropdown, and an Info.plist with a usage text for each
/// Android permission that iOS also asks about.
class IosCommand extends Command<int> {
  final _fs = GetIt.I<FileService>();
  final _lgr = GetIt.I<Logger>();

  @override
  String get description =>
      'Creates the iOS (Swift) code for components and dropdowns that have '
      'none, and an ios/Info.plist for the permissions, from the blocks of '
      'the last build. Run `capforge build` first.';

  @override
  String get name => 'ios';

  @override
  Future<int> run() async {
    final descriptor = await Descriptor.read(_fs.buildRawDir.path);
    if (descriptor == null) {
      _lgr.err('No build found. Run `capforge build` first.');
      return 1;
    }
    final swift = await SwiftCode.read();
    final classes = swift.classes;
    final dir = SwiftCode.dir.asDir(true);
    var written = 0;

    Future<void> write(String file, String contents) async {
      final out = p.join(dir.path, file).asFile();
      if (await out.exists()) return;
      await out.writeAsString(contents);
      _lgr.info('Created ${p.relative(out.path, from: _fs.cwd).blue()}');
      written++;
    }

    for (final component in descriptor.components) {
      final name = componentName(component);
      if (classes.contains(name)) continue;
      await write('$name.swift', swiftSkeleton(component));
    }
    for (final dropdown in optionLists(descriptor.components)) {
      final name = simpleName(dropdown['className'] as String);
      if (classes.contains(name)) continue;
      await write('$name.swift', swiftOptionList(dropdown));
    }
    if (swift.infoPlist == null) {
      final plist = infoPlistFor(await _permissions(descriptor));
      if (plist != null) await write('Info.plist', plist);
    }

    if (written == 0) {
      _lgr.info('ios/ already has the Swift classes and the Info.plist this '
          'extension needs.');
    }
    return 0;
  }

  /// The Android permissions of the extension, from its blocks' annotations
  /// and from src/AndroidManifest.xml.
  Future<Set<String>> _permissions(Descriptor descriptor) async {
    final permissions = {
      for (final info in descriptor.buildInfos)
        if (info['permissions'] case final List<dynamic> list)
          for (final permission in list)
            '$permission'.replaceFirst('android.permission.', ''),
    };
    final manifest = p.join(_fs.srcDir.path, 'AndroidManifest.xml').asFile();
    if (await manifest.exists()) {
      permissions.addAll(manifestPermissions(await manifest.readAsString()));
    }
    return permissions;
  }
}
