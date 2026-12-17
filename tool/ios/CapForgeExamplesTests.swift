// Runs the Swift side of the CapForge examples in App Inventor's iOS runtime
// (AIComponentKit), through the same YAIL the blocks make, and checks that
// each one answers like its Android side. The JSON expectations are the
// output of the Android JsonTools code with Gson 2.13.1.

import XCTest
@testable import AIComponentKit

class CapForgeExamplesTests: XCTestCase {
  private var interpreter: SCMInterpreter!
  private var form: ReplForm!

  override func setUpWithError() throws {
    interpreter = SCMInterpreter()
    let url = try XCTUnwrap(
      Bundle(for: ReplForm.self).url(forResource: "runtime", withExtension: "scm"),
      "runtime.scm is not in AIComponentKit")
    interpreter.evalForm(try String(contentsOf: url, encoding: .utf8))
    interpreter.evalForm("(set! *testing* #t)")
    if let exception = interpreter.exception {
      XCTFail("runtime.scm: \(exception.name.rawValue) \(exception.reason ?? "")")
      interpreter.clearException()
    }
    form = ReplForm()
    form.formName = "Screen1"
    interpreter.setCurrentForm(form)
    form.makeActive()
    eval("(clear-current-form)")
  }

  // MARK: - YAIL helpers

  @discardableResult
  private func eval(_ yail: String, file: StaticString = #filePath, line: UInt = #line) -> String {
    let result = interpreter.evalForm(yail) ?? "<nil>"
    if let exception = interpreter.exception {
      XCTFail("\(yail)\n  raised \(exception.name.rawValue): \(exception.reason ?? "")",
              file: file, line: line)
      interpreter.clearException()
    }
    return result
  }

  /// Checks that a YAIL expression equals a YAIL value, the way the = block compares.
  private func expect(_ yail: String, _ expected: String,
                      file: StaticString = #filePath, line: UInt = #line) {
    let same = eval("(yail-equal? \(yail) \(expected))", file: file, line: line)
    if same != "#t" {
      XCTFail("\(yail) gave \(eval(yail, file: file, line: line)), expected \(expected)",
              file: file, line: line)
    }
  }

  private func add(_ type: String, _ name: String,
                   file: StaticString = #filePath, line: UInt = #line) {
    eval("(add-component Screen1 \(type) \(name))", file: file, line: line)
  }

  /// The YAIL of a method block.
  private func call(_ component: String, _ method: String, _ args: [String] = [],
                    _ types: [String] = []) -> String {
    return "(call-component-method '\(component) '\(method) "
      + "(*list-for-runtime* \(args.joined(separator: " "))) '(\(types.joined(separator: " "))))"
  }

  private func get(_ component: String, _ property: String) -> String {
    return "(get-property '\(component) '\(property))"
  }

  private func set(_ component: String, _ property: String, _ value: String, _ type: String,
                   file: StaticString = #filePath, line: UInt = #line) {
    eval("(set-and-coerce-property! '\(component) '\(property) \(value) '\(type))",
         file: file, line: line)
  }

  /// A YAIL text literal.
  private func text(_ value: String) -> String {
    let escaped = value.replacingOccurrences(of: "\\", with: "\\\\")
      .replacingOccurrences(of: "\"", with: "\\\"")
    return "\"\(escaped)\""
  }

  // MARK: - Every example

  func testEveryExampleIsAComponent() {
    let types = [
      "com.capforge.texttools.TextTools", "com.capforge.mathplus.MathPlus",
      "com.capforge.deviceinfo.DeviceInfo", "com.capforge.haptics.Haptics",
      "com.capforge.clipboard.Clipboard", "com.capforge.cryptotools.CryptoTools",
      "com.capforge.simplehttp.SimpleHttp", "com.capforge.counter.Counter",
      "com.capforge.battery.Battery", "com.capforge.quotes.Quotes",
      "com.capforge.jsontools.JsonTools", "com.capforge.greeter.Greeter",
      "com.example.starterjava.StarterJava", "com.example.starterkotlin.StarterKotlin",
    ]
    for (i, type) in types.enumerated() {
      add(type, "C\(i)")
    }
    XCTAssertEqual(types.count, form.components.count)
  }

  // MARK: - Blocks through YAIL

  func testCounterBlocksAndDropdown() {
    add("com.capforge.counter.Counter", "Counter1")
    eval("(define milestone 0)")
    eval("(define-event Counter1 Milestone (count) (set! milestone count))")
    form.Initialize()

    expect(get("Counter1", "Step"), "1")
    let up = "(static-field com.capforge.counter.helpers.CountDirection \"Up\")"
    let down = "(static-field com.capforge.counter.helpers.CountDirection \"Down\")"
    for _ in 1...10 {
      eval(call("Counter1", "Move", [up], ["text"]))
    }
    expect(get("Counter1", "Count"), "10")
    expect("milestone", "10")

    set("Counter1", "Step", "3", "number")
    eval(call("Counter1", "Move", [down], ["text"]))
    expect(get("Counter1", "Count"), "7")
    eval(call("Counter1", "Move", ["\"down\""], ["text"]))
    expect(get("Counter1", "Count"), "4")
    eval(call("Counter1", "Reset"))
    expect(get("Counter1", "Count"), "0")

    XCTAssertEqual("down", CountDirection.Down.toUnderlyingValue() as? String)
    XCTAssertTrue(CountDirection.fromUnderlyingValue("up") === CountDirection.Up)
  }

  func testTextTools() {
    add("com.capforge.texttools.TextTools", "TextTools1")
    eval("(define joined \"\")")
    eval("(define-event TextTools1 Joined (result) (set! joined result))")
    form.Initialize()

    expect(get("TextTools1", "Separator"), "\" \"")
    set("TextTools1", "Separator", "\"-\"", "text")
    expect(call("TextTools1", "JoinWords", ["\"a\"", "\"b\""], ["text", "text"]), "\"a-b\"")
    expect("joined", "\"a-b\"")
    expect(call("TextTools1", "Reverse", ["\"abc\""], ["text"]), "\"cba\"")
    expect(call("TextTools1", "WordCount", ["\"  two words \""], ["text"]), "2")
    expect(call("TextTools1", "WordCount", ["\"   \""], ["text"]), "0")
  }

  func testMathPlus() {
    add("com.capforge.mathplus.MathPlus", "Math1")
    func math(_ method: String, _ args: String...) -> String {
      return call("Math1", method, args, args.map { _ in "number" })
    }
    expect(math("Factorial", "5"), "120")
    expect(math("Factorial", "-1"), "0")
    expect(math("Gcd", "-12", "18"), "6")
    expect(math("Lcm", "4", "6"), "12")
    expect(math("Lcm", "0", "6"), "0")
    expect(math("IsPrime", "97"), "#t")
    expect(math("IsPrime", "91"), "#f")
    expect(math("IsPrime", "1"), "#f")
    // Java's Math.round sends halves up.
    expect(math("RoundTo", "2.5", "0"), "3")
    expect(math("RoundTo", "-2.5", "0"), "-2")
    expect(math("RoundTo", "3.14159", "2"), "3.14")
    expect(math("RoundTo", "7.5", "-1"), "8")
    for _ in 1...20 {
      expect("(let ((r \(math("RandomBetween", "5", "1")))) (and (>= r 1) (<= r 5)))", "#t")
    }
  }

  func testCryptoTools() {
    add("com.capforge.cryptotools.CryptoTools", "Crypto1")
    func crypto(_ method: String, _ value: String) -> String {
      return call("Crypto1", method, [text(value)], ["text"])
    }
    expect(crypto("Base64Encode", "h\u{e9}llo"), "\"aMOpbGxv\"")
    expect(crypto("Base64Decode", "aMOpbGxv"), text("h\u{e9}llo"))
    // Android takes Base64 without its = padding and skips other characters.
    expect(crypto("Base64Decode", "aGk"), "\"hi\"")
    expect(crypto("Base64Decode", "aG k=\n"), "\"hi\"")
    expect(crypto("Base64Decode", "a"), "\"\"")
    expect(crypto("Sha256", "abc"),
           "\"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\"")
    expect(crypto("Md5", "abc"), "\"900150983cd24fb0d6963f7d28e17f72\"")
  }

  func testGreeterAndStarters() {
    add("com.capforge.greeter.Greeter", "Greeter1")
    add("com.example.starterjava.StarterJava", "Java1")
    add("com.example.starterkotlin.StarterKotlin", "Kotlin1")

    expect(get("Greeter1", "Name"), "\"World\"")
    set("Greeter1", "Name", "\"Ana\"", "text")
    expect(call("Greeter1", "Shout", ["\"hi\""], ["text"]), "\"HI!\"")
    let greeting = eval(call("Greeter1", "Greet"))
    XCTAssertTrue(greeting.contains(", Ana!"), greeting)

    let list = "(call-yail-primitive make-yail-list (*list-for-runtime* 1 2 \"3\") "
      + "'(any any any) \"make a list\")"
    expect(call("Java1", "SumAll", [list], ["list"]), "6")
    expect(call("Kotlin1", "SumAll", [list], ["list"]), "6")
  }

  // One test for each device example, so a hang names the example.

  func testDeviceInfo() {
    add("com.capforge.deviceinfo.DeviceInfo", "Device1")
    expect(get("Device1", "Platform"), "\"iOS\"")
    eval(get("Device1", "Model"))
    eval(get("Device1", "SystemVersion"))
    eval(get("Device1", "Language"))
    XCTAssertFalse(eval(call("Device1", "Summary")).isEmpty)
  }

  func testBattery() {
    add("com.capforge.battery.Battery", "Battery1")
    expect("(let ((l \(get("Battery1", "Level")))) (and (>= l -1) (<= l 100)))", "#t")
    eval(get("Battery1", "Charging"))
  }

  func testClipboard() {
    add("com.capforge.clipboard.Clipboard", "Clip1")
    eval(call("Clip1", "Copy", ["\"CapForge\""], ["text"]))
    expect(get("Clip1", "HasText"), "#t")
    expect(call("Clip1", "Paste"), "\"CapForge\"")
  }

  func testHaptics() {
    add("com.capforge.haptics.Haptics", "Haptics1")
    eval(call("Haptics1", "Vibrate", ["10"], ["number"]))
    eval(call("Haptics1", "Tap"))
    eval(call("Haptics1", "Impact"))
  }

  func testSimpleHttpTimeout() {
    add("com.capforge.simplehttp.SimpleHttp", "Http1")
    set("Http1", "Timeout", "2500", "number")
    expect(get("Http1", "Timeout"), "2500")
  }

  // MARK: - Same output as Android

  func testQuotes() {
    let quotes = Quotes(form)
    XCTAssertGreaterThan(quotes.Count, 0)
    XCTAssertFalse(quotes.QuoteAt(1).isEmpty)
    XCTAssertEqual("", quotes.QuoteAt(0))
    XCTAssertEqual("", quotes.QuoteAt(quotes.Count + 1))
    XCTAssertFalse(quotes.RandomQuote().isEmpty)
  }

  func testJsonToolsLikeGson() {
    let json = JsonTools(form)
    // (input, valid, Minify, PrettyPrint) from Gson on Android.
    let cases: [(String, Bool, String, String)] = [
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", true, "{\"b\":1,\"a\":[1,2.50,{}],\"d\":\"x<y & é\\n\",\"e\":true,\"f\":[]}", "{\n  \"b\": 1,\n  \"a\": [\n    1,\n    2.50,\n    {}\n  ],\n  \"d\": \"x<y & é\\n\",\n  \"e\": true,\n  \"f\": []\n}"),
      ("[1,null,\"two\"]", true, "[1,null,\"two\"]", "[\n  1,\n  null,\n  \"two\"\n]"),
      ("  42 ", true, "42", "42"),
      ("\"hi\"", true, "\"hi\"", "\"hi\""),
      ("{a:1}", false, "", ""),
      ("{\"a\":1,}", false, "", ""),
      ("", false, "", ""),
      ("nul", false, "", ""),
      ("NULL", true, "null", "null"),
      ("TRUE", true, "true", "true"),
      ("false", true, "false", "false"),
      ("01", false, "", ""),
      ("-0", true, "-0", "-0"),
      ("1.", false, "", ""),
      ("1e5", true, "1e5", "1e5"),
      ("-1.5E-3", true, "-1.5E-3", "-1.5E-3"),
      ("{\"a\":1,\"a\":2,\"b\":3}", true, "{\"a\":2,\"b\":3}", "{\n  \"a\": 2,\n  \"b\": 3\n}"),
      ("{\"k\":\"it\\'s\"}", true, "{\"k\":\"it's\"}", "{\n  \"k\": \"it's\"\n}"),
      ("[1 2]", false, "", ""),
      ("{\"x\":{\"y\":null,\"z\":[null]}}", true, "{\"x\":{\"z\":[null]}}", "{\n  \"x\": {\n    \"z\": [\n      null\n    ]\n  }\n}"),
      ("\"\\u2028\\u0001\"", true, "\"\\u2028\\u0001\"", "\"\\u2028\\u0001\""),
      ("{\"a\":1} x", false, "", ""),
      ("{\"q\":\"say \\\"hi\\\" \\\\ /\"}", true, "{\"q\":\"say \\\"hi\\\" \\\\ /\"}", "{\n  \"q\": \"say \\\"hi\\\" \\\\ /\"\n}"),
      ("{\"emoji\":\"\\ud83d\\ude00\"}", true, "{\"emoji\":\"\u{1F600}\"}", "{\n  \"emoji\": \"\u{1F600}\"\n}"),
      ("[[],{},[{}]]", true, "[[],{},[{}]]", "[\n  [],\n  {},\n  [\n    {}\n  ]\n]"),
      ("{\"n\":12345678901234567890}", true, "{\"n\":12345678901234567890}", "{\n  \"n\": 12345678901234567890\n}"),
    ]
    for (input, valid, minified, pretty) in cases {
      XCTAssertEqual(valid, json.IsValid(input), "IsValid \(input)")
      XCTAssertEqual(minified, json.Minify(input), "Minify \(input)")
      XCTAssertEqual(pretty, json.PrettyPrint(input), "PrettyPrint \(input)")
    }
    // (input, key, GetValue) from Gson on Android.
    let values: [(String, String, String)] = [
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", "a", "[1,2.50,{}]"),
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", "b", "1"),
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", "c", ""),
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", "d", "x<y & é\n"),
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", "e", "true"),
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", "f", "[]"),
      ("{\"b\":1,\"a\":[1,2.50,{}],\"c\":null,\"d\":\"x<y & \\u00e9\\n\",\"e\":true,\"f\":[]}", "zz", ""),
      ("{\"a\":1,\"a\":2,\"b\":3}", "a", "2"),
      ("{\"x\":{\"y\":null,\"z\":[null]}}", "x", "{\"y\":null,\"z\":[null]}"),
      ("[1,null,\"two\"]", "0", ""),
      ("{\"n\":12345678901234567890}", "n", "12345678901234567890"),
    ]
    for (input, key, value) in values {
      XCTAssertEqual(value, json.GetValue(input, key), "GetValue \(key) of \(input)")
    }

    add("com.capforge.jsontools.JsonTools", "Json1")
    expect(call("Json1", "GetValue", [text("{\"a\":[1,2]}"), "\"a\""], ["text", "text"]),
           "\"[1,2]\"")
    expect(call("Json1", "IsValid", ["\"{a:1}\""], ["text"]), "#f")
  }
}
