import 'package:get_it/get_it.dart';
import 'package:test/test.dart';

import 'package:rush/src/commands/build/ios.dart';
import 'package:rush/src/services/logger.dart';

class _RecordingLogger extends Logger {
  final warnings = <String>[];
  final infos = <String>[];

  @override
  void warn(String message) => warnings.add(message);

  @override
  void info(String message) => infos.add(message);
}

void main() {
  final logger = _RecordingLogger();
  GetIt.I.registerSingleton<Logger>(logger);

  setUp(() {
    logger.warnings.clear();
    logger.infos.clear();
  });

  final dropdown = <String, dynamic>{
    'className': 'com.example.demo.helpers.Speed',
    'underlyingType': 'java.lang.String',
    'defaultOpt': 'Slow',
    'key': 'Speed',
    'options': [
      {'name': 'Slow', 'value': 'slow', 'deprecated': 'false'},
      {'name': 'Fast', 'value': 'fast', 'deprecated': 'false'},
    ],
  };

  final component = <String, dynamic>{
    'type': 'com.example.demo.Demo',
    'methods': [
      {
        'name': 'Add',
        'returnType': 'number',
        'params': [
          {'name': 'a', 'type': 'number'},
          {'name': 'b', 'type': 'number'},
        ],
      },
      {'name': 'Reset', 'params': <Object>[]},
      {
        'name': 'Go',
        'params': [
          {
            'name': 'speed',
            'type': 'com.example.demo.helpers.SpeedEnum',
            'helper': {'type': 'OPTION_LIST', 'data': dropdown},
          },
        ],
      },
    ],
    'events': [
      {
        'name': 'Changed',
        'params': [
          {'name': 'value', 'type': 'text'},
          {'name': 'count', 'type': 'number'},
        ],
      },
    ],
    'blockProperties': [
      {'name': 'Label', 'type': 'text', 'rw': 'read-write'},
    ],
  };

  const swiftDemo = '''
import Foundation

@objc public class Demo: NonvisibleComponent {
  @objc public var Label: String = ""
  @objc public func Add(_ a: Double, _ b: Double) -> Double { return a + b }
  @objc public func Reset() {}
  @objc public func Go(_ speed: Speed) {}
  @objc public func Changed(_ value: String, _ count: Double) {}
}
''';

  const swiftSpeed = '''
@objc public class Speed: NSObject, OptionList {
  @objc public static let Slow = Speed("slow")
  @objc public static let Fast = Speed("fast")
}
''';

  test('names the component after its class', () {
    expect(componentName(component), 'Demo');
  });

  test('lists every block', () {
    expect(blockNames(component), ['Add', 'Reset', 'Go', 'Changed', 'Label']);
  });

  test('writes a Swift class with every block', () {
    final swift = swiftSkeleton(component);
    expect(swift, contains('@objc public class Demo: NonvisibleComponent'));
    expect(
        swift,
        contains(
            '@objc public func Add(_ a: Double, _ b: Double) -> Double {'));
    expect(swift, contains('@objc public func Reset() {'));
    expect(swift, contains('@objc public func Go(_ speed: Speed) {'));
    expect(swift, contains('@objc public var Label: String {'));
    expect(
        swift,
        contains('EventDispatcher.dispatchEvent(of: self, called: "Changed", '
            'arguments: value as NSString, NSNumber(value: count))'));
  });

  test('finds the dropdowns the blocks use', () {
    final found = optionLists([component]);
    expect(found, hasLength(1));
    expect(found.single['className'], 'com.example.demo.helpers.Speed');
  });

  test('writes a Swift OptionList class for a dropdown', () {
    final swift = swiftOptionList(dropdown);
    expect(swift, contains('@objc public class Speed: NSObject, OptionList {'));
    expect(swift, contains('@objc public static let Slow = Speed("slow")'));
    expect(swift, contains('@objc public static let Fast = Speed("fast")'));
    expect(swift, contains('static let values: [Speed] = [Slow, Fast]'));
    expect(swift, contains('fromUnderlyingValue(_ value: String) -> Speed?'));
    expect(swift, contains('return value as NSString'));

    final numbers = swiftOptionList({
      ...dropdown,
      'underlyingType': 'java.lang.Integer',
      'options': [
        {'name': 'One', 'value': '1'},
      ],
    });
    expect(numbers, contains('@objc public static let One = Speed(1)'));
    expect(numbers, contains('return NSNumber(value: value)'));
  });

  test('reads Swift names', () {
    final swift = SwiftCode.of({
      'a.swift': '$swiftDemo$swiftSpeed'
          '// public class Hidden {}\n'
          'private struct Reader {}\n'
          '@objc public enum Mode: Int32 { case a }\n',
    });
    expect(swift.classes, containsAll(['Demo', 'Speed']));
    expect(swift.classes, isNot(contains('Hidden')));
    expect(swift.topLevelTypes, {'Demo', 'Speed', 'Reader', 'Mode'});
    expect(swift.objcMembers, containsAll(['Label', 'Add', 'Changed']));
    expect(swift.objcStaticMembers, {'Slow', 'Fast'});
  });

  test('finds nothing wrong in complete iOS code', () {
    final swift = SwiftCode.of({
      'Demo.swift': swiftDemo,
      'Speed.swift': swiftSpeed,
    });
    expect(swift.check([component]), 0);
    expect(logger.warnings, isEmpty);
  });

  test('warns about a missing dropdown class and options', () {
    expect(SwiftCode.of({'Demo.swift': swiftDemo}).check([component]), 1);
    expect(logger.warnings.single, contains('no Swift class named Speed'));

    logger.warnings.clear();
    final partial = SwiftCode.of({
      'Demo.swift': swiftDemo,
      'Speed.swift': swiftSpeed.replaceAll(
          '  @objc public static let Fast = Speed("fast")\n', ''),
    });
    expect(partial.check([component]), 1);
    expect(logger.warnings.single, contains('Missing: Fast'));
  });

  test('warns about names the iOS runtime already uses', () {
    final direction = {
      ...component,
      'methods': [
        {
          'name': 'Go',
          'params': [
            {
              'name': 'way',
              'type': 'text',
              'helper': {
                'type': 'OPTION_LIST',
                'data': {...dropdown, 'className': 'com.example.Direction'},
              },
            },
          ],
        },
      ],
      'events': <Object>[],
      'blockProperties': <Object>[],
    };
    final swift = SwiftCode.of({
      'Demo.swift': '@objc public class Demo: NonvisibleComponent {\n'
          '  @objc public func Go(_ way: String) {}\n}\n'
          'public class Form {}\n',
    });
    expect(swift.check([direction]), 2);
    expect(logger.warnings[0], contains('Swift type Form'));
    expect(logger.warnings[1], contains('dropdown Direction'));
  });

  test('reads the keys of ios/Info.plist', () {
    final swift = SwiftCode.of({'Demo.swift': swiftDemo}, '''
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>NSCameraUsageDescription</key>
  <string>To scan codes.</string>
  <key>UIBackgroundModes</key>
  <array><string>audio</string></array>
</dict>
</plist>
''');
    expect(swift.infoPlistKeys!.keys,
        ['NSCameraUsageDescription', 'UIBackgroundModes']);
    expect(SwiftCode.of({}, '<plist><dict>').infoPlistKeys, isNull);
    expect(swift.entries('com.example.demo').map((el) => el.name),
        ['com.example.demo/ios/Demo.swift', 'com.example.demo/ios/Info.plist']);
  });

  test('warns about Info.plist keys the iOS build leaves out', () {
    final swift = SwiftCode.of(
        {
          'Demo.swift': swiftDemo,
          'Speed.swift': swiftSpeed,
        },
        '<plist><dict><key>CFBundleIdentifier</key><string>x</string>'
        '</dict></plist>');
    expect(swift.check([component]), 1);
    expect(logger.warnings.single, contains('CFBundleIdentifier'));
  });

  test('asks for the usage text of the features the Swift code uses', () {
    final code = {
      'Demo.swift': swiftDemo,
      'Speed.swift': swiftSpeed,
      'Uses.swift': 'let store = CNContactStore()\n'
          'let health = HKHealthStore()\n',
    };
    expect(SwiftCode.of(code).check([component]), 1);
    expect(logger.warnings.single, contains('NSHealthShareUsageDescription'));
    expect(logger.infos.single, contains('NSContactsUsageDescription'));

    logger.warnings.clear();
    logger.infos.clear();
    final withText = SwiftCode.of(
        code,
        '<plist><dict>'
        '<key>NSHealthShareUsageDescription</key><string>Steps.</string>'
        '<key>NSContactsUsageDescription</key><string>Friends.</string>'
        '</dict></plist>');
    expect(withText.check([component]), 0);
    expect(logger.warnings, isEmpty);
    expect(logger.infos, isEmpty);
  });

  test('writes an Info.plist for the Android permissions', () {
    final permissions = manifestPermissions('''
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.CAMERA" />
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
  <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
</manifest>
''');
    expect(permissions, [
      'CAMERA',
      'INTERNET',
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION'
    ]);
    final plist = infoPlistFor(permissions)!;
    expect(RegExp('<key>').allMatches(plist), hasLength(2));
    expect(plist, contains('<key>NSCameraUsageDescription</key>'));
    expect(plist, contains('<key>NSLocationWhenInUseUsageDescription</key>'));
    expect(SwiftCode.of({}, plist).infoPlistKeys, hasLength(2));
    expect(infoPlistFor(['INTERNET']), isNull);
  });
}
