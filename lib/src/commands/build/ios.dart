import 'dart:convert' show utf8;
import 'dart:io' show File;

import 'package:archive/archive_io.dart';
import 'package:get_it/get_it.dart';
import 'package:path/path.dart' as p;
import 'package:xml/xml.dart';

import 'package:rush/src/commands/build/ios_names.dart';
import 'package:rush/src/services/file_service.dart';
import 'package:rush/src/services/logger.dart';
import 'package:rush/src/utils/file_extension.dart';

final _fs = GetIt.I<FileService>();
final _lgr = GetIt.I<Logger>();

/// The iOS side of an extension: Swift files in the project's `ios` directory,
/// and optionally an `ios/Info.plist` with the keys the extension needs.
///
/// CapForge packs them into the AIX as `<package>/ios/`. The CapForge iOS
/// build compiles the Swift classes into App Inventor's AIComponentKit module
/// and merges the Info.plist keys into the app; on Android they are ignored.
/// Each component needs a Swift class with the same name and the same blocks.
class SwiftCode {
  SwiftCode._(this.files, this.infoPlist);

  /// For tests.
  factory SwiftCode.of(Map<String, String> files, [String? infoPlist]) =>
      SwiftCode._(files, infoPlist);

  /// Swift file name to contents.
  final Map<String, String> files;

  /// The contents of `ios/Info.plist`, if there is one.
  final String? infoPlist;

  bool get isEmpty => files.isEmpty;

  static String get dir => p.join(_fs.cwd, 'ios');

  static Future<SwiftCode> read() async {
    final dir = SwiftCode.dir.asDir();
    final files = <String, String>{};
    String? infoPlist;
    if (await dir.exists()) {
      final entries = await dir.list().toList()
        ..sort((a, b) => a.path.compareTo(b.path));
      for (final entry in entries) {
        if (entry is! File) continue;
        if (entry.path.endsWith('.swift')) {
          files[p.basename(entry.path)] = await entry.readAsString();
        } else if (p.basename(entry.path) == 'Info.plist') {
          infoPlist = await entry.readAsString();
        }
      }
    }
    return SwiftCode._(files, infoPlist);
  }

  String get _code => files.values.map(_stripComments).join('\n');

  /// Names of the Swift classes.
  Set<String> get classes => {
        for (final m in RegExp(r'\bclass\s+(\w+)\s*[:{]').allMatches(_code))
          m.group(1)!,
      };

  /// Names of the types declared at the start of a line, which for the
  /// files of an extension are its top-level types. They share
  /// AIComponentKit's namespace.
  Set<String> get topLevelTypes => {
        for (final m in RegExp(
                r'^(?:@\w+(?:\([^)\n]*\))?\s+)*'
                r'(?:(?:open|public|final|internal|fileprivate|private|indirect)\s+)*'
                r'(?:class|struct|enum|protocol|actor|typealias)\s+(\w+)',
                multiLine: true)
            .allMatches(_code))
          m.group(1)!,
      };

  /// Names of the members marked @objc (functions and properties).
  Set<String> get objcMembers => {
        for (final m
            in RegExp(r'@objc[^\n{]*?\b(?:func|var)\s+(\w+)').allMatches(_code))
          m.group(1)!,
      };

  /// Names of the @objc static properties, which the blocks of a dropdown
  /// look up by name.
  Set<String> get objcStaticMembers => {
        for (final m
            in RegExp(r'@objc[^\n{]*?\b(?:static|class)\s+(?:let|var)\s+(\w+)')
                .allMatches(_code))
          m.group(1)!,
      };

  /// The top-level keys of ios/Info.plist, with their values as text. Null
  /// when the file can't be read as an XML property list.
  Map<String, String>? get infoPlistKeys {
    final text = infoPlist;
    if (text == null) return const {};
    try {
      final dict = XmlDocument.parse(text)
          .rootElement
          .childElements
          .firstWhere((el) => el.name.local == 'dict');
      final keys = <String, String>{};
      String? key;
      for (final el in dict.childElements) {
        if (el.name.local == 'key') {
          key = el.innerText.trim();
        } else if (key != null) {
          keys[key] = el.innerText.trim();
          key = null;
        }
      }
      return keys;
    } catch (_) {
      return null;
    }
  }

  /// Archive entries for the AIX.
  List<ArchiveFile> entries(String org) => [
        for (final MapEntry(key: name, value: code) in files.entries)
          ArchiveFile.bytes('$org/ios/$name', utf8.encode(code)),
        if (infoPlist case final String plist when files.isNotEmpty)
          ArchiveFile.bytes('$org/ios/Info.plist', utf8.encode(plist)),
      ];

  /// Warns about whatever would stop the extension from working on iOS: a
  /// component without its Swift class, blocks missing in Swift, names App
  /// Inventor's iOS runtime already uses, dropdowns without their Swift
  /// class, and privacy-protected features without their Info.plist text.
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
    final statics = objcStaticMembers;
    final componentNames = components.map(componentName).toSet();
    final dropdowns = optionLists(components);
    final dropdownNames = {
      for (final dropdown in dropdowns)
        simpleName(dropdown['className'] as String),
    };

    for (final name in topLevelTypes) {
      if (!aiComponentKitNames.contains(name) ||
          componentNames.contains(name) ||
          dropdownNames.contains(name)) {
        continue;
      }
      _lgr.warn('The Swift type $name has the name of a type in App '
          "Inventor's iOS runtime, so the iOS build fails. Rename it, or "
          'nest it inside your component class.');
      problems++;
    }

    for (final component in components) {
      final name = componentName(component);
      if (aiComponentKitNames.contains(name)) {
        _lgr.warn("$name is the name of a type in App Inventor's iOS "
            'runtime, so on iOS the blocks reach that one instead. Rename '
            'the extension class.');
        problems++;
        continue;
      }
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

    for (final dropdown in dropdowns) {
      final name = simpleName(dropdown['className'] as String);
      if (aiComponentKitNames.contains(name)) {
        _lgr.warn('The dropdown $name has the name of a type in App '
            "Inventor's iOS runtime, so its blocks fail on iOS. Rename the "
            'enum in helpers/, for example to '
            '${componentNames.isEmpty ? '' : componentNames.first}$name.');
        problems++;
        continue;
      }
      if (!classes.contains(name)) {
        _lgr.warn('ios/ has no Swift class named $name, so the blocks of the '
            '$name dropdown fail on iOS. Run `capforge ios` to create it.');
        problems++;
        continue;
      }
      final missing = [
        for (final option in dropdown['options'] as List? ?? const [])
          if (option is Map && !statics.contains(option['name']))
            option['name'],
      ];
      if (missing.isNotEmpty) {
        _lgr.warn('The Swift class $name needs an @objc static let for each '
            'option of the dropdown. Missing: ${missing.join(', ')}');
        problems++;
      }
    }

    return problems + _checkInfoPlist();
  }

  int _checkInfoPlist() {
    final keys = infoPlistKeys;
    if (keys == null) {
      _lgr.warn('ios/Info.plist is not a property list the iOS build can '
          'read. Write it as XML, with <plist><dict> and a <key> and '
          '<string> for each entry.');
      return 1;
    }
    var problems = 0;
    for (final key in keys.keys) {
      if (!allowedInfoPlistKey(key)) {
        _lgr.warn('ios/Info.plist: the iOS build leaves out $key. It takes '
            'only usage texts and a few other keys from extensions.');
        problems++;
      }
    }
    final code = _code;
    for (final need in privacyNeeds) {
      if (!need.uses.hasMatch(code)) continue;
      if (need.keys.any(keys.containsKey)) continue;
      final key = need.keys.first;
      if (appInventorWritesKey(key)) {
        _lgr.info('The Swift code uses ${need.feature}. App Inventor gives '
            'iOS a generic text for it; add $key to ios/Info.plist to tell '
            'people why the extension asks.');
      } else {
        _lgr.warn('The Swift code uses ${need.feature}, and iOS closes an app '
            'that does so without a usage text. Add $key to ios/Info.plist.');
        problems++;
      }
    }
    return problems;
  }
}

/// A privacy-protected iOS feature: the Swift APIs that reach it and the
/// Info.plist keys that say why (any one of them is enough).
class PrivacyNeed {
  const PrivacyNeed(this.feature, this.uses, this.keys);

  final String feature;
  final RegExp uses;
  final List<String> keys;
}

final privacyNeeds = [
  PrivacyNeed(
      'the camera',
      RegExp(r'\bAVCaptureDevice\b|\bAVCaptureSession\b|'
          r'sourceType\s*=\s*\.camera\b'),
      ['NSCameraUsageDescription']),
  PrivacyNeed(
      'the microphone',
      RegExp(r'\bAVAudioRecorder\b|requestRecordPermission'),
      ['NSMicrophoneUsageDescription']),
  PrivacyNeed('speech recognition', RegExp(r'\bSFSpeechRecognizer\b'),
      ['NSSpeechRecognitionUsageDescription']),
  PrivacyNeed('the photo library', RegExp(r'\bPHPhotoLibrary\b|\bPHAsset\b'),
      ['NSPhotoLibraryUsageDescription']),
  PrivacyNeed(
      'saving to the photo library',
      RegExp('UIImageWriteToSavedPhotosAlbum|'
          r'UISaveVideoAtPathToSavedPhotosAlbum|\bPHAssetCreationRequest\b'),
      ['NSPhotoLibraryAddUsageDescription', 'NSPhotoLibraryUsageDescription']),
  PrivacyNeed(
      'location in the background',
      RegExp('requestAlwaysAuthorization'),
      ['NSLocationAlwaysAndWhenInUseUsageDescription']),
  PrivacyNeed('location', RegExp(r'\bCLLocationManager\b'),
      ['NSLocationWhenInUseUsageDescription']),
  PrivacyNeed('contacts', RegExp(r'\bCNContactStore\b'),
      ['NSContactsUsageDescription']),
  PrivacyNeed('the calendar', RegExp(r'\bEKEventStore\b'),
      ['NSCalendarsFullAccessUsageDescription', 'NSCalendarsUsageDescription']),
  PrivacyNeed(
      'Bluetooth',
      RegExp(r'\bCBCentralManager\b|\bCBPeripheralManager\b'),
      ['NSBluetoothAlwaysUsageDescription']),
  PrivacyNeed(
      'motion and fitness data',
      RegExp(r'\bCMMotionActivityManager\b|\bCMPedometer\b'),
      ['NSMotionUsageDescription']),
  PrivacyNeed(
      'Face ID', RegExp(r'\bLAContext\b'), ['NSFaceIDUsageDescription']),
  PrivacyNeed(
      'NFC', RegExp(r'\bNFC\w*ReaderSession\b'), ['NFCReaderUsageDescription']),
  PrivacyNeed(
      'the local network',
      RegExp(r'\bNWBrowser\b|\bNWListener\b|\bNetServiceBrowser\b'),
      ['NSLocalNetworkUsageDescription']),
  PrivacyNeed('tracking', RegExp(r'\bATTrackingManager\b'),
      ['NSUserTrackingUsageDescription']),
  PrivacyNeed(
      'the music library',
      RegExp(r'\bMPMediaLibrary\b|\bMPMediaQuery\b'),
      ['NSAppleMusicUsageDescription']),
  PrivacyNeed('Health data', RegExp(r'\bHKHealthStore\b'),
      ['NSHealthShareUsageDescription']),
];

/// The usage texts App Inventor's iOS build always writes, from the
/// project's properties or with a generic text.
const _appInventorKeys = {
  'NSBluetoothAlwaysUsageDescription',
  'NSBluetoothPeripheralUsageDescription',
  'NSContactsUsageDescription',
  'NSMicrophoneUsageDescription',
  'NSCameraUsageDescription',
  'NSSpeechRecognitionUsageDescription',
  'NSLocationWhenInUseUsageDescription',
};

bool appInventorWritesKey(String key) => _appInventorKeys.contains(key);

/// Keys the CapForge iOS build takes from an extension's Info.plist.
bool allowedInfoPlistKey(String key) =>
    key.endsWith('UsageDescription') ||
    const {
      'UIBackgroundModes',
      'LSApplicationQueriesSchemes',
      'NSBonjourServices',
      'NSAppTransportSecurity',
      'ITSAppUsesNonExemptEncryption',
      'UIFileSharingEnabled',
      'LSSupportsOpeningDocumentsInPlace',
    }.contains(key);

/// The iOS usage text for an Android permission, when iOS asks for one.
const androidPermissionKeys = {
  'CAMERA': 'NSCameraUsageDescription',
  'RECORD_AUDIO': 'NSMicrophoneUsageDescription',
  'ACCESS_FINE_LOCATION': 'NSLocationWhenInUseUsageDescription',
  'ACCESS_COARSE_LOCATION': 'NSLocationWhenInUseUsageDescription',
  'ACCESS_BACKGROUND_LOCATION': 'NSLocationAlwaysAndWhenInUseUsageDescription',
  'READ_CONTACTS': 'NSContactsUsageDescription',
  'WRITE_CONTACTS': 'NSContactsUsageDescription',
  'READ_CALENDAR': 'NSCalendarsFullAccessUsageDescription',
  'WRITE_CALENDAR': 'NSCalendarsFullAccessUsageDescription',
  'READ_MEDIA_IMAGES': 'NSPhotoLibraryUsageDescription',
  'READ_MEDIA_VIDEO': 'NSPhotoLibraryUsageDescription',
  'READ_EXTERNAL_STORAGE': 'NSPhotoLibraryUsageDescription',
  'WRITE_EXTERNAL_STORAGE': 'NSPhotoLibraryAddUsageDescription',
  'BLUETOOTH': 'NSBluetoothAlwaysUsageDescription',
  'BLUETOOTH_ADMIN': 'NSBluetoothAlwaysUsageDescription',
  'BLUETOOTH_CONNECT': 'NSBluetoothAlwaysUsageDescription',
  'BLUETOOTH_SCAN': 'NSBluetoothAlwaysUsageDescription',
  'BLUETOOTH_ADVERTISE': 'NSBluetoothAlwaysUsageDescription',
  'ACTIVITY_RECOGNITION': 'NSMotionUsageDescription',
  'BODY_SENSORS': 'NSMotionUsageDescription',
  'NFC': 'NFCReaderUsageDescription',
  'USE_BIOMETRIC': 'NSFaceIDUsageDescription',
  'USE_FINGERPRINT': 'NSFaceIDUsageDescription',
  'NEARBY_WIFI_DEVICES': 'NSLocalNetworkUsageDescription',
};

/// The Android permissions an AndroidManifest.xml asks for, without the
/// `android.permission.` prefix.
List<String> manifestPermissions(String manifest) {
  try {
    return [
      for (final el
          in XmlDocument.parse(manifest).findAllElements('uses-permission'))
        if (el.getAttribute('android:name') case final String name)
          name.replaceFirst('android.permission.', ''),
    ];
  } catch (_) {
    return const [];
  }
}

/// An ios/Info.plist with a usage text to fill in for each Android
/// permission that iOS also asks about, or null if there is none.
String? infoPlistFor(Iterable<String> permissions) {
  final keys = {
    for (final permission in permissions)
      if (androidPermissionKeys[permission] case final String key) key,
  };
  if (keys.isEmpty) return null;
  final out = StringBuffer()
    ..writeln('<?xml version="1.0" encoding="UTF-8"?>')
    ..writeln('<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
        '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">')
    ..writeln('<!-- iOS shows each text when the extension first uses the '
        'feature. Say why the app needs it. -->')
    ..writeln('<plist version="1.0">')
    ..writeln('<dict>');
  for (final key in keys) {
    out
      ..writeln('  <key>$key</key>')
      ..writeln('  <string>TODO: why the app needs this</string>');
  }
  out
    ..writeln('</dict>')
    ..writeln('</plist>');
  return out.toString();
}

String componentName(Map<String, dynamic> component) =>
    simpleName(component['type'] as String);

String simpleName(String qualified) =>
    qualified.substring(qualified.lastIndexOf('.') + 1);

Iterable<String> blockNames(Map<String, dynamic> component) sync* {
  for (final key in const ['methods', 'events', 'blockProperties']) {
    for (final block in (component[key] as List? ?? const [])) {
      if (block is Map && block['name'] is String) {
        yield block['name'] as String;
      }
    }
  }
}

/// The dropdowns (OptionList enums) the components' blocks use, one per
/// class.
List<Map<String, dynamic>> optionLists(List<Map<String, dynamic>> components) {
  final found = <String, Map<String, dynamic>>{};
  void visit(Object? node) {
    if (node is Map) {
      final helper = node['helper'];
      if (helper is Map && helper['type'] == 'OPTION_LIST') {
        final data = helper['data'];
        if (data is Map && data['className'] is String) {
          found.putIfAbsent(
              data['className'] as String, () => data.cast<String, dynamic>());
        }
      }
      node.values.forEach(visit);
    } else if (node is List) {
      node.forEach(visit);
    }
  }

  components.forEach(visit);
  return found.values.toList();
}

String _stripComments(String code) => code
    .replaceAll(RegExp(r'/\*[\s\S]*?\*/'), '')
    .replaceAll(RegExp(r'//[^\n]*'), '');

const _swiftTypes = {
  'text': 'String',
  'number': 'Double',
  'boolean': 'Bool',
  'list': 'YailList<AnyObject>',
  'dictionary': 'YailDictionary',
  'component': 'Component',
};

const _swiftDefaults = {
  'String': '""',
  'Double': '0',
  'Bool': 'false',
  'YailList<AnyObject>': 'YailList<AnyObject>()',
  'YailDictionary': 'YailDictionary()',
};

/// The Swift type of a block type. A dropdown enum type
/// (`com.example.helpers.ColorEnum`) becomes the dropdown's Swift class.
String _swiftType(Object? type) {
  if (type is String && type.endsWith('Enum') && type.contains('.')) {
    return simpleName(type.substring(0, type.length - 'Enum'.length));
  }
  return _swiftTypes[type is String ? type : ''] ?? 'AnyObject';
}

String _default(String type) =>
    _swiftDefaults[type] ??
    (type == 'AnyObject' || type == 'Component'
        ? '"" as AnyObject'
        : '$type.values[0]');

/// The value that passes a parameter of Swift [type] to an event.
String _eventArgument(String name, String type) => switch (type) {
      'String' => '$name as NSString',
      'Double' || 'Bool' => 'NSNumber(value: $name)',
      _ => '$name as AnyObject',
    };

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
        if (param is Map)
          _eventArgument('${param['name']}', _swiftType(param['type'])),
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

/// The Swift class of a dropdown (an OptionList enum in helpers/). The
/// blocks look its options up by name, so each one is an @objc static let.
String swiftOptionList(Map<String, dynamic> dropdown) {
  final name = simpleName(dropdown['className'] as String);
  final text = dropdown['underlyingType'] != 'java.lang.Integer';
  final options = [
    for (final option in dropdown['options'] as List? ?? const [])
      if (option is Map) option,
  ];
  String literal(Object? value) => text
      ? '"${'$value'.replaceAll(r'\', r'\\').replaceAll('"', r'\"')}"'
      : '$value';
  final valueType = text ? 'String' : 'Int32';
  final out = StringBuffer()
    ..writeln('import Foundation')
    ..writeln()
    ..writeln('/// iOS side of the $name dropdown in helpers/. Keep each '
        'option name and value the same as in the Java enum.')
    ..writeln('@objc public class $name: NSObject, OptionList {');
  for (final option in options) {
    out.writeln('  @objc public static let ${option['name']} = '
        '$name(${literal(option['value'])})');
  }
  out
    ..writeln()
    ..writeln('  static let values: [$name] = '
        '[${options.map((el) => el['name']).join(', ')}]')
    ..writeln()
    ..writeln('  let value: $valueType')
    ..writeln()
    ..writeln('  private init(_ value: $valueType) {')
    ..writeln('    self.value = value')
    ..writeln('  }')
    ..writeln()
    ..writeln('  @objc public class func fromUnderlyingValue(_ value: '
        '$valueType) -> $name? {')
    ..writeln(r'    return values.first { $0.value == value }')
    ..writeln('  }')
    ..writeln()
    ..writeln('  @objc public func toUnderlyingValue() -> AnyObject {')
    ..writeln(text
        ? '    return value as NSString'
        : '    return NSNumber(value: value)')
    ..writeln('  }')
    ..writeln('}');
  return out.toString();
}
