import 'dart:convert' show utf8;
import 'dart:io' show File;

import 'package:archive/archive_io.dart';
import 'package:get_it/get_it.dart';
import 'package:path/path.dart' as p;

import 'package:rush/src/services/file_service.dart';
import 'package:rush/src/services/logger.dart';
import 'package:rush/src/utils/file_extension.dart';

final _fs = GetIt.I<FileService>();
final _lgr = GetIt.I<Logger>();

/// The iOS side of an extension: Swift files in the project's `ios` directory.
///
/// CapForge packs them into the AIX as `<package>/ios/*.swift`. CapForge
/// Studio builds them into iOS apps; on Android they are ignored. Each
/// component needs a Swift class with the same name and the same blocks.
class SwiftCode {
  SwiftCode._(this.files);

  /// File name to contents.
  final Map<String, String> files;

  bool get isEmpty => files.isEmpty;

  static String get dir => p.join(_fs.cwd, 'ios');

  static Future<SwiftCode> read() async {
    final dir = SwiftCode.dir.asDir();
    final files = <String, String>{};
    if (await dir.exists()) {
      final entries = await dir.list().toList()
        ..sort((a, b) => a.path.compareTo(b.path));
      for (final entry in entries) {
        if (entry is File && entry.path.endsWith('.swift')) {
          files[p.basename(entry.path)] = await entry.readAsString();
        }
      }
    }
    return SwiftCode._(files);
  }

  String get _code => files.values.map(_stripComments).join('\n');

  /// Names of the Swift classes.
  Set<String> get classes => {
        for (final m in RegExp(r'\bclass\s+(\w+)\s*[:{]').allMatches(_code))
          m.group(1)!,
      };

  /// Names of the members marked @objc (functions and properties).
  Set<String> get objcMembers => {
        for (final m
            in RegExp(r'@objc[^\n{]*?\b(?:func|var)\s+(\w+)').allMatches(_code))
          m.group(1)!,
      };

  /// Archive entries for the AIX.
  List<ArchiveFile> entries(String org) => [
        for (final MapEntry(key: name, value: code) in files.entries)
          ArchiveFile.bytes('$org/ios/$name', utf8.encode(code)),
      ];

  /// Warns about components without a Swift class and blocks missing in Swift.
  /// Returns the number of problems found.
  int check(List<Map<String, dynamic>> components) {
    if (isEmpty) {
      _lgr.info('No Swift code in ios/, so this extension works on Android '
          'only. Run `capforge ios` to start the iOS code.');
      return 0;
    }
    var problems = 0;
    final classes = this.classes;
    final members = objcMembers;
    for (final component in components) {
      final name = componentName(component);
      if (!classes.contains(name)) {
        _lgr.warn('ios/ has no Swift class named $name, so $name works on '
            'Android only. Run `capforge ios` to create it.');
        problems++;
        continue;
      }
      final missing = [
        for (final block in blockNames(component))
          if (!members.contains(block)) block,
      ];
      if (missing.isNotEmpty) {
        _lgr.warn('The Swift class $name has no @objc member for these '
            'blocks, so they do nothing on iOS: ${missing.join(', ')}');
        problems++;
      }
    }
    return problems;
  }
}

String componentName(Map<String, dynamic> component) {
  final type = component['type'] as String;
  return type.substring(type.lastIndexOf('.') + 1);
}

Iterable<String> blockNames(Map<String, dynamic> component) sync* {
  for (final key in const ['methods', 'events', 'blockProperties']) {
    for (final block in (component[key] as List? ?? const [])) {
      if (block is Map && block['name'] is String) {
        yield block['name'] as String;
      }
    }
  }
}

String _stripComments(String code) => code
    .replaceAll(RegExp(r'/\*[\s\S]*?\*/'), '')
    .replaceAll(RegExp(r'//[^\n]*'), '');

const _swiftTypes = {
  'text': 'String',
  'number': 'Double',
  'boolean': 'Bool',
  'list': 'YailList',
  'dictionary': 'YailDictionary',
  'component': 'Component',
};

const _swiftDefaults = {
  'String': '""',
  'Double': '0',
  'Bool': 'false',
  'YailList': 'YailList()',
  'YailDictionary': 'YailDictionary()',
};

String _swiftType(Object? type) =>
    _swiftTypes[type is String ? type : ''] ?? 'AnyObject';

String _default(String type) => _swiftDefaults[type] ?? '"" as AnyObject';

/// A Swift class with the same blocks as [component], to fill in.
String swiftSkeleton(Map<String, dynamic> component) {
  final name = componentName(component);
  final out = StringBuffer()
    ..writeln('import Foundation')
    ..writeln('import UIKit')
    ..writeln()
    ..writeln('/// iOS side of $name. Keep the class name and every block '
        'name the same as in the Android code.')
    ..writeln('@objc public class $name: NonvisibleComponent {')
    ..writeln()
    ..writeln('  @objc public override init(_ container: ComponentContainer) {')
    ..writeln('    super.init(container)')
    ..writeln('  }');

  String params(Map<dynamic, dynamic> block) => [
        for (final param in (block['params'] as List? ?? const []))
          if (param is Map) '_ ${param['name']}: ${_swiftType(param['type'])}',
      ].join(', ');

  for (final property in (component['blockProperties'] as List? ?? const [])) {
    if (property is! Map) continue;
    final type = _swiftType(property['type']);
    final store = '_${property['name']}';
    out
      ..writeln()
      ..writeln('  private var $store: $type = ${_default(type)}')
      ..writeln('  @objc public var ${property['name']}: $type {')
      ..writeln('    get { return $store }')
      ..writeln('    set { $store = newValue }')
      ..writeln('  }');
  }
  for (final method in (component['methods'] as List? ?? const [])) {
    if (method is! Map) continue;
    final ret = method['returnType'];
    final type = ret == null ? '' : _swiftType(ret);
    out
      ..writeln()
      ..writeln('  @objc public func ${method['name']}(${params(method)})'
          '${type.isEmpty ? '' : ' -> $type'} {')
      ..writeln('    // TODO');
    if (type.isNotEmpty) out.writeln('    return ${_default(type)}');
    out.writeln('  }');
  }
  for (final event in (component['events'] as List? ?? const [])) {
    if (event is! Map) continue;
    final args = [
      for (final param in (event['params'] as List? ?? const []))
        if (param is Map) '${param['name']} as AnyObject',
    ].join(', ');
    out
      ..writeln()
      ..writeln('  @objc public func ${event['name']}(${params(event)}) {')
      ..writeln('    EventDispatcher.dispatchEvent(of: self, called: '
          '"${event['name']}"${args.isEmpty ? '' : ', arguments: $args'})')
      ..writeln('  }');
  }
  out.writeln('}');
  return out.toString();
}
