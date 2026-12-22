import Foundation

/// iOS side of TextStats: the same blocks, with the same results as on Android.
@objc public class TextStats: NonvisibleComponent {
  private var wordsPerMinute: Int32 = 200

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public var WordsPerMinute: Int32 {
    get { return wordsPerMinute }
    set { wordsPerMinute = max(1, newValue) }
  }

  @objc public func WordCount(_ text: String) -> Int32 {
    return Int32(text.split(whereSeparator: { $0.isWhitespace }).count)
  }

  @objc public func SentenceCount(_ text: String) -> Int32 {
    var count: Int32 = 0
    var inSentence = false
    for c in text {
      if c == "." || c == "!" || c == "?" {
        if inSentence { count += 1 }
        inSentence = false
      } else if !c.isWhitespace {
        inSentence = true
      }
    }
    return inSentence ? count + 1 : count
  }

  @objc public func ReadingTime(_ text: String) -> Int32 {
    return Int32((Double(WordCount(text)) * 60.0 / Double(wordsPerMinute)).rounded(.up))
  }

  @objc public func Analyze(_ text: String) {
    Analyzed(WordCount(text), SentenceCount(text), ReadingTime(text))
  }

  @objc public func Analyzed(_ words: Int32, _ sentences: Int32, _ seconds: Int32) {
    EventDispatcher.dispatchEvent(of: self, called: "Analyzed",
        arguments: NSNumber(value: words), NSNumber(value: sentences), NSNumber(value: seconds))
  }
}
