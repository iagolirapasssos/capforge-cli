// Example extensions for the web editor. Each one is a whole CapForge CLI project:
// an @Extension class for Android (Java or Kotlin) and a Swift class for iOS with
// the same blocks. tool/web/build_examples.mjs writes them to disk so that CI
// builds every one with `capforge build`.

import { newProjectFiles, config, manifest, readme } from './templates.js';

const A = 'com.google.appinventor.components.annotations.';
const R = 'com.google.appinventor.components.runtime.';

function imports(list) {
  return list.map((i) => `import ${i};`).join('\n');
}

function manifestWith(pkg, permissions) {
  const base = manifest(pkg);
  if (!permissions.length) return base;
  const lines = permissions.map((p) => `    <uses-permission android:name="${p}"/>`).join('\n');
  return base.replace('\n</manifest>', `\n${lines}\n\n</manifest>`);
}

function configWith({ kotlin = false, minSdk = 21, deps = [], assets = [] }) {
  let c = config(kotlin);
  if (minSdk !== 21) c = c.replace('min_sdk: 21', `min_sdk: ${minSdk}`);
  if (deps.length) {
    const items = deps.map((d) => `- ${d}`).join('\n');
    if (kotlin) c = c.replace(/^dependencies:\n/m, `dependencies:\n${items}\n`);
    else c = c.replace(/^#dependencies:\n/m, `dependencies:\n${items}\n`);
  }
  if (assets.length) {
    c = c.replace(/^#assets:\n#- data\.json\n/m, `assets:\n${assets.map((a) => `- ${a}`).join('\n')}\n`);
  }
  return c;
}

const EXAMPLES = [
  {
    id: 'texttools',
    name: 'TextTools',
    pkg: 'com.capforge.texttools',
    icon: 'text_fields',
    title: { pt: 'Ferramentas de texto', en: 'Text tools' },
    about: {
      pt: 'Inverter, contar palavras e juntar textos. Mostra função, propriedade do designer e evento.',
      en: 'Reverse text, count words and join words. Shows a function, a designer property and an event.',
    },
    java: `package com.capforge.texttools;

${imports([A + 'DesignerProperty', A + 'Extension', A + 'PropertyCategory', A + 'SimpleEvent', A + 'SimpleFunction', A + 'SimpleProperty',
  'com.google.appinventor.components.common.PropertyTypeConstants', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer', R + 'EventDispatcher'])}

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
        return t.isEmpty() ? 0 : t.split("\\\\s+").length;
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
`,
    swift: `import Foundation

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
`,
  },
  {
    id: 'mathplus',
    name: 'MathPlus',
    pkg: 'com.capforge.mathplus',
    icon: 'calculate',
    title: { pt: 'Matemática extra', en: 'More math' },
    about: {
      pt: 'Fatorial, MDC, MMC, números primos, arredondamento e sorteio. Só funções.',
      en: 'Factorial, GCD, LCM, primes, rounding and random numbers. Functions only.',
    },
    java: `package com.capforge.mathplus;

${imports([A + 'Extension', A + 'SimpleFunction', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer', 'java.util.Random'])}

@Extension(
        description = "Math blocks App Inventor doesn't have, on Android and iOS.",
        icon = "icon.png"
)
public class MathPlus extends AndroidNonvisibleComponent {
    private final Random random = new Random();

    public MathPlus(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleFunction(description = "n! (n factorial). Returns 0 for negative numbers.")
    public double Factorial(int n) {
        if (n < 0) {
            return 0;
        }
        double result = 1;
        for (int i = 2; i <= n; i++) {
            result *= i;
        }
        return result;
    }

    @SimpleFunction(description = "Greatest common divisor of two whole numbers.")
    public long Gcd(long a, long b) {
        a = Math.abs(a);
        b = Math.abs(b);
        while (b != 0) {
            long t = a % b;
            a = b;
            b = t;
        }
        return a;
    }

    @SimpleFunction(description = "Least common multiple of two whole numbers.")
    public long Lcm(long a, long b) {
        if (a == 0 || b == 0) {
            return 0;
        }
        return Math.abs(a / Gcd(a, b) * b);
    }

    @SimpleFunction(description = "True if the number is prime.")
    public boolean IsPrime(long n) {
        if (n < 2) {
            return false;
        }
        for (long i = 2; i * i <= n; i++) {
            if (n % i == 0) {
                return false;
            }
        }
        return true;
    }

    @SimpleFunction(description = "Rounds the number to the given decimal places.")
    public double RoundTo(double value, int decimals) {
        double factor = Math.pow(10, Math.max(0, decimals));
        return Math.round(value * factor) / factor;
    }

    @SimpleFunction(description = "A random whole number from min to max, both included.")
    public int RandomBetween(int min, int max) {
        if (max < min) {
            int t = min;
            min = max;
            max = t;
        }
        return min + random.nextInt(max - min + 1);
    }
}
`,
    swift: `import Foundation

/// iOS side of MathPlus: same class name and same block names as the Java class.
@objc public class MathPlus: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public func Factorial(_ n: Int32) -> Double {
    if n < 0 { return 0 }
    var result = 1.0
    if n >= 2 {
      for i in 2...Int(n) { result *= Double(i) }
    }
    return result
  }

  @objc public func Gcd(_ a: Int64, _ b: Int64) -> Int64 {
    var x = abs(a), y = abs(b)
    while y != 0 { (x, y) = (y, x % y) }
    return x
  }

  @objc public func Lcm(_ a: Int64, _ b: Int64) -> Int64 {
    if a == 0 || b == 0 { return 0 }
    return abs(a / Gcd(a, b) * b)
  }

  @objc public func IsPrime(_ n: Int64) -> Bool {
    if n < 2 { return false }
    var i: Int64 = 2
    while i * i <= n {
      if n % i == 0 { return false }
      i += 1
    }
    return true
  }

  @objc public func RoundTo(_ value: Double, _ decimals: Int32) -> Double {
    let factor = pow(10.0, Double(max(0, decimals)))
    return (value * factor).rounded() / factor
  }

  @objc public func RandomBetween(_ min: Int32, _ max: Int32) -> Int32 {
    return Int32.random(in: Swift.min(min, max)...Swift.max(min, max))
  }
}
`,
  },
  {
    id: 'deviceinfo',
    name: 'DeviceInfo',
    pkg: 'com.capforge.deviceinfo',
    icon: 'smartphone',
    title: { pt: 'Informações do aparelho', en: 'Device info' },
    about: {
      pt: 'Modelo, sistema e idioma do celular. Mostra propriedades só de leitura.',
      en: 'Model, system and language of the phone. Shows read-only properties.',
    },
    java: `package com.capforge.deviceinfo;

${imports(['android.os.Build', A + 'Extension', A + 'PropertyCategory', A + 'SimpleFunction', A + 'SimpleProperty',
  R + 'AndroidNonvisibleComponent', R + 'ComponentContainer', 'java.util.Locale'])}

@Extension(
        description = "Model, system and language of the phone, on Android and iOS.",
        icon = "icon.png"
)
public class DeviceInfo extends AndroidNonvisibleComponent {

    public DeviceInfo(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleProperty(category = PropertyCategory.BEHAVIOR, description = "Android or iOS.")
    public String Platform() {
        return "Android";
    }

    @SimpleProperty(category = PropertyCategory.BEHAVIOR, description = "The phone's model, such as Pixel 8 or iPhone.")
    public String Model() {
        return Build.MANUFACTURER + " " + Build.MODEL;
    }

    @SimpleProperty(category = PropertyCategory.BEHAVIOR, description = "The version of the operating system, such as 14 or 17.4.")
    public String SystemVersion() {
        return Build.VERSION.RELEASE;
    }

    @SimpleProperty(category = PropertyCategory.BEHAVIOR, description = "The phone's language code, such as pt or en.")
    public String Language() {
        return Locale.getDefault().getLanguage();
    }

    @SimpleFunction(description = "One line that describes the phone.")
    public String Summary() {
        return Platform() + " " + SystemVersion() + ", " + Model() + ", " + Language();
    }
}
`,
    swift: `import Foundation
import UIKit

/// iOS side of DeviceInfo: same class name and same block names as the Java class.
@objc public class DeviceInfo: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public var Platform: String { return "iOS" }

  @objc public var Model: String { return UIDevice.current.model }

  @objc public var SystemVersion: String { return UIDevice.current.systemVersion }

  @objc public var Language: String {
    return Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "en"
  }

  @objc public func Summary() -> String {
    return "\\(Platform) \\(SystemVersion), \\(Model), \\(Language)"
  }
}
`,
  },
  {
    id: 'haptics',
    name: 'Haptics',
    pkg: 'com.capforge.haptics',
    icon: 'vibration',
    title: { pt: 'Vibração', en: 'Haptics' },
    about: {
      pt: 'Vibração e toque de resposta. Mostra uma permissão declarada no AndroidManifest.xml.',
      en: 'Vibration and touch feedback. Shows a permission declared in AndroidManifest.xml.',
    },
    permissions: ['android.permission.VIBRATE'],
    java: `package com.capforge.haptics;

${imports(['android.content.Context', 'android.os.Build', 'android.os.VibrationEffect', 'android.os.Vibrator',
  A + 'Extension', A + 'SimpleFunction', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer'])}

@Extension(
        description = "Vibration and touch feedback, on Android and iOS.",
        icon = "icon.png"
)
public class Haptics extends AndroidNonvisibleComponent {
    private final Vibrator vibrator;

    public Haptics(ComponentContainer container) {
        super(container.$form());
        vibrator = (Vibrator) container.$context().getSystemService(Context.VIBRATOR_SERVICE);
    }

    private void buzz(long millis, int amplitude) {
        if (vibrator == null) {
            return;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            vibrator.vibrate(VibrationEffect.createOneShot(millis, amplitude));
        } else {
            vibrator.vibrate(millis);
        }
    }

    @SimpleFunction(description = "Vibrates for the given milliseconds.")
    public void Vibrate(int milliseconds) {
        buzz(Math.max(1, milliseconds), 255);
    }

    @SimpleFunction(description = "A short, light tap, as when a button is pressed.")
    public void Tap() {
        buzz(15, 80);
    }

    @SimpleFunction(description = "A stronger tap, to confirm an action.")
    public void Impact() {
        buzz(40, 255);
    }
}
`,
    swift: `import AudioToolbox
import Foundation
import UIKit

/// iOS side of Haptics. iOS has no vibration length, so Vibrate plays the
/// system vibration; Tap and Impact use the Taptic Engine.
@objc public class Haptics: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public func Vibrate(_ milliseconds: Int32) {
    AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
  }

  @objc public func Tap() {
    let generator = UIImpactFeedbackGenerator(style: .light)
    generator.prepare()
    generator.impactOccurred()
  }

  @objc public func Impact() {
    let generator = UIImpactFeedbackGenerator(style: .heavy)
    generator.prepare()
    generator.impactOccurred()
  }
}
`,
  },
  {
    id: 'clipboard',
    name: 'Clipboard',
    pkg: 'com.capforge.clipboard',
    icon: 'content_paste',
    title: { pt: 'Área de transferência', en: 'Clipboard' },
    about: {
      pt: 'Copiar e colar texto. Mostra como usar um serviço do Android pelo form.',
      en: 'Copy and paste text. Shows how to use an Android service through form.',
    },
    java: `package com.capforge.clipboard;

${imports(['android.content.ClipData', 'android.content.ClipboardManager', 'android.content.Context',
  A + 'Extension', A + 'SimpleFunction', A + 'SimpleProperty', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer'])}

@Extension(
        description = "Copies and pastes text, on Android and iOS.",
        icon = "icon.png"
)
public class Clipboard extends AndroidNonvisibleComponent {
    private final ClipboardManager clipboard;

    public Clipboard(ComponentContainer container) {
        super(container.$form());
        clipboard = (ClipboardManager) form.getSystemService(Context.CLIPBOARD_SERVICE);
    }

    @SimpleFunction(description = "Copies the text to the clipboard.")
    public void Copy(String text) {
        clipboard.setPrimaryClip(ClipData.newPlainText("text", text));
    }

    @SimpleFunction(description = "The text in the clipboard, or empty text if there is none.")
    public String Paste() {
        ClipData clip = clipboard.getPrimaryClip();
        if (clip == null || clip.getItemCount() == 0) {
            return "";
        }
        CharSequence text = clip.getItemAt(0).coerceToText(form);
        return text == null ? "" : text.toString();
    }

    @SimpleProperty(description = "True if the clipboard has something in it.")
    public boolean HasText() {
        return clipboard.hasPrimaryClip();
    }
}
`,
    swift: `import Foundation
import UIKit

/// iOS side of Clipboard: same class name and same block names as the Java class.
@objc public class Clipboard: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public func Copy(_ text: String) {
    UIPasteboard.general.string = text
  }

  @objc public func Paste() -> String {
    return UIPasteboard.general.string ?? ""
  }

  @objc public var HasText: Bool { return UIPasteboard.general.hasStrings }
}
`,
  },
  {
    id: 'cryptotools',
    name: 'CryptoTools',
    pkg: 'com.capforge.cryptotools',
    icon: 'key',
    title: { pt: 'Base64 e hash', en: 'Base64 and hashes' },
    about: {
      pt: 'Codifica e decodifica Base64 e calcula SHA-256 e MD5. Mostra como relatar erros.',
      en: 'Encodes and decodes Base64 and computes SHA-256 and MD5. Shows how to report errors.',
    },
    java: `package com.capforge.cryptotools;

${imports(['android.util.Base64', A + 'Extension', A + 'SimpleFunction', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer',
  R + 'util.ErrorMessages', 'java.nio.charset.StandardCharsets', 'java.security.MessageDigest', 'java.security.NoSuchAlgorithmException'])}

@Extension(
        description = "Base64, SHA-256 and MD5, on Android and iOS.",
        icon = "icon.png"
)
public class CryptoTools extends AndroidNonvisibleComponent {

    public CryptoTools(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleFunction(description = "Encodes the text as Base64.")
    public String Base64Encode(String text) {
        return Base64.encodeToString(text.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
    }

    @SimpleFunction(description = "Decodes Base64 back to text. Reports an error and returns empty text if it isn't Base64.")
    public String Base64Decode(String base64) {
        try {
            return new String(Base64.decode(base64, Base64.DEFAULT), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            form.dispatchErrorOccurredEvent(this, "Base64Decode", ErrorMessages.ERROR_EXTENSION_ERROR,
                    1, "CryptoTools", "The text is not valid Base64.");
            return "";
        }
    }

    @SimpleFunction(description = "The SHA-256 hash of the text, in hexadecimal.")
    public String Sha256(String text) {
        return digest("SHA-256", text);
    }

    @SimpleFunction(description = "The MD5 hash of the text, in hexadecimal. Not for passwords.")
    public String Md5(String text) {
        return digest("MD5", text);
    }

    private static String digest(String algorithm, String text) {
        try {
            byte[] hash = MessageDigest.getInstance(algorithm).digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            return "";
        }
    }
}
`,
    swift: `import CryptoKit
import Foundation

/// iOS side of CryptoTools: same class name and same block names as the Java class.
@objc public class CryptoTools: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public func Base64Encode(_ text: String) -> String {
    return Data(text.utf8).base64EncodedString()
  }

  @objc public func Base64Decode(_ base64: String) -> String {
    guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters) else { return "" }
    return String(decoding: data, as: UTF8.self)
  }

  @objc public func Sha256(_ text: String) -> String {
    return SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  @objc public func Md5(_ text: String) -> String {
    return Insecure.MD5.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
  }
}
`,
  },
  {
    id: 'simplehttp',
    name: 'SimpleHttp',
    pkg: 'com.capforge.simplehttp',
    icon: 'cloud_download',
    title: { pt: 'Requisição HTTP', en: 'HTTP request' },
    about: {
      pt: 'Baixa um endereço em segundo plano e entrega o resultado num evento, sem travar o app.',
      en: 'Fetches a URL in the background and delivers the result in an event, without freezing the app.',
    },
    permissions: ['android.permission.INTERNET'],
    java: `package com.capforge.simplehttp;

${imports([A + 'Extension', A + 'SimpleEvent', A + 'SimpleFunction', A + 'SimpleProperty', A + 'DesignerProperty',
  'com.google.appinventor.components.common.PropertyTypeConstants', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer', R + 'EventDispatcher',
  'java.io.ByteArrayOutputStream', 'java.io.InputStream', 'java.net.HttpURLConnection', 'java.net.URL'])}

@Extension(
        description = "Fetches text from the web without freezing the app, on Android and iOS.",
        icon = "icon.png"
)
public class SimpleHttp extends AndroidNonvisibleComponent {
    private int timeout = 15000;

    public SimpleHttp(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleProperty(description = "How long to wait for an answer, in milliseconds.")
    public int Timeout() {
        return timeout;
    }

    @DesignerProperty(editorType = PropertyTypeConstants.PROPERTY_TYPE_NON_NEGATIVE_INTEGER, defaultValue = "15000")
    @SimpleProperty
    public void Timeout(int milliseconds) {
        timeout = milliseconds;
    }

    @SimpleFunction(description = "Fetches the URL. GotText fires with the answer.")
    public void Get(final String url) {
        new Thread(() -> {
            int code = -1;
            String body;
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(timeout);
                connection.setReadTimeout(timeout);
                code = connection.getResponseCode();
                InputStream in = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] buffer = new byte[8192];
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        out.write(buffer, 0, n);
                    }
                    in.close();
                }
                body = out.toString("UTF-8");
                connection.disconnect();
            } catch (Exception e) {
                body = e.getMessage() == null ? e.toString() : e.getMessage();
            }
            final int status = code;
            final String text = body;
            form.runOnUiThread(() -> GotText(url, status, text));
        }).start();
    }

    @SimpleEvent(description = "The answer to Get. The status code is -1 when the URL couldn't be reached.")
    public void GotText(String url, int statusCode, String text) {
        EventDispatcher.dispatchEvent(this, "GotText", url, statusCode, text);
    }
}
`,
    swift: `import Foundation

/// iOS side of SimpleHttp: same class name and same block names as the Java class.
@objc public class SimpleHttp: NonvisibleComponent {
  private var timeout: Int32 = 15000

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public var Timeout: Int32 {
    get { return timeout }
    set { timeout = newValue }
  }

  @objc public func Get(_ url: String) {
    guard let address = URL(string: url) else {
      GotText(url, -1, "Invalid URL")
      return
    }
    var request = URLRequest(url: address)
    request.timeoutInterval = TimeInterval(timeout) / 1000
    URLSession.shared.dataTask(with: request) { data, response, error in
      let status = Int32((response as? HTTPURLResponse)?.statusCode ?? -1)
      let text = data.map { String(decoding: $0, as: UTF8.self) } ?? (error?.localizedDescription ?? "")
      DispatchQueue.main.async { self.GotText(url, status, text) }
    }.resume()
  }

  @objc public func GotText(_ url: String, _ statusCode: Int32, _ text: String) {
    EventDispatcher.dispatchEvent(of: self, called: "GotText",
        arguments: url as NSString, NSNumber(value: statusCode), text as NSString)
  }
}
`,
  },
  {
    id: 'counter',
    name: 'Counter',
    pkg: 'com.capforge.counter',
    icon: 'exposure_plus_1',
    title: { pt: 'Contador com lista suspensa', en: 'Counter with a dropdown' },
    about: {
      pt: 'Conta para cima ou para baixo com um bloco de lista suspensa (enum na pasta helpers).',
      en: 'Counts up or down with a dropdown block (an enum in the helpers folder).',
    },
    extraJava: {
      'helpers/Direction.java': `package com.capforge.counter.helpers;

import com.google.appinventor.components.common.Default;
import com.google.appinventor.components.common.OptionList;

public enum Direction implements OptionList<String> {
    /** Counts upwards. */
    @Default
    Up("up"),
    /** Counts downwards. */
    Down("down");

    private final String value;

    Direction(String value) {
        this.value = value;
    }

    public String toUnderlyingValue() {
        return value;
    }
}
`,
    },
    java: `package com.capforge.counter;

${imports(['com.capforge.counter.helpers.Direction', A + 'DesignerProperty', A + 'Extension', A + 'Options', A + 'SimpleEvent', A + 'SimpleFunction', A + 'SimpleProperty',
  'com.google.appinventor.components.common.PropertyTypeConstants', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer', R + 'EventDispatcher'])}

@Extension(
        description = "Counts up or down, on Android and iOS.",
        icon = "icon.png"
)
public class Counter extends AndroidNonvisibleComponent {
    private int count = 0;
    private int step = 1;

    public Counter(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleProperty(description = "The current count.")
    public int Count() {
        return count;
    }

    @SimpleProperty(description = "How much each Move changes the count.")
    public int Step() {
        return step;
    }

    @DesignerProperty(editorType = PropertyTypeConstants.PROPERTY_TYPE_NON_NEGATIVE_INTEGER, defaultValue = "1")
    @SimpleProperty
    public void Step(int value) {
        step = value;
    }

    @SimpleFunction(description = "Moves the count up or down by Step.")
    public void Move(@Options(Direction.class) String direction) {
        count += Direction.Down.toUnderlyingValue().equals(direction) ? -step : step;
        if (count != 0 && count % 10 == 0) {
            Milestone(count);
        }
    }

    @SimpleFunction(description = "Sets the count back to zero.")
    public void Reset() {
        count = 0;
    }

    @SimpleEvent(description = "The count reached a multiple of ten.")
    public void Milestone(int count) {
        EventDispatcher.dispatchEvent(this, "Milestone", count);
    }
}
`,
    swift: `import Foundation

/// iOS side of Counter. The Direction dropdown arrives as its text, "up" or "down".
@objc public class Counter: NonvisibleComponent {
  private var count: Int32 = 0
  private var step: Int32 = 1

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public var Count: Int32 { return count }

  @objc public var Step: Int32 {
    get { return step }
    set { step = newValue }
  }

  @objc public func Move(_ direction: String) {
    count += direction == "down" ? -step : step
    if count != 0 && count % 10 == 0 {
      Milestone(count)
    }
  }

  @objc public func Reset() {
    count = 0
  }

  @objc public func Milestone(_ count: Int32) {
    EventDispatcher.dispatchEvent(of: self, called: "Milestone", arguments: NSNumber(value: count))
  }
}
`,
  },
  {
    id: 'battery',
    name: 'Battery',
    pkg: 'com.capforge.battery',
    icon: 'battery_charging_full',
    title: { pt: 'Bateria', en: 'Battery' },
    about: {
      pt: 'Nível da bateria e se o celular está carregando.',
      en: 'Battery level and whether the phone is charging.',
    },
    java: `package com.capforge.battery;

${imports(['android.content.Intent', 'android.content.IntentFilter', 'android.os.BatteryManager',
  A + 'Extension', A + 'SimpleProperty', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer'])}

@Extension(
        description = "Battery level and charging state, on Android and iOS.",
        icon = "icon.png"
)
public class Battery extends AndroidNonvisibleComponent {

    public Battery(ComponentContainer container) {
        super(container.$form());
    }

    private Intent status() {
        return form.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
    }

    @SimpleProperty(description = "Battery level from 0 to 100, or -1 if unknown.")
    public int Level() {
        Intent intent = status();
        if (intent == null) {
            return -1;
        }
        int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
        return level < 0 || scale <= 0 ? -1 : level * 100 / scale;
    }

    @SimpleProperty(description = "True while the phone is charging or full on the charger.")
    public boolean Charging() {
        Intent intent = status();
        if (intent == null) {
            return false;
        }
        int state = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        return state == BatteryManager.BATTERY_STATUS_CHARGING || state == BatteryManager.BATTERY_STATUS_FULL;
    }
}
`,
    swift: `import Foundation
import UIKit

/// iOS side of Battery: same class name and same block names as the Java class.
@objc public class Battery: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
    UIDevice.current.isBatteryMonitoringEnabled = true
  }

  @objc public var Level: Int32 {
    let level = UIDevice.current.batteryLevel
    return level < 0 ? -1 : Int32((level * 100).rounded())
  }

  @objc public var Charging: Bool {
    let state = UIDevice.current.batteryState
    return state == .charging || state == .full
  }
}
`,
  },
  {
    id: 'quotes',
    name: 'Quotes',
    pkg: 'com.capforge.quotes',
    icon: 'format_quote',
    title: { pt: 'Frases (com asset)', en: 'Quotes (with an asset)' },
    about: {
      pt: 'Sorteia frases de um arquivo assets/quotes.txt declarado no capforge.yml.',
      en: 'Picks quotes from assets/quotes.txt, declared in capforge.yml.',
    },
    assets: { 'quotes.txt': 'Simplicity is the soul of efficiency.\nMake it work, make it right, make it fast.\nLearning never exhausts the mind.\nThe best way to predict the future is to invent it.\nSmall steps every day.\n' },
    java: `package com.capforge.quotes;

${imports([A + 'Extension', A + 'SimpleFunction', A + 'SimpleProperty', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer',
  'java.io.BufferedReader', 'java.io.IOException', 'java.io.InputStream', 'java.io.InputStreamReader', 'java.nio.charset.StandardCharsets',
  'java.util.ArrayList', 'java.util.List', 'java.util.Random'])}

@Extension(
        description = "Random quotes from a text file the extension ships.",
        icon = "icon.png"
)
public class Quotes extends AndroidNonvisibleComponent {
    private final List<String> quotes = new ArrayList<>();
    private final Random random = new Random();

    public Quotes(ComponentContainer container) {
        super(container.$form());
        try (InputStream in = form.openAssetForExtension(this, "quotes.txt");
             BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (!line.trim().isEmpty()) {
                    quotes.add(line.trim());
                }
            }
        } catch (IOException e) {
            quotes.add("Could not read quotes.txt");
        }
    }

    @SimpleProperty(description = "How many quotes there are.")
    public int Count() {
        return quotes.size();
    }

    @SimpleFunction(description = "A random quote.")
    public String RandomQuote() {
        return quotes.isEmpty() ? "" : quotes.get(random.nextInt(quotes.size()));
    }

    @SimpleFunction(description = "The quote at a position, starting at 1.")
    public String QuoteAt(int index) {
        return index < 1 || index > quotes.size() ? "" : quotes.get(index - 1);
    }
}
`,
    swift: `import Foundation

/// iOS side of Quotes. It keeps the same quotes as assets/quotes.txt.
@objc public class Quotes: NonvisibleComponent {
  private let quotes = [
    "Simplicity is the soul of efficiency.",
    "Make it work, make it right, make it fast.",
    "Learning never exhausts the mind.",
    "The best way to predict the future is to invent it.",
    "Small steps every day.",
  ]

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public var Count: Int32 { return Int32(quotes.count) }

  @objc public func RandomQuote() -> String {
    return quotes.randomElement() ?? ""
  }

  @objc public func QuoteAt(_ index: Int32) -> String {
    return index < 1 || Int(index) > quotes.count ? "" : quotes[Int(index) - 1]
  }
}
`,
  },
  {
    id: 'jsontools',
    name: 'JsonTools',
    pkg: 'com.capforge.jsontools',
    icon: 'data_object',
    title: { pt: 'JSON com Gson (Maven)', en: 'JSON with Gson (Maven)' },
    about: {
      pt: 'Formata, compacta e lê JSON usando a biblioteca Gson, baixada do Maven pelo capforge.yml.',
      en: 'Formats, minifies and reads JSON with the Gson library, fetched from Maven through capforge.yml.',
    },
    deps: ['com.google.code.gson:gson:2.13.1'],
    java: `package com.capforge.jsontools;

${imports(['com.google.gson.Gson', 'com.google.gson.GsonBuilder', 'com.google.gson.JsonElement', 'com.google.gson.JsonParser', 'com.google.gson.JsonSyntaxException',
  A + 'Extension', A + 'SimpleFunction', R + 'AndroidNonvisibleComponent', R + 'ComponentContainer'])}

@Extension(
        description = "Formats, minifies and reads JSON, on Android and iOS.",
        icon = "icon.png"
)
public class JsonTools extends AndroidNonvisibleComponent {

    public JsonTools(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleFunction(description = "True if the text is valid JSON.")
    public boolean IsValid(String json) {
        try {
            JsonParser.parseString(json);
            return true;
        } catch (JsonSyntaxException e) {
            return false;
        }
    }

    @SimpleFunction(description = "The JSON indented, one value per line. Empty text if it isn't valid.")
    public String PrettyPrint(String json) {
        try {
            return new GsonBuilder().setPrettyPrinting().create().toJson(JsonParser.parseString(json));
        } catch (JsonSyntaxException e) {
            return "";
        }
    }

    @SimpleFunction(description = "The JSON without spaces. Empty text if it isn't valid.")
    public String Minify(String json) {
        try {
            return new Gson().toJson(JsonParser.parseString(json));
        } catch (JsonSyntaxException e) {
            return "";
        }
    }

    @SimpleFunction(description = "The value of a key of a JSON object, as text. Empty text if there is none.")
    public String GetValue(String json, String key) {
        try {
            JsonElement root = JsonParser.parseString(json);
            if (!root.isJsonObject()) {
                return "";
            }
            JsonElement value = root.getAsJsonObject().get(key);
            if (value == null || value.isJsonNull()) {
                return "";
            }
            return value.isJsonPrimitive() ? value.getAsString() : value.toString();
        } catch (JsonSyntaxException e) {
            return "";
        }
    }
}
`,
    swift: `import Foundation

/// iOS side of JsonTools, with Foundation's JSONSerialization in place of Gson.
@objc public class JsonTools: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  private func parse(_ json: String) -> Any? {
    return try? JSONSerialization.jsonObject(with: Data(json.utf8), options: [.fragmentsAllowed])
  }

  private func write(_ value: Any, _ options: JSONSerialization.WritingOptions) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: value, options: options.union(.fragmentsAllowed)) else { return "" }
    return String(decoding: data, as: UTF8.self)
  }

  @objc public func IsValid(_ json: String) -> Bool {
    return parse(json) != nil
  }

  @objc public func PrettyPrint(_ json: String) -> String {
    guard let value = parse(json) else { return "" }
    return write(value, [.prettyPrinted])
  }

  @objc public func Minify(_ json: String) -> String {
    guard let value = parse(json) else { return "" }
    return write(value, [])
  }

  @objc public func GetValue(_ json: String, _ key: String) -> String {
    guard let object = parse(json) as? [String: Any], let value = object[key], !(value is NSNull) else { return "" }
    if let text = value as? String { return text }
    if let number = value as? NSNumber { return number.stringValue }
    return write(value, [])
  }
}
`,
  },
  {
    id: 'greeter',
    name: 'Greeter',
    pkg: 'com.capforge.greeter',
    icon: 'waving_hand',
    language: 'kotlin',
    title: { pt: 'Saudação em Kotlin', en: 'Greeter in Kotlin' },
    about: {
      pt: 'A mesma ideia em Kotlin: propriedade do designer e funções, com o kotlin configurado no capforge.yml.',
      en: 'The same idea in Kotlin: a designer property and functions, with Kotlin set up in capforge.yml.',
    },
    kotlin: `package com.capforge.greeter

import com.google.appinventor.components.annotations.DesignerProperty
import com.google.appinventor.components.annotations.Extension
import com.google.appinventor.components.annotations.SimpleFunction
import com.google.appinventor.components.annotations.SimpleProperty
import com.google.appinventor.components.common.PropertyTypeConstants
import com.google.appinventor.components.runtime.AndroidNonvisibleComponent
import com.google.appinventor.components.runtime.ComponentContainer
import java.util.Calendar

@Extension(
        description = "Greets people by the time of day, on Android and iOS. Written in Kotlin.",
        icon = "icon.png"
)
class Greeter(
    private val container: ComponentContainer
) : AndroidNonvisibleComponent(container.\`$form\`()) {

    private var person = "World"

    @SimpleProperty(description = "The name used by Greet.")
    fun Name(): String = person

    @DesignerProperty(editorType = PropertyTypeConstants.PROPERTY_TYPE_STRING, defaultValue = "World")
    @SimpleProperty
    fun Name(value: String) {
        person = value
    }

    @SimpleFunction(description = "Good morning, good afternoon or good evening, with the Name.")
    fun Greet(): String {
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        val part = when {
            hour < 12 -> "Good morning"
            hour < 18 -> "Good afternoon"
            else -> "Good evening"
        }
        return "$part, $person!"
    }

    @SimpleFunction(description = "The text in capital letters, with an exclamation mark.")
    fun Shout(text: String): String = text.uppercase() + "!"
}
`,
    swift: `import Foundation

/// iOS side of Greeter: same class name and same block names as the Kotlin class.
@objc public class Greeter: NonvisibleComponent {
  private var person = "World"

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public var Name: String {
    get { return person }
    set { person = newValue }
  }

  @objc public func Greet() -> String {
    let hour = Calendar.current.component(.hour, from: Date())
    let part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
    return "\\(part), \\(person)!"
  }

  @objc public func Shout(_ text: String) -> String {
    return text.uppercased() + "!"
  }
}
`,
  },
];

export function exampleList() {
  return EXAMPLES.map(({ id, name, icon, title, about, language, deps, permissions, assets }) => ({
    id, name, icon, title, about, language: language || 'java',
    tags: [language === 'kotlin' ? 'Kotlin' : 'Java', 'iOS',
      ...(deps ? ['Maven'] : []), ...(permissions ? ['Manifest'] : []), ...(assets ? ['Assets'] : [])],
  }));
}

/** The files of an example project, as { path: string | Uint8Array }. */
export function exampleFiles(id) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) throw new Error('Unknown example ' + id);
  const kotlin = ex.language === 'kotlin';
  const { files } = newProjectFiles({ name: ex.name, org: ex.pkg, language: kotlin ? 'kotlin' : 'java' });
  const dir = 'src/' + ex.pkg.split('.').join('/');
  // Replace the starter class with the example's.
  for (const p of Object.keys(files)) {
    if (p.startsWith(dir + '/') || p.startsWith('ios/')) delete files[p];
  }
  files[`${dir}/${ex.name}.${kotlin ? 'kt' : 'java'}`] = kotlin ? ex.kotlin : ex.java;
  for (const [rel, text] of Object.entries(ex.extraJava || {})) files[`${dir}/${rel}`] = text;
  files[`ios/${ex.name}.swift`] = ex.swift;
  files['src/AndroidManifest.xml'] = manifestWith(ex.pkg, ex.permissions || []);
  files['capforge.yml'] = configWith({ kotlin, deps: ex.deps || [], assets: Object.keys(ex.assets || {}) });
  for (const [name, text] of Object.entries(ex.assets || {})) files['assets/' + name] = text;
  files['README.md'] = readme(ex.name) + `\n## About this example\n\n${ex.about.en}\n`;
  return { files, name: ex.name, pkg: ex.pkg };
}

export const EXAMPLE_IDS = EXAMPLES.map((e) => e.id);
