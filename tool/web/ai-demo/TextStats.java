package com.example.textstats;

import com.google.appinventor.components.annotations.DesignerProperty;
import com.google.appinventor.components.annotations.Extension;
import com.google.appinventor.components.annotations.SimpleEvent;
import com.google.appinventor.components.annotations.SimpleFunction;
import com.google.appinventor.components.annotations.SimpleProperty;
import com.google.appinventor.components.common.PropertyTypeConstants;
import com.google.appinventor.components.runtime.AndroidNonvisibleComponent;
import com.google.appinventor.components.runtime.ComponentContainer;
import com.google.appinventor.components.runtime.EventDispatcher;

@Extension(
        description = "Counts words and sentences and estimates the reading time of a text.",
        icon = "icon.png"
)
public class TextStats extends AndroidNonvisibleComponent {
    private int wordsPerMinute = 200;

    public TextStats(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleProperty(description = "The reading speed ReadingTime uses, in words per minute.")
    public int WordsPerMinute() {
        return wordsPerMinute;
    }

    @DesignerProperty(editorType = PropertyTypeConstants.PROPERTY_TYPE_NON_NEGATIVE_INTEGER, defaultValue = "200")
    @SimpleProperty
    public void WordsPerMinute(int value) {
        wordsPerMinute = Math.max(1, value);
    }

    @SimpleFunction(description = "The number of words in the text.")
    public int WordCount(String text) {
        String trimmed = text.trim();
        return trimmed.isEmpty() ? 0 : trimmed.split("\\s+").length;
    }

    @SimpleFunction(description = "The number of sentences in the text, ended by a period, ! or ?.")
    public int SentenceCount(String text) {
        int count = 0;
        boolean inSentence = false;
        for (char c : text.toCharArray()) {
            if (c == '.' || c == '!' || c == '?') {
                if (inSentence) {
                    count++;
                }
                inSentence = false;
            } else if (!Character.isWhitespace(c)) {
                inSentence = true;
            }
        }
        return inSentence ? count + 1 : count;
    }

    @SimpleFunction(description = "How long the text takes to read, in seconds, at WordsPerMinute.")
    public int ReadingTime(String text) {
        return (int) Math.ceil(WordCount(text) * 60.0 / wordsPerMinute);
    }

    @SimpleFunction(description = "Counts everything at once and fires Analyzed.")
    public void Analyze(String text) {
        Analyzed(WordCount(text), SentenceCount(text), ReadingTime(text));
    }

    @SimpleEvent(description = "The text was analyzed.")
    public void Analyzed(int words, int sentences, int seconds) {
        EventDispatcher.dispatchEvent(this, "Analyzed", words, sentences, seconds);
    }
}
