// What the editor's code completion knows about App Inventor, Android and Java.
//
// Members are written as  [static ][field ]name[(Type param, ...)]:ReturnType
// A member without parentheses is a field. The return type lets completion follow
// chains such as form.$context().getPackageName().

const AI = 'com.google.appinventor.components';

/** Simple name -> { fqn, kind, members, ctor, ktMembers } */
export const CLASSES = {
  // ---------------------------------------------------------------- App Inventor annotations
  Extension: { fqn: `${AI}.annotations.Extension`, kind: 'annotation', attrs: ['description', 'icon'] },
  SimpleFunction: { fqn: `${AI}.annotations.SimpleFunction`, kind: 'annotation', attrs: ['description'] },
  SimpleProperty: { fqn: `${AI}.annotations.SimpleProperty`, kind: 'annotation', attrs: ['description', 'category', 'userVisible'] },
  SimpleEvent: { fqn: `${AI}.annotations.SimpleEvent`, kind: 'annotation', attrs: ['description'] },
  DesignerProperty: { fqn: `${AI}.annotations.DesignerProperty`, kind: 'annotation', attrs: ['editorType', 'defaultValue', 'editorArgs', 'alwaysSend'] },
  Asset: { fqn: `${AI}.annotations.Asset`, kind: 'annotation', attrs: [] },
  Options: { fqn: `${AI}.annotations.Options`, kind: 'annotation', attrs: [] },
  Default: { fqn: `${AI}.common.Default`, kind: 'annotation', attrs: [] },
  PropertyCategory: {
    fqn: `${AI}.annotations.PropertyCategory`, kind: 'enum',
    members: ['BEHAVIOR', 'APPEARANCE', 'ADVANCED', 'GENERAL', 'THEMING', 'DEPRECATED', 'UNSET'].map((c) => `static field ${c}:PropertyCategory`),
  },

  // ---------------------------------------------------------------- App Inventor runtime
  PropertyTypeConstants: {
    fqn: `${AI}.common.PropertyTypeConstants`, kind: 'class',
    members: ['ASSET', 'BOOLEAN', 'CHOICES', 'COLOR', 'FLOAT', 'INTEGER', 'NON_NEGATIVE_FLOAT', 'NON_NEGATIVE_INTEGER', 'STRING', 'TEXTAREA']
      .map((c) => `static field PROPERTY_TYPE_${c}:String`),
  },
  OptionList: { fqn: `${AI}.common.OptionList`, kind: 'interface', members: ['toUnderlyingValue():Object'] },
  AndroidNonvisibleComponent: {
    fqn: `${AI}.runtime.AndroidNonvisibleComponent`, kind: 'class',
    members: ['field form:Form', 'getDispatchDelegate():Component'],
  },
  ComponentContainer: {
    fqn: `${AI}.runtime.ComponentContainer`, kind: 'interface',
    members: ['$form():Form', '$context():Activity', 'Width():int', 'Height():int'],
  },
  Component: { fqn: `${AI}.runtime.Component`, kind: 'interface', members: ['getDispatchDelegate():Component'] },
  Form: {
    fqn: `${AI}.runtime.Form`, kind: 'class',
    members: [
      '$context():Activity', 'registerForOnInitialize(OnInitializeListener listener):void',
      'registerForOnPause(OnPauseListener listener):void', 'registerForOnResume(OnResumeListener listener):void',
      'registerForOnStop(OnStopListener listener):void', 'registerForOnDestroy(OnDestroyListener listener):void',
      'registerForActivityResult(ActivityResultListener listener):int', 'runOnUiThread(Runnable action):void',
      'dispatchErrorOccurredEvent(Component component, String functionName, int errorNumber, Object... args):void',
      'openAsset(String name):InputStream', 'openAssetForExtension(Component component, String name):InputStream',
      'getPackageName():String', 'getApplicationContext():Context', 'getSystemService(String name):Object',
      'getSharedPreferences(String name, int mode):SharedPreferences', 'startActivity(Intent intent):void',
      'startActivityForResult(Intent intent, int requestCode):void', 'getFilesDir():File', 'getCacheDir():File',
      'getExternalFilesDir(String type):File', 'getContentResolver():ContentResolver', 'getResources():Resources',
      'getWindow():Window', 'isRepl():boolean', 'getAssets():AssetManager', 'checkSelfPermission(String permission):int',
    ],
  },
  EventDispatcher: {
    fqn: `${AI}.runtime.EventDispatcher`, kind: 'class',
    members: ['static dispatchEvent(Component component, String eventName, Object... args):boolean'],
  },
  OnInitializeListener: { fqn: `${AI}.runtime.util.OnInitializeListener`, kind: 'interface', overrides: ['onInitialize()'] },
  OnPauseListener: { fqn: `${AI}.runtime.OnPauseListener`, kind: 'interface', overrides: ['onPause()'] },
  OnResumeListener: { fqn: `${AI}.runtime.OnResumeListener`, kind: 'interface', overrides: ['onResume()'] },
  OnStopListener: { fqn: `${AI}.runtime.OnStopListener`, kind: 'interface', overrides: ['onStop()'] },
  OnDestroyListener: { fqn: `${AI}.runtime.OnDestroyListener`, kind: 'interface', overrides: ['onDestroy()'] },
  Deleteable: { fqn: `${AI}.runtime.Deleteable`, kind: 'interface', overrides: ['onDelete()'] },
  ActivityResultListener: {
    fqn: `${AI}.runtime.ActivityResultListener`, kind: 'interface',
    overrides: ['resultReturned(int requestCode, int resultCode, Intent data)'],
  },
  YailList: {
    fqn: `${AI}.runtime.util.YailList`, kind: 'class',
    members: [
      'static makeList(List items):YailList', 'static makeList(Object[] items):YailList', 'static makeEmptyList():YailList',
      'size():int', 'isEmpty():boolean', 'toArray():Object[]', 'toStringArray():String[]', 'getObject(int index):Object',
      'getString(int index):String', 'toJSONString():String', 'iterator():Iterator', 'contains(Object item):boolean',
      'indexOf(Object item):int', 'toString():String',
    ],
  },
  YailDictionary: {
    fqn: `${AI}.runtime.util.YailDictionary`, kind: 'class',
    members: [
      'static makeDictionary():YailDictionary', 'put(Object key, Object value):Object', 'get(Object key):Object',
      'containsKey(Object key):boolean', 'remove(Object key):Object', 'size():int', 'isEmpty():boolean', 'keySet():Set',
      'values():Collection', 'getObjectAtKeyPath(List keys):Object', 'toString():String',
    ],
  },
  ErrorMessages: {
    fqn: `${AI}.runtime.util.ErrorMessages`, kind: 'class',
    members: ['static field ERROR_EXTENSION_ERROR:int', 'static formatMessage(int errorNumber, Object[] args):String'],
  },
  AsynchUtil: { fqn: `${AI}.runtime.util.AsynchUtil`, kind: 'class', members: ['static runAsynchronously(Runnable call):void'] },
  JsonUtil: {
    fqn: `${AI}.runtime.util.JsonUtil`, kind: 'class',
    members: ['static getObjectFromJson(String json, boolean useDicts):Object', 'static getJsonRepresentation(Object value):String'],
  },
  YailRuntimeError: { fqn: `${AI}.runtime.errors.YailRuntimeError`, kind: 'class', ctor: 'String message, String errorType', exception: true },

  // ---------------------------------------------------------------- Android
  Context: {
    fqn: 'android.content.Context', kind: 'class',
    members: ['getPackageName():String', 'getApplicationContext():Context', 'getSystemService(String name):Object',
      'getSharedPreferences(String name, int mode):SharedPreferences', 'startActivity(Intent intent):void', 'getFilesDir():File',
      'getCacheDir():File', 'getContentResolver():ContentResolver', 'getResources():Resources', 'getString(int resId):String',
      'checkSelfPermission(String permission):int', 'static field MODE_PRIVATE:int', 'getAssets():AssetManager'],
  },
  Activity: {
    fqn: 'android.app.Activity', kind: 'class',
    members: ['getPackageName():String', 'getApplicationContext():Context', 'getSystemService(String name):Object',
      'runOnUiThread(Runnable action):void', 'startActivity(Intent intent):void', 'startActivityForResult(Intent intent, int requestCode):void',
      'getWindow():Window', 'getSharedPreferences(String name, int mode):SharedPreferences', 'getContentResolver():ContentResolver',
      'getResources():Resources', 'finish():void', 'getAssets():AssetManager'],
  },
  Intent: {
    fqn: 'android.content.Intent', kind: 'class', ctor: 'String action',
    members: ['putExtra(String name, String value):Intent', 'getStringExtra(String name):String', 'setAction(String action):Intent',
      'setData(Uri data):Intent', 'getData():Uri', 'addFlags(int flags):Intent', 'setPackage(String packageName):Intent',
      'setType(String type):Intent', 'static field ACTION_VIEW:String', 'static field ACTION_SEND:String',
      'static field EXTRA_TEXT:String', 'static field FLAG_ACTIVITY_NEW_TASK:int', 'static createChooser(Intent target, CharSequence title):Intent'],
  },
  Uri: { fqn: 'android.net.Uri', kind: 'class', members: ['static parse(String uri):Uri', 'static fromFile(File file):Uri', 'getPath():String', 'getScheme():String', 'getHost():String', 'getQueryParameter(String key):String', 'toString():String'] },
  Bundle: { fqn: 'android.os.Bundle', kind: 'class', ctor: '', members: ['putString(String key, String value):void', 'getString(String key):String', 'putInt(String key, int value):void', 'getInt(String key):int', 'containsKey(String key):boolean'] },
  Handler: { fqn: 'android.os.Handler', kind: 'class', ctor: 'Looper looper', members: ['post(Runnable r):boolean', 'postDelayed(Runnable r, long delayMillis):boolean', 'removeCallbacks(Runnable r):void', 'removeCallbacksAndMessages(Object token):void'] },
  Looper: { fqn: 'android.os.Looper', kind: 'class', members: ['static getMainLooper():Looper', 'static myLooper():Looper'] },
  Build: { fqn: 'android.os.Build', kind: 'class', members: ['static field MODEL:String', 'static field MANUFACTURER:String', 'static field BRAND:String', 'static field DEVICE:String'] },
  VERSION: { fqn: 'android.os.Build.VERSION', kind: 'class', members: ['static field SDK_INT:int', 'static field RELEASE:String'], hidden: true },
  Log: { fqn: 'android.util.Log', kind: 'class', members: ['static d(String tag, String msg):int', 'static i(String tag, String msg):int', 'static w(String tag, String msg):int', 'static e(String tag, String msg):int', 'static e(String tag, String msg, Throwable tr):int'] },
  Base64: { fqn: 'android.util.Base64', kind: 'class', members: ['static encodeToString(byte[] input, int flags):String', 'static decode(String str, int flags):byte[]', 'static field DEFAULT:int', 'static field NO_WRAP:int', 'static field URL_SAFE:int'] },
  Toast: { fqn: 'android.widget.Toast', kind: 'class', members: ['static makeText(Context context, CharSequence text, int duration):Toast', 'show():void', 'static field LENGTH_SHORT:int', 'static field LENGTH_LONG:int'] },
  SharedPreferences: { fqn: 'android.content.SharedPreferences', kind: 'interface', members: ['getString(String key, String defValue):String', 'getInt(String key, int defValue):int', 'getBoolean(String key, boolean defValue):boolean', 'contains(String key):boolean', 'edit():Editor', 'getAll():Map'] },
  Editor: { fqn: 'android.content.SharedPreferences.Editor', kind: 'interface', hidden: true, members: ['putString(String key, String value):Editor', 'putInt(String key, int value):Editor', 'putBoolean(String key, boolean value):Editor', 'remove(String key):Editor', 'clear():Editor', 'apply():void', 'commit():boolean'] },
  PackageManager: { fqn: 'android.content.pm.PackageManager', kind: 'class', members: ['static field PERMISSION_GRANTED:int', 'static field PERMISSION_DENIED:int'] },
  Manifest: { fqn: 'android.Manifest', kind: 'class', hidden: true },
  Bitmap: { fqn: 'android.graphics.Bitmap', kind: 'class', members: ['getWidth():int', 'getHeight():int', 'recycle():void', 'compress(CompressFormat format, int quality, OutputStream stream):boolean'] },
  BitmapFactory: { fqn: 'android.graphics.BitmapFactory', kind: 'class', members: ['static decodeFile(String pathName):Bitmap', 'static decodeStream(InputStream is):Bitmap', 'static decodeByteArray(byte[] data, int offset, int length):Bitmap'] },
  Color: { fqn: 'android.graphics.Color', kind: 'class', members: ['static rgb(int red, int green, int blue):int', 'static argb(int alpha, int red, int green, int blue):int', 'static parseColor(String colorString):int', 'static field BLACK:int', 'static field WHITE:int', 'static field TRANSPARENT:int'] },
  View: { fqn: 'android.view.View', kind: 'class', members: ['setVisibility(int visibility):void', 'getVisibility():int', 'setOnClickListener(OnClickListener l):void', 'setBackgroundColor(int color):void', 'getContext():Context', 'invalidate():void', 'static field VISIBLE:int', 'static field GONE:int', 'static field INVISIBLE:int'] },
  ViewGroup: { fqn: 'android.view.ViewGroup', kind: 'class', members: ['addView(View child):void', 'removeView(View view):void', 'removeAllViews():void', 'getChildCount():int', 'getChildAt(int index):View'] },
  TextView: { fqn: 'android.widget.TextView', kind: 'class', ctor: 'Context context', members: ['setText(CharSequence text):void', 'getText():CharSequence', 'setTextColor(int color):void', 'setTextSize(float size):void'] },
  ConnectivityManager: { fqn: 'android.net.ConnectivityManager', kind: 'class', members: ['getActiveNetworkInfo():NetworkInfo', 'getActiveNetwork():Network'] },
  Environment: { fqn: 'android.os.Environment', kind: 'class', members: ['static getExternalStorageDirectory():File', 'static field DIRECTORY_DOWNLOADS:String', 'static field DIRECTORY_PICTURES:String'] },
  ClipboardManager: { fqn: 'android.content.ClipboardManager', kind: 'class', members: ['setPrimaryClip(ClipData clip):void', 'getPrimaryClip():ClipData', 'hasPrimaryClip():boolean'] },
  ClipData: { fqn: 'android.content.ClipData', kind: 'class', members: ['static newPlainText(CharSequence label, CharSequence text):ClipData', 'getItemCount():int'] },
  Vibrator: { fqn: 'android.os.Vibrator', kind: 'class', members: ['vibrate(long milliseconds):void', 'cancel():void', 'hasVibrator():boolean'] },

  // ---------------------------------------------------------------- Java
  String: {
    fqn: 'java.lang.String', kind: 'class', lang: true, ctor: 'byte[] bytes, Charset charset',
    members: ['length():int', 'isEmpty():boolean', 'charAt(int index):char', 'substring(int beginIndex):String',
      'substring(int beginIndex, int endIndex):String', 'indexOf(String str):int', 'lastIndexOf(String str):int',
      'contains(CharSequence s):boolean', 'startsWith(String prefix):boolean', 'endsWith(String suffix):boolean',
      'equals(Object other):boolean', 'equalsIgnoreCase(String other):boolean', 'compareTo(String other):int',
      'toUpperCase():String', 'toLowerCase():String', 'trim():String', 'replace(CharSequence target, CharSequence replacement):String',
      'replaceAll(String regex, String replacement):String', 'split(String regex):String[]', 'matches(String regex):boolean',
      'getBytes(Charset charset):byte[]', 'toCharArray():char[]', 'hashCode():int', 'repeat(int count):String',
      'static valueOf(Object value):String', 'static format(String format, Object... args):String',
      'static join(CharSequence delimiter, Iterable elements):String'],
  },
  StringBuilder: { fqn: 'java.lang.StringBuilder', kind: 'class', lang: true, ctor: '', members: ['append(Object value):StringBuilder', 'insert(int offset, String str):StringBuilder', 'reverse():StringBuilder', 'length():int', 'setLength(int newLength):void', 'deleteCharAt(int index):StringBuilder', 'toString():String'] },
  Math: { fqn: 'java.lang.Math', kind: 'class', lang: true, members: ['static abs(double a):double', 'static max(double a, double b):double', 'static min(double a, double b):double', 'static pow(double a, double b):double', 'static sqrt(double a):double', 'static round(double a):long', 'static floor(double a):double', 'static ceil(double a):double', 'static random():double', 'static sin(double a):double', 'static cos(double a):double', 'static tan(double a):double', 'static atan2(double y, double x):double', 'static log(double a):double', 'static log10(double a):double', 'static toRadians(double angdeg):double', 'static toDegrees(double angrad):double', 'static field PI:double', 'static field E:double'] },
  Integer: { fqn: 'java.lang.Integer', kind: 'class', lang: true, members: ['static parseInt(String s):int', 'static valueOf(int i):Integer', 'static toString(int i):String', 'static toHexString(int i):String', 'static toBinaryString(int i):String', 'intValue():int', 'static field MAX_VALUE:int', 'static field MIN_VALUE:int'] },
  Long: { fqn: 'java.lang.Long', kind: 'class', lang: true, members: ['static parseLong(String s):long', 'static valueOf(long l):Long', 'static toString(long l):String', 'longValue():long', 'static field MAX_VALUE:long'] },
  Double: { fqn: 'java.lang.Double', kind: 'class', lang: true, members: ['static parseDouble(String s):double', 'static valueOf(double d):Double', 'static toString(double d):String', 'static isNaN(double v):boolean', 'doubleValue():double', 'static field MAX_VALUE:double'] },
  Float: { fqn: 'java.lang.Float', kind: 'class', lang: true, members: ['static parseFloat(String s):float', 'static valueOf(float f):Float', 'floatValue():float'] },
  Boolean: { fqn: 'java.lang.Boolean', kind: 'class', lang: true, members: ['static parseBoolean(String s):boolean', 'static valueOf(boolean b):Boolean', 'booleanValue():boolean', 'static field TRUE:Boolean', 'static field FALSE:Boolean'] },
  Character: { fqn: 'java.lang.Character', kind: 'class', lang: true, members: ['static isDigit(char ch):boolean', 'static isLetter(char ch):boolean', 'static isLetterOrDigit(char ch):boolean', 'static isWhitespace(char ch):boolean', 'static isUpperCase(char ch):boolean', 'static toUpperCase(char ch):char', 'static toLowerCase(char ch):char'] },
  Object: { fqn: 'java.lang.Object', kind: 'class', lang: true, members: ['toString():String', 'equals(Object other):boolean', 'hashCode():int', 'getClass():Class'] },
  System: { fqn: 'java.lang.System', kind: 'class', lang: true, members: ['static currentTimeMillis():long', 'static nanoTime():long', 'static arraycopy(Object src, int srcPos, Object dest, int destPos, int length):void', 'static getProperty(String key):String', 'static lineSeparator():String'] },
  Thread: { fqn: 'java.lang.Thread', kind: 'class', lang: true, ctor: 'Runnable task', members: ['start():void', 'interrupt():void', 'isAlive():boolean', 'join():void', 'static sleep(long millis):void', 'static currentThread():Thread'] },
  Runnable: { fqn: 'java.lang.Runnable', kind: 'interface', lang: true, overrides: ['run()'] },
  Exception: { fqn: 'java.lang.Exception', kind: 'class', lang: true, ctor: 'String message', exception: true, members: ['getMessage():String', 'printStackTrace():void', 'getCause():Throwable'] },
  RuntimeException: { fqn: 'java.lang.RuntimeException', kind: 'class', lang: true, ctor: 'String message', exception: true, members: ['getMessage():String'] },
  IllegalArgumentException: { fqn: 'java.lang.IllegalArgumentException', kind: 'class', lang: true, ctor: 'String message', exception: true, members: ['getMessage():String'] },
  IllegalStateException: { fqn: 'java.lang.IllegalStateException', kind: 'class', lang: true, ctor: 'String message', exception: true, members: ['getMessage():String'] },
  NumberFormatException: { fqn: 'java.lang.NumberFormatException', kind: 'class', lang: true, ctor: 'String message', exception: true, members: ['getMessage():String'] },
  Throwable: { fqn: 'java.lang.Throwable', kind: 'class', lang: true, members: ['getMessage():String', 'printStackTrace():void'] },
  Iterable: { fqn: 'java.lang.Iterable', kind: 'interface', lang: true, members: ['iterator():Iterator'] },
  CharSequence: { fqn: 'java.lang.CharSequence', kind: 'interface', lang: true, members: ['length():int', 'charAt(int index):char', 'toString():String'] },
  List: { fqn: 'java.util.List', kind: 'interface', members: ['add(Object item):boolean', 'get(int index):Object', 'set(int index, Object item):Object', 'remove(int index):Object', 'size():int', 'isEmpty():boolean', 'contains(Object item):boolean', 'indexOf(Object item):int', 'clear():void', 'addAll(Collection items):boolean', 'toArray():Object[]', 'subList(int fromIndex, int toIndex):List', 'iterator():Iterator', 'sort(Comparator comparator):void'] },
  ArrayList: { fqn: 'java.util.ArrayList', kind: 'class', ctor: '', like: 'List' },
  LinkedList: { fqn: 'java.util.LinkedList', kind: 'class', ctor: '', like: 'List' },
  Map: { fqn: 'java.util.Map', kind: 'interface', members: ['put(Object key, Object value):Object', 'get(Object key):Object', 'getOrDefault(Object key, Object defaultValue):Object', 'containsKey(Object key):boolean', 'containsValue(Object value):boolean', 'remove(Object key):Object', 'size():int', 'isEmpty():boolean', 'keySet():Set', 'values():Collection', 'entrySet():Set', 'clear():void'] },
  HashMap: { fqn: 'java.util.HashMap', kind: 'class', ctor: '', like: 'Map' },
  LinkedHashMap: { fqn: 'java.util.LinkedHashMap', kind: 'class', ctor: '', like: 'Map' },
  Set: { fqn: 'java.util.Set', kind: 'interface', members: ['add(Object item):boolean', 'remove(Object item):boolean', 'contains(Object item):boolean', 'size():int', 'isEmpty():boolean', 'clear():void', 'iterator():Iterator'] },
  HashSet: { fqn: 'java.util.HashSet', kind: 'class', ctor: '', like: 'Set' },
  Collection: { fqn: 'java.util.Collection', kind: 'interface', members: ['size():int', 'isEmpty():boolean', 'contains(Object item):boolean', 'iterator():Iterator', 'toArray():Object[]'] },
  Iterator: { fqn: 'java.util.Iterator', kind: 'interface', members: ['hasNext():boolean', 'next():Object', 'remove():void'] },
  Arrays: { fqn: 'java.util.Arrays', kind: 'class', members: ['static asList(Object... items):List', 'static sort(Object[] items):void', 'static toString(Object[] items):String', 'static fill(Object[] items, Object value):void', 'static copyOf(Object[] items, int newLength):Object[]'] },
  Collections: { fqn: 'java.util.Collections', kind: 'class', members: ['static sort(List list):void', 'static reverse(List list):void', 'static shuffle(List list):void', 'static emptyList():List', 'static unmodifiableList(List list):List', 'static max(Collection items):Object', 'static min(Collection items):Object'] },
  Random: { fqn: 'java.util.Random', kind: 'class', ctor: '', members: ['nextInt(int bound):int', 'nextDouble():double', 'nextBoolean():boolean', 'nextLong():long'] },
  Date: { fqn: 'java.util.Date', kind: 'class', ctor: '', members: ['getTime():long', 'toString():String'] },
  Calendar: { fqn: 'java.util.Calendar', kind: 'class', members: ['static getInstance():Calendar', 'get(int field):int', 'set(int field, int value):void', 'getTimeInMillis():long', 'getTime():Date', 'static field YEAR:int', 'static field MONTH:int', 'static field DAY_OF_MONTH:int', 'static field HOUR_OF_DAY:int', 'static field MINUTE:int'] },
  Locale: { fqn: 'java.util.Locale', kind: 'class', members: ['static getDefault():Locale', 'getLanguage():String', 'getCountry():String', 'static field US:Locale', 'static field ROOT:Locale'] },
  UUID: { fqn: 'java.util.UUID', kind: 'class', members: ['static randomUUID():UUID', 'static fromString(String name):UUID', 'toString():String'] },
  Timer: { fqn: 'java.util.Timer', kind: 'class', ctor: '', members: ['schedule(TimerTask task, long delay):void', 'cancel():void'] },
  Objects: { fqn: 'java.util.Objects', kind: 'class', members: ['static equals(Object a, Object b):boolean', 'static requireNonNull(Object obj):Object', 'static hash(Object... values):int', 'static isNull(Object obj):boolean'] },
  Pattern: { fqn: 'java.util.regex.Pattern', kind: 'class', members: ['static compile(String regex):Pattern', 'matcher(CharSequence input):Matcher', 'static matches(String regex, CharSequence input):boolean', 'static quote(String s):String'] },
  Matcher: { fqn: 'java.util.regex.Matcher', kind: 'class', members: ['find():boolean', 'matches():boolean', 'group():String', 'group(int group):String', 'start():int', 'end():int', 'replaceAll(String replacement):String'] },
  Executors: { fqn: 'java.util.concurrent.Executors', kind: 'class', members: ['static newSingleThreadExecutor():ExecutorService', 'static newFixedThreadPool(int threads):ExecutorService', 'static newCachedThreadPool():ExecutorService'] },
  ExecutorService: { fqn: 'java.util.concurrent.ExecutorService', kind: 'interface', members: ['execute(Runnable command):void', 'submit(Runnable task):Future', 'shutdown():void', 'shutdownNow():List', 'isShutdown():boolean'] },
  TimeUnit: { fqn: 'java.util.concurrent.TimeUnit', kind: 'enum', members: ['static field MILLISECONDS:TimeUnit', 'static field SECONDS:TimeUnit', 'static field MINUTES:TimeUnit'] },
  AtomicBoolean: { fqn: 'java.util.concurrent.atomic.AtomicBoolean', kind: 'class', ctor: 'boolean initialValue', members: ['get():boolean', 'set(boolean newValue):void', 'getAndSet(boolean newValue):boolean'] },
  SimpleDateFormat: { fqn: 'java.text.SimpleDateFormat', kind: 'class', ctor: 'String pattern, Locale locale', members: ['format(Date date):String', 'parse(String source):Date'] },
  File: { fqn: 'java.io.File', kind: 'class', ctor: 'String pathname', members: ['exists():boolean', 'isDirectory():boolean', 'isFile():boolean', 'getName():String', 'getPath():String', 'getAbsolutePath():String', 'getParentFile():File', 'length():long', 'delete():boolean', 'mkdirs():boolean', 'listFiles():File[]', 'lastModified():long', 'createNewFile():boolean'] },
  InputStream: { fqn: 'java.io.InputStream', kind: 'class', members: ['read():int', 'read(byte[] buffer):int', 'available():int', 'close():void'] },
  OutputStream: { fqn: 'java.io.OutputStream', kind: 'class', members: ['write(byte[] buffer):void', 'write(int b):void', 'flush():void', 'close():void'] },
  FileInputStream: { fqn: 'java.io.FileInputStream', kind: 'class', ctor: 'File file', like: 'InputStream' },
  FileOutputStream: { fqn: 'java.io.FileOutputStream', kind: 'class', ctor: 'File file', like: 'OutputStream' },
  ByteArrayOutputStream: { fqn: 'java.io.ByteArrayOutputStream', kind: 'class', ctor: '', members: ['write(byte[] buffer, int offset, int length):void', 'toByteArray():byte[]', 'toString(String charsetName):String', 'size():int', 'close():void'] },
  BufferedReader: { fqn: 'java.io.BufferedReader', kind: 'class', ctor: 'Reader in', members: ['readLine():String', 'read():int', 'close():void', 'ready():boolean'] },
  InputStreamReader: { fqn: 'java.io.InputStreamReader', kind: 'class', ctor: 'InputStream in, Charset charset', members: ['read():int', 'close():void'] },
  Reader: { fqn: 'java.io.Reader', kind: 'class', members: ['read():int', 'close():void'] },
  IOException: { fqn: 'java.io.IOException', kind: 'class', ctor: 'String message', exception: true, members: ['getMessage():String'] },
  StandardCharsets: { fqn: 'java.nio.charset.StandardCharsets', kind: 'class', members: ['static field UTF_8:Charset', 'static field US_ASCII:Charset', 'static field ISO_8859_1:Charset'] },
  Charset: { fqn: 'java.nio.charset.Charset', kind: 'class', members: ['static forName(String charsetName):Charset', 'name():String'] },
  URL: { fqn: 'java.net.URL', kind: 'class', ctor: 'String spec', members: ['openConnection():URLConnection', 'openStream():InputStream', 'getHost():String', 'getPath():String', 'getProtocol():String'] },
  URLConnection: { fqn: 'java.net.URLConnection', kind: 'class', hidden: true, members: ['getInputStream():InputStream', 'setConnectTimeout(int timeout):void', 'setReadTimeout(int timeout):void', 'setRequestProperty(String key, String value):void'] },
  HttpURLConnection: { fqn: 'java.net.HttpURLConnection', kind: 'class', members: ['setRequestMethod(String method):void', 'setRequestProperty(String key, String value):void', 'setDoOutput(boolean doOutput):void', 'setConnectTimeout(int timeout):void', 'setReadTimeout(int timeout):void', 'getResponseCode():int', 'getInputStream():InputStream', 'getErrorStream():InputStream', 'getOutputStream():OutputStream', 'disconnect():void', 'static field HTTP_OK:int'] },
  URLEncoder: { fqn: 'java.net.URLEncoder', kind: 'class', members: ['static encode(String s, String enc):String'] },
  MessageDigest: { fqn: 'java.security.MessageDigest', kind: 'class', members: ['static getInstance(String algorithm):MessageDigest', 'digest(byte[] input):byte[]', 'update(byte[] input):void'] },
  JSONObject: { fqn: 'org.json.JSONObject', kind: 'class', ctor: 'String json', members: ['getString(String name):String', 'optString(String name):String', 'getInt(String name):int', 'optInt(String name):int', 'getDouble(String name):double', 'getBoolean(String name):boolean', 'optBoolean(String name):boolean', 'getJSONObject(String name):JSONObject', 'optJSONObject(String name):JSONObject', 'getJSONArray(String name):JSONArray', 'optJSONArray(String name):JSONArray', 'put(String name, Object value):JSONObject', 'has(String name):boolean', 'remove(String name):Object', 'keys():Iterator', 'length():int', 'toString():String', 'toString(int indentSpaces):String'] },
  JSONArray: { fqn: 'org.json.JSONArray', kind: 'class', ctor: 'String json', members: ['length():int', 'get(int index):Object', 'getString(int index):String', 'getInt(int index):int', 'getJSONObject(int index):JSONObject', 'optJSONObject(int index):JSONObject', 'put(Object value):JSONArray', 'toString():String'] },
  JSONException: { fqn: 'org.json.JSONException', kind: 'class', ctor: 'String message', exception: true, members: ['getMessage():String'] },
};

/** Kotlin-flavoured members added to these types in .kt files. */
export const KOTLIN_MEMBERS = {
  String: ['field length:Int', 'isBlank():Boolean', 'isNotEmpty():Boolean', 'isNotBlank():Boolean', 'uppercase():String', 'lowercase():String',
    'trim():String', 'split(String delimiter):List', 'replace(String oldValue, String newValue):String', 'contains(String other):Boolean',
    'toInt():Int', 'toIntOrNull():Int', 'toDouble():Double', 'toDoubleOrNull():Double', 'reversed():String', 'lines():List',
    'take(Int n):String', 'drop(Int n):String', 'padStart(Int length):String', 'format(Any... args):String'],
  YailList: ['map(transform):List', 'filter(predicate):List', 'forEach(action):void', 'sumOf(selector):Int', 'joinToString(String separator):String',
    'first():Any', 'last():Any', 'toList():List', 'indices:IntRange', 'any(predicate):Boolean', 'all(predicate):Boolean', 'count():Int'],
  List: ['field size:Int', 'map(transform):List', 'filter(predicate):List', 'forEach(action):void', 'first():Any', 'firstOrNull():Any', 'last():Any',
    'joinToString(String separator):String', 'sorted():List', 'reversed():List', 'toMutableList():MutableList', 'any(predicate):Boolean',
    'all(predicate):Boolean', 'sumOf(selector):Int', 'indexOf(Any element):Int', 'isNotEmpty():Boolean'],
};

export const JAVA_KEYWORDS = ('abstract assert boolean break byte case catch char class continue default do double else enum extends final ' +
  'finally float for if implements import instanceof int interface long new package private protected public return short static ' +
  'super switch synchronized this throw throws transient try void volatile while true false null var').split(' ');

export const KOTLIN_KEYWORDS = ('abstract as break by catch class companion const continue data do else enum false final finally for fun if ' +
  'import in init interface internal is lateinit null object open override package private protected public return sealed super ' +
  'this throw true try val var when while').split(' ');

export const SWIFT_KEYWORDS = ('as break case catch class continue default defer do else enum extension false fileprivate final for func ' +
  'guard if import in init inout internal is lazy let nil override private protocol public repeat return self static struct super ' +
  'switch throw throws true try var weak where while').split(' ');

export const JAVA_PRIMITIVES = ['void', 'int', 'long', 'double', 'float', 'boolean', 'char', 'byte', 'short'];
export const KOTLIN_TYPES = ['Int', 'Long', 'Double', 'Float', 'Boolean', 'String', 'Any', 'Unit', 'Char', 'Byte', 'Short',
  'List', 'MutableList', 'Map', 'MutableMap', 'Set', 'Array', 'IntArray', 'ByteArray'];
export const SWIFT_TYPES = ['String', 'Int32', 'Int64', 'Int', 'Bool', 'Double', 'Float', 'NSNumber', 'NSString', 'YailList',
  'YailDictionary', 'Any', 'AnyObject', 'Array', 'Dictionary', 'Data', 'Date', 'URL', 'UIColor', 'UIView', 'DispatchQueue'];

export const SWIFT_MEMBERS = {
  String: ['count:Int', 'isEmpty:Bool', 'uppercased():String', 'lowercased():String', 'reversed():String', 'hasPrefix(_ prefix: String):Bool',
    'hasSuffix(_ suffix: String):Bool', 'contains(_ other: String):Bool', 'split(separator: Character):Array',
    'replacingOccurrences(of target: String, with replacement: String):String', 'trimmingCharacters(in set: CharacterSet):String',
    'components(separatedBy separator: String):Array', 'data(using encoding: String.Encoding):Data'],
  YailList: ['count:Int', 'isEmpty:Bool', 'first:Any', 'last:Any', 'map(_ transform: Closure):Array', 'filter(_ isIncluded: Closure):Array'],
  EventDispatcher: ['dispatchEvent(of component: Component, called eventName: String, arguments: AnyObject...):Bool'],
  DispatchQueue: ['main:DispatchQueue', 'global():DispatchQueue', 'async(execute work: Closure):Void', 'asyncAfter(deadline: DispatchTime, execute work: Closure):Void'],
  Int32: ['description:String', 'magnitude:UInt32'],
  Double: ['description:String', 'rounded():Double', 'squareRoot():Double', 'isNaN:Bool'],
};

// ---------------------------------------------------------------- capforge.yml and the manifest

export const YAML_KEYS = [
  ['version', "version: '${1:1.0.0}'", 'The version name shown in App Inventor (required)'],
  ['min_sdk', 'min_sdk: ${1:21}', 'Minimum Android API level'],
  ['homepage', 'homepage: ${1:https://github.com/}', 'Documentation, forum thread or repository'],
  ['license', 'license: ${1:LICENSE.txt}', 'A license file in the project, or a URL'],
  ['assets', 'assets:\n- ${1:file}', 'Files from assets/ to package'],
  ['dependencies', 'dependencies:\n- ${1:group:artifact:version}', 'Maven coordinates or files in deps/'],
  ['libraries', 'libraries:\n  ${1:group:artifact}: ${2:provided}', 'Where each library goes'],
  ['repositories', 'repositories:\n- ${1:https://jitpack.io}', 'Extra Maven repositories'],
  ['original_names', 'original_names:\n- ${1:com.example.native}', 'Packages that keep their class names'],
  ['kotlin', "kotlin:\n  compiler_version: '${1:2.4.20}'", 'Kotlin compiler settings'],
];

export const LIBRARY_SCOPES = [
  ['private', 'Renamed into the extension (the default)'],
  ['shared', 'Shipped unchanged as an AAR'],
  ['provided', 'Compiled against, not shipped'],
  ['exclude', 'Never resolved'],
];

export const REPOSITORIES = ['https://jitpack.io', 'https://maven.google.com', 'https://repo1.maven.org/maven2', 'https://oss.sonatype.org/content/repositories/snapshots'];

export const POPULAR_DEPENDENCIES = [
  'com.google.code.gson:gson:2.13.1', 'com.squareup.okhttp3:okhttp:4.12.0', 'com.squareup.okio:okio:3.9.1',
  'org.apache.commons:commons-lang3:3.17.0', 'commons-io:commons-io:2.18.0', 'org.jsoup:jsoup:1.18.3',
  'androidx.core:core:1.13.1', 'androidx.appcompat:appcompat:1.7.0', 'androidx.annotation:annotation:1.9.1',
  'com.google.zxing:core:3.5.3', 'org.jetbrains.kotlin:kotlin-stdlib:2.4.20', 'org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0',
];

/** Allowed child tags of each manifest tag. */
export const MANIFEST_TAGS = {
  manifest: ['application', 'uses-permission', 'uses-feature', 'queries', 'permission', 'uses-sdk'],
  application: ['activity', 'service', 'receiver', 'provider', 'meta-data', 'uses-library', 'activity-alias'],
  activity: ['intent-filter', 'meta-data'],
  'activity-alias': ['intent-filter', 'meta-data'],
  service: ['intent-filter', 'meta-data'],
  receiver: ['intent-filter', 'meta-data'],
  provider: ['meta-data', 'grant-uri-permission'],
  'intent-filter': ['action', 'category', 'data'],
  queries: ['package', 'intent', 'provider'],
  intent: ['action', 'category', 'data'],
};

export const MANIFEST_ATTRS = {
  'uses-permission': ['android:name', 'android:maxSdkVersion'],
  'uses-feature': ['android:name', 'android:required'],
  permission: ['android:name', 'android:protectionLevel', 'android:label'],
  activity: ['android:name', 'android:exported', 'android:label', 'android:theme', 'android:screenOrientation', 'android:configChanges', 'android:launchMode'],
  service: ['android:name', 'android:exported', 'android:enabled', 'android:foregroundServiceType', 'android:permission'],
  receiver: ['android:name', 'android:exported', 'android:enabled', 'android:permission'],
  provider: ['android:name', 'android:authorities', 'android:exported', 'android:grantUriPermissions'],
  'meta-data': ['android:name', 'android:value', 'android:resource'],
  action: ['android:name'],
  category: ['android:name'],
  data: ['android:scheme', 'android:host', 'android:path', 'android:pathPrefix', 'android:mimeType'],
  package: ['android:name'],
  application: ['android:usesCleartextTraffic', 'android:requestLegacyExternalStorage', 'android:largeHeap'],
  'uses-sdk': ['android:minSdkVersion', 'android:targetSdkVersion'],
};

export const PERMISSIONS = ['INTERNET', 'ACCESS_NETWORK_STATE', 'ACCESS_WIFI_STATE', 'CHANGE_WIFI_STATE', 'ACCESS_FINE_LOCATION',
  'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'CAMERA', 'RECORD_AUDIO', 'READ_CONTACTS', 'WRITE_CONTACTS',
  'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'VIBRATE',
  'WAKE_LOCK', 'BLUETOOTH', 'BLUETOOTH_ADMIN', 'BLUETOOTH_CONNECT', 'BLUETOOTH_SCAN', 'BLUETOOTH_ADVERTISE', 'NFC', 'SEND_SMS',
  'RECEIVE_SMS', 'READ_SMS', 'CALL_PHONE', 'READ_PHONE_STATE', 'POST_NOTIFICATIONS', 'FOREGROUND_SERVICE', 'RECEIVE_BOOT_COMPLETED',
  'SCHEDULE_EXACT_ALARM', 'USE_BIOMETRIC', 'MODIFY_AUDIO_SETTINGS', 'SYSTEM_ALERT_WINDOW', 'REQUEST_INSTALL_PACKAGES', 'QUERY_ALL_PACKAGES']
  .map((p) => 'android.permission.' + p);

export const INTENT_ACTIONS = ['MAIN', 'VIEW', 'SEND', 'SENDTO', 'BOOT_COMPLETED', 'PACKAGE_ADDED', 'SCREEN_ON', 'SCREEN_OFF',
  'BATTERY_LOW', 'AIRPLANE_MODE', 'TIME_TICK'].map((a) => 'android.intent.action.' + a);
export const INTENT_CATEGORIES = ['DEFAULT', 'LAUNCHER', 'BROWSABLE', 'HOME'].map((c) => 'android.intent.category.' + c);
export const FEATURES = ['android.hardware.camera', 'android.hardware.camera.autofocus', 'android.hardware.bluetooth_le',
  'android.hardware.location.gps', 'android.hardware.nfc', 'android.hardware.telephony', 'android.hardware.sensor.accelerometer'];
