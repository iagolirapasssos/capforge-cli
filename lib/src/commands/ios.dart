import 'package:args/command_runner.dart';
import 'package:get_it/get_it.dart';
import 'package:path/path.dart' as p;
import 'package:tint/tint.dart';

import 'package:rush/src/commands/build/descriptor.dart';
import 'package:rush/src/commands/build/ios.dart';
import 'package:rush/src/services/file_service.dart';
import 'package:rush/src/services/logger.dart';
import 'package:rush/src/utils/file_extension.dart';

/// Writes a Swift class in ios/ for each component that has none yet.
class IosCommand extends Command<int> {
  final _fs = GetIt.I<FileService>();
  final _lgr = GetIt.I<Logger>();

  @override
  String get description =>
      'Creates the iOS (Swift) code for components that have none, from the '
      'blocks of the last build. Run `capforge build` first.';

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
    for (final component in descriptor.components) {
      final name = componentName(component);
      if (classes.contains(name)) continue;
      final file = p.join(dir.path, '$name.swift').asFile();
      if (await file.exists()) continue;
      await file.writeAsString(swiftSkeleton(component));
      _lgr.info('Created ${p.relative(file.path, from: _fs.cwd).blue()}');
      written++;
    }
    if (written == 0) {
      _lgr.info('Every component already has a Swift class in ios/.');
    }
    return 0;
  }
}
