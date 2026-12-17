package com.capforge.texttools;

import com.google.appinventor.components.annotations.DesignerProperty;
import com.google.appinventor.components.annotations.Extension;
import com.google.appinventor.components.annotations.PropertyCategory;
import com.google.appinventor.components.annotations.SimpleEvent;
import com.google.appinventor.components.annotations.SimpleFunction;
import com.google.appinventor.components.annotations.SimpleProperty;
import com.google.appinventor.components.common.PropertyTypeConstants;
import com.google.appinventor.components.runtime.AndroidNonvisibleComponent;
import com.google.appinventor.components.runtime.ComponentContainer;
import com.google.appinventor.components.runtime.EventDispatcher;

@Extension(
        description = "Text tools that work on Android and iOS.",
        icon = "icon.png"
)
public class TextTools extends AndroidNonvisibleComponent {
    private String separator = " ";

    public TextTools(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleProperty(category = PropertyCategory.BEHAVIOR,
            description = "Text placed between words by JoinWords.")
    public String Separator() {
        return separator;
    }

    @DesignerProperty(editorType = PropertyTypeConstants.PROPERTY_TYPE_STRING, defaultValue = " ")
    @SimpleProperty
    public void Separator(String value) {
        separator = value;
    }

    @SimpleFunction(description = "Returns the text backwards.")
    public String Reverse(String text) {
        return new StringBuilder(text).reverse().toString();
    }

    @SimpleFunction(description = "Counts the words in the text.")
    public int WordCount(String text) {
        String t = text.trim();
        return t.isEmpty() ? 0 : t.split("\\s+").length;
    }

    @SimpleFunction(description = "Joins two words with the Separator and raises Joined.")
    public String JoinWords(String first, String second) {
        String result = first + separator + second;
        Joined(result);
        return result;
    }

    @SimpleEvent(description = "Raised after JoinWords with the joined text.")
    public void Joined(String result) {
        EventDispatcher.dispatchEvent(this, "Joined", result);
    }
}
