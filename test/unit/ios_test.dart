import 'package:test/test.dart';

import 'package:rush/src/commands/build/ios.dart';

void main() {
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
    ],
    'events': [
      {
        'name': 'Changed',
        'params': [
          {'name': 'value', 'type': 'text'},
        ],
      },
    ],
    'blockProperties': [
      {'name': 'Label', 'type': 'text', 'rw': 'read-write'},
    ],
  };

  test('names the component after its class', () {
    expect(componentName(component), 'Demo');
  });

  test('lists every block', () {
    expect(blockNames(component), ['Add', 'Reset', 'Changed', 'Label']);
  });

  test('writes a Swift class with every block', () {
    final swift = swiftSkeleton(component);
    expect(swift, contains('@objc public class Demo: NonvisibleComponent'));
    expect(
        swift,
        contains(
            '@objc public func Add(_ a: Double, _ b: Double) -> Double {'));
    expect(swift, contains('@objc public func Reset() {'));
    expect(swift, contains('@objc public var Label: String {'));
    expect(
        swift,
        contains('EventDispatcher.dispatchEvent(of: self, called: "Changed", '
            'arguments: value as AnyObject)'));
  });
}
