import 'package:rush/src/version.dart';

const buildLibsBoxName = 'build-libs';
const extensionDepsBoxName = 'deps';

const timestampBoxName = 'timestamps';
const configTimestampKey = 'rush-yaml@$packageVersion';

const defaultKtVersion = '2.4.20';

const rushRepo = 'iagolirapasssos/capforge-cli';

const ai2Version = 'v206';

/// The App Inventor runtime bundle that Rush, which CapForge CLI is based on,
/// publishes. Its checksum is checked below.
const ai2RuntimeRepo = 'shreyashsaitwal/rush-cli';
const ai2RuntimeUrl = 'https://github.com/$ai2RuntimeRepo/releases/download/'
    'ai2-runtime-$ai2Version/ai2-runtime-$ai2Version.zip';
const ai2RuntimeSha256 =
    '4bf232cd5c1284248556573943f56c3e36f566f4e56b4b210389d63e9aa915ef';
