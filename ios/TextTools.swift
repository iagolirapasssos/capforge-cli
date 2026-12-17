import Foundation

/// iOS side of TextTools: same class name and same block names as the Java class.
@objc public class TextTools: NonvisibleComponent {
  private var separator = " "

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public var Separator: String {
    get { return separator }
    set { separator = newValue }
  }

  @objc public func Reverse(_ text: String) -> String {
    return String(text.reversed())
  }

  @objc public func WordCount(_ text: String) -> Int32 {
    return Int32(text.split(whereSeparator: { $0.isWhitespace }).count)
  }

  @objc public func JoinWords(_ first: String, _ second: String) -> String {
    let result = first + separator + second
    Joined(result)
    return result
  }

  @objc public func Joined(_ result: String) {
    EventDispatcher.dispatchEvent(of: self, called: "Joined", arguments: result as NSString)
  }
}
