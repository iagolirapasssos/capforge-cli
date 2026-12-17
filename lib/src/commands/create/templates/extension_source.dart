String getExtensionTempJava(String name, String org) {
  return '''
package $org;

import com.google.appinventor.components.annotations.Extension;
import com.google.appinventor.components.annotations.SimpleFunction;
import com.google.appinventor.components.runtime.util.YailList;
import com.google.appinventor.components.runtime.ComponentContainer;
import com.google.appinventor.components.runtime.errors.YailRuntimeError;
import com.google.appinventor.components.runtime.AndroidNonvisibleComponent;

@Extension(
        description = "Extension component for $name. Built with CapForge CLI.",
        icon = "icon.png"
)
public class $name extends AndroidNonvisibleComponent {

    public $name(ComponentContainer container) {
        super(container.\$form());
    }

    @SimpleFunction(description = "Returns the sum of the given list of integers.")
    public int SumAll(YailList listOfInts) {
        int sum = 0;

        for (final Object o : listOfInts.toArray()) {
            try {
                sum += Integer.parseInt(o.toString());
            } catch (NumberFormatException e) {
                throw new YailRuntimeError(e.toString(), "NumberFormatException");
            }
        }

        return sum;
    }
}
''';
}

String getExtensionTempKt(String name, String org) {
  return '''
package $org

import com.google.appinventor.components.annotations.Extension
import com.google.appinventor.components.annotations.SimpleFunction
import com.google.appinventor.components.runtime.AndroidNonvisibleComponent
import com.google.appinventor.components.runtime.ComponentContainer
import com.google.appinventor.components.runtime.util.YailList

@Extension(
        description = "Extension component for $name. Built with CapForge CLI.",
        icon = "icon.png"
)
class $name(
    private val container: ComponentContainer
) : AndroidNonvisibleComponent(container.`\$form`()) {

    @SimpleFunction(description = "Returns the sum of the given list of integers.")
    fun SumAll(listOfInts: YailList): Int {
        return listOfInts.sumOf {
            it.toString().toIntOrNull() ?: 0
        }
    }
}
''';
}

/// The iOS side of the starter extension. CapForge packs ios/*.swift into the
/// AIX so that CapForge Studio can build the extension into iOS apps.
String getExtensionTempSwift(String name) {
  return '''
import Foundation

/// iOS side of $name. Keep the class name and every block name the same as in
/// the Android code.
@objc public class $name: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  /// Returns the sum of all integers from the given list. Like the Android
  /// side, an item that isn't a whole number stops the sum with an error.
  @objc public func SumAll(_ listOfInts: YailList<AnyObject>) -> Int32 {
    var sum: Int32 = 0
    for item in listOfInts {
      let text = (item as? NSNumber)?.stringValue ?? "\\(item)"
      guard let number = Int32(text) else {
        _form?.dispatchErrorOccurredEvent(self, "SumAll", ErrorMessage.ERROR_EXTENSION_ERROR,
            1, "$name", "\\(text) is not a whole number.")
        return 0
      }
      sum = sum &+ number
    }
    return sum
  }
}
''';
}
