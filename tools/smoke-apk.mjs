#!/usr/bin/env node
/**
 * Smoke test for a built Planora APK.
 *
 * Reads the APK as a zip, parses AndroidManifest.xml and every classes*.dex,
 * and checks that the native side the web layer calls is really in the build:
 * the bridge classes and their methods, the services and receivers, the
 * permissions they need, the notification channels and the release signature.
 *
 * To run the APK gate, first capture the compiled resource table with AAPT2:
 *   aapt2 dump resources app-release.apk > resources.txt
 *   node tools/smoke-apk.mjs app-release.apk --aapt2-dump resources.txt --expect-version 1.5.47 --expect-code 52
 *
 * Exit code 0 when every check passes, 1 otherwise. AAPT2 is provided by Android build-tools.
 */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { launcherResourceCoverage, parseAapt2ResourceDump, resolveResourceId } from './aapt2-resource-table.mjs';

/* ---------- zip ---------- */

function readZip(buffer) {
  // End of central directory: scan back for the signature, the comment can be long.
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 70000); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip: no end-of-central-directory record');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('bad central directory entry at ' + offset);
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    entries.set(name, { method, crc, compressedSize, size, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  const read = (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const local = entry.localOffset;
    if (buffer.readUInt32LE(local) !== 0x04034b50) throw new Error('bad local header for ' + name);
    const nameLength = buffer.readUInt16LE(local + 26);
    const extraLength = buffer.readUInt16LE(local + 28);
    const start = local + 30 + nameLength + extraLength;
    const raw = buffer.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) return Buffer.from(raw);
    if (entry.method === 8) return inflateRawSync(raw);
    throw new Error('unsupported compression method ' + entry.method + ' for ' + name);
  };
  return { names: [...entries.keys()], read };
}

/* ---------- binary XML (AndroidManifest.xml) ---------- */

function readStringPool(buffer, start) {
  const headerSize = buffer.readUInt16LE(start + 2);
  const stringCount = buffer.readUInt32LE(start + 8);
  const flags = buffer.readUInt32LE(start + 16);
  const stringsStart = buffer.readUInt32LE(start + 20);
  const utf8 = (flags & 0x100) !== 0;
  const offsets = [];
  for (let i = 0; i < stringCount; i++) offsets.push(buffer.readUInt32LE(start + headerSize + i * 4));
  const pool = [];
  for (const relative of offsets) {
    let at = start + stringsStart + relative;
    if (utf8) {
      // two lengths (chars, bytes), each 1 or 2 bytes
      let n = buffer[at++];
      if (n & 0x80) at++;
      let bytes = buffer[at++];
      if (bytes & 0x80) { bytes = ((bytes & 0x7f) << 8) | buffer[at++]; }
      pool.push(buffer.toString('utf8', at, at + bytes));
    } else {
      let chars = buffer.readUInt16LE(at); at += 2;
      if (chars & 0x8000) { chars = ((chars & 0x7fff) << 16) | buffer.readUInt16LE(at); at += 2; }
      pool.push(buffer.toString('utf16le', at, at + chars * 2));
    }
  }
  return pool;
}

function parseManifest(buffer) {
  if (buffer.readUInt16LE(0) !== 0x0003) throw new Error('not a binary XML document');
  const total = buffer.readUInt32LE(4);
  let at = 8;
  let strings = [];
  const elements = [];
  while (at < total) {
    const type = buffer.readUInt16LE(at);
    const headerSize = buffer.readUInt16LE(at + 2);
    const size = buffer.readUInt32LE(at + 4);
    if (size <= 0) break;
    if (type === 0x0001) {
      strings = readStringPool(buffer, at);
    } else if (type === 0x0102) {
      const nameIndex = buffer.readUInt32LE(at + 20);
      const attributeStart = buffer.readUInt16LE(at + 24);
      const attributeSize = buffer.readUInt16LE(at + 26);
      const attributeCount = buffer.readUInt16LE(at + 28);
      const attrs = {};
      for (let i = 0; i < attributeCount; i++) {
        const attrAt = at + headerSize + attributeStart + i * attributeSize;
        const attrName = strings[buffer.readUInt32LE(attrAt + 4)] || '';
        const dataType = buffer[attrAt + 15];
        const data = buffer.readUInt32LE(attrAt + 16);
        let value;
        if (dataType === 0x03) value = strings[data];
        else if (dataType === 0x10) value = data;
        else if (dataType === 0x11) value = '0x' + data.toString(16);
        else if (dataType === 0x12) value = data !== 0;
        else value = data;
        attrs[attrName] = value;
      }
      elements.push({ name: strings[nameIndex] || '', attrs });
    }
    at += size;
  }
  return { strings, elements };
}

/* ---------- dex ---------- */

function uleb128(buffer, at) {
  let result = 0;
  let shift = 0;
  let cursor = at;
  for (;;) {
    const byte = buffer[cursor++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return [result >>> 0, cursor];
}

function parseDex(buffer) {
  if (buffer.toString('utf8', 0, 4) !== 'dex\n') throw new Error('not a dex file');
  const stringCount = buffer.readUInt32LE(56);
  const stringIdsOff = buffer.readUInt32LE(60);
  const typeCount = buffer.readUInt32LE(64);
  const typeIdsOff = buffer.readUInt32LE(68);
  const methodCount = buffer.readUInt32LE(88);
  const methodIdsOff = buffer.readUInt32LE(92);
  const classCount = buffer.readUInt32LE(96);
  const classDefsOff = buffer.readUInt32LE(100);

  const strings = [];
  for (let i = 0; i < stringCount; i++) {
    let at = buffer.readUInt32LE(stringIdsOff + i * 4);
    const [length, after] = uleb128(buffer, at);
    at = after;
    strings.push(buffer.toString('utf8', at, at + length));
  }
  const types = [];
  for (let i = 0; i < typeCount; i++) types.push(strings[buffer.readUInt32LE(typeIdsOff + i * 4)]);

  const protoCount = buffer.readUInt32LE(72);
  const protoIdsOff = buffer.readUInt32LE(76);
  const protoArguments = [];
  const protoReturns = [];
  for (let i = 0; i < protoCount; i++) {
    const at = protoIdsOff + i * 12;
    protoReturns.push(buffer.readUInt32LE(at + 4));
    const parametersOff = buffer.readUInt32LE(at + 8);
    const args = [];
    if (parametersOff > 0) {
      const count = buffer.readUInt32LE(parametersOff);
      for (let j = 0; j < count; j++) args.push(buffer.readUInt16LE(parametersOff + 4 + j * 2));
    }
    protoArguments.push(args);
  }

  const methodNames = [];
  const methodClasses = [];
  const methodDescriptors = [];
  for (let i = 0; i < methodCount; i++) {
    const at = methodIdsOff + i * 8;
    const classIdx = buffer.readUInt16LE(at);
    const protoIdx = buffer.readUInt16LE(at + 2);
    const nameIdx = buffer.readUInt32LE(at + 4);
    const name = strings[nameIdx];
    const args = (protoArguments[protoIdx] || []).map((idx) => types[idx]).join('');
    const returns = types[protoReturns[protoIdx]];
    methodNames.push(name);
    methodClasses.push(types[classIdx]);
    methodDescriptors.push(types[classIdx] + '->' + name + '(' + args + ')' + returns);
  }

  const classes = new Map();
  const methodCodeOffsets = new Map();
  for (let i = 0; i < classCount; i++) {
    const at = classDefsOff + i * 32;
    const typeIdx = buffer.readUInt32LE(at);
    const classDataOff = buffer.readUInt32LE(at + 24);
    const name = types[typeIdx];
    const methods = new Set();
    if (classDataOff > 0) {
      let cursor = classDataOff;
      let value;
      [value, cursor] = uleb128(buffer, cursor); // static fields
      const staticFields = value;
      [value, cursor] = uleb128(buffer, cursor); // instance fields
      const instanceFields = value;
      [value, cursor] = uleb128(buffer, cursor); // direct methods
      const directMethods = value;
      [value, cursor] = uleb128(buffer, cursor); // virtual methods
      const virtualMethods = value;
      const skipFields = (count) => {
        let index = 0;
        for (let f = 0; f < count; f++) {
          [value, cursor] = uleb128(buffer, cursor);
          index += value;
          [value, cursor] = uleb128(buffer, cursor); // access flags
        }
      };
      const readMethods = (count) => {
        let index = 0;
        for (let m = 0; m < count; m++) {
          [value, cursor] = uleb128(buffer, cursor);
          index += value;
          [value, cursor] = uleb128(buffer, cursor); // access flags
          [value, cursor] = uleb128(buffer, cursor); // code offset
          methods.add(methodNames[index]);
          methodCodeOffsets.set(methodDescriptors[index], value);
        }
      };
      skipFields(staticFields);
      skipFields(instanceFields);
      readMethods(directMethods);
      readMethods(virtualMethods);
    }
    classes.set(name, methods);
  }
  return { strings, classes, methodCodeOffsets };
}

/* ---------- expectations ---------- */

const CLASS_METHODS = {
  'Lcom/planora/app/AlertsBridge;': ['setPlan', 'setSettings', 'getSettings', 'pendingActions', 'clearActions', 'firedToday', 'permissionState', 'requestPermission', 'notificationState', 'openNotificationSettings', 'openBatterySettings', 'exactAlarmSettings', 'testNotification', 'onAppResumed', 'deliver'],
  'Lcom/planora/app/StepsBridge;': ['permissionState', 'requestPermission', 'todaySteps', 'stepsFor', 'startWatching', 'stopWatching', 'setManualSteps', 'setNotificationText', 'detach'],
  'Lcom/planora/app/StepsService;': ['onStartCommand', 'onSensorChanged', 'onDestroy'],
  'Lcom/planora/app/StepsStore;': ['record', 'stepsToday', 'stepsFor', 'setManual', 'notificationStrings', 'isEnabled'],
  'Lcom/planora/app/AlertScheduler;': ['rescheduleAll', 'scheduledCount', 'checkSteps', 'snooze', 'nextTrigger', 'cancelAll', 'priorityOf'],
  'Lcom/planora/app/AlertStore;': ['plan', 'settings', 'firedToday', 'countFire', 'outbox', 'addAction', 'noteOpen', 'idleDays'],
  'Lcom/planora/app/AlertNotifier;': ['show', 'ensureChannels', 'channelId'],
  'Lcom/planora/app/AlertReceiver;': ['onReceive'],
  'Lcom/planora/app/AlertActionReceiver;': ['onReceive'],
  'Lcom/planora/app/BootReceiver;': ['onReceive', 'replayReminders', 'restartSteps', 'replayAlerts'],
  'Lcom/planora/app/MainActivity;': ['onCreate', 'onResume', 'onDestroy', 'onRequestPermissionsResult'],
};

const PERMISSIONS = [
  'android.permission.ACTIVITY_RECOGNITION',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_HEALTH',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.INTERNET',
  'android.permission.REQUEST_INSTALL_PACKAGES',
];

const COMPONENTS = {
  activity: ['com.planora.app.MainActivity'],
  service: ['com.planora.app.StepsService'],
  receiver: ['com.planora.app.AlertReceiver', 'com.planora.app.AlertActionReceiver', 'com.planora.app.BootReceiver', 'com.planora.app.ReminderReceiver'],
};

const STRINGS = [
  'PlanoraAlerts', 'PlanoraSteps', 'PlanoraUpdate', 'PlanoraNotify', 'ic_stat_planora', 'Planora reminders', 'Planora steps',
  'dayflow-alert-', 'return-nudge', 'dayflow-steps', 'createNotificationChannel', 'NotificationChannel',
  'planora-test-notification', 'Test notification', 'postNotificationsDenials',
  'example.planora.action.ALERT', 'example.planora.action.ALERT_ACTION',
  'planora.action.STEPS_START',
];

/* ---------- run ---------- */

const args = process.argv.slice(2);
const apkPath = args.find((a) => !a.startsWith('--'));
const flag = (name) => {
  const at = args.indexOf('--' + name);
  return at >= 0 ? args[at + 1] : null;
};
if (!apkPath) {
  console.error('usage: node tools/smoke-apk.mjs <apk> --aapt2-dump <resources.txt> [--expect-version 1.5.47] [--expect-code 52]');
  process.exit(2);
}

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok, detail });

let buffer;
try {
  buffer = readFileSync(apkPath);
} catch (error) {
  console.error('cannot read ' + apkPath + ': ' + error.message);
  process.exit(2);
}
check('apk is readable', buffer.length > 100000, buffer.length + ' bytes');

const aapt2DumpPath = flag('aapt2-dump');
let resourceEntries = [];
if (!aapt2DumpPath) {
  check('AAPT2 compiled resource table dump supplied', false, 'pass --aapt2-dump from the build-tools aapt2 command');
} else {
  try {
    resourceEntries = parseAapt2ResourceDump(readFileSync(aapt2DumpPath, 'utf8'));
    check('AAPT2 resource dump parsed', resourceEntries.length > 0, resourceEntries.length + ' named resource entries');
  } catch (error) {
    check('AAPT2 resource dump parsed', false, error.message);
  }
}

const zip = readZip(buffer);
check('apk is a zip', zip.names.length > 0, zip.names.length + ' entries');
check('has AndroidManifest.xml', zip.names.includes('AndroidManifest.xml'));
check('has dex code', zip.names.some((n) => /^classes\d*\.dex$/.test(n)), zip.names.filter((n) => /^classes\d*\.dex$/.test(n)).join(' '));

// release signature
{
  const has = (id) => buffer.includes(Buffer.from([id & 0xff, (id >>> 8) & 0xff, (id >>> 16) & 0xff, (id >>> 24) & 0xff]));
  const sigBlock = buffer.indexOf('APK Sig Block 42');
  check('signed (v2 block)', sigBlock > 0 && has(0x7109871a), 'sig block at ' + sigBlock);
  check('signed (v3 block)', has(0xf05368c0), '');
}

// manifest
const manifest = parseManifest(zip.read('AndroidManifest.xml'));
const elements = manifest.elements;
const permissionNames = new Set(elements.filter((e) => e.name === 'uses-permission').map((e) => String(e.attrs.name)));
const launcherAliases = elements.filter((e) => e.name === 'activity-alias');
check('three launcher aliases', launcherAliases.length === 3, String(launcherAliases.length));
for (const alias of launcherAliases) {
  const name = String(alias.attrs.name);
  check('Planora launcher alias ' + name, alias.attrs.label === 'Planora');
  check('launcher icon resource on ' + name, Number(alias.attrs.icon) > 0, String(alias.attrs.icon));
  check('round launcher icon resource on ' + name, Number(alias.attrs.roundIcon) > 0, String(alias.attrs.roundIcon));
  check('launcher icon reference resolves to mipmap/ic_launcher on ' + name,
    resolveResourceId(resourceEntries, alias.attrs.icon) === 'mipmap/ic_launcher', String(resolveResourceId(resourceEntries, alias.attrs.icon)));
  check('round launcher icon reference resolves to mipmap/ic_launcher_round on ' + name,
    resolveResourceId(resourceEntries, alias.attrs.roundIcon) === 'mipmap/ic_launcher_round', String(resolveResourceId(resourceEntries, alias.attrs.roundIcon)));
}
{
  const app = elements.find((e) => e.name === 'application');
  const resourceTable = zip.read('resources.arsc');
  check('APK resource table is present', Boolean(resourceTable));
  const coverage = launcherResourceCoverage(resourceEntries);
  for (const item of coverage) {
    const configFiles = Object.entries(item.values).map(([config, value]) => config + ':' + value).join(' | ');
    const detail = 'id=' + item.ids.map((id) => '0x' + id.toString(16)).join(',') + '; configs=' + item.configs.join(',') + '; values=' + configFiles;
    check('compiled resource ' + item.name + ' exists', item.exists, detail);
    if (item.densityConfigs) {
      check(item.name + ' has all five legacy launcher density configs', item.missingDensities.length === 0,
        'configs=' + item.configs.join(',') + (item.missingDensities.length ? '; missing=' + item.missingDensities.join(',') : ''));
      check(item.name + ' has the API 26+ adaptive config', item.hasAdaptive,
        'configs=' + item.configs.join(','));
    }
  }
  const appIcon = resolveResourceId(resourceEntries, app?.attrs.icon);
  const appRoundIcon = resolveResourceId(resourceEntries, app?.attrs.roundIcon);
  check('application android:icon resolves to mipmap/ic_launcher', appIcon === 'mipmap/ic_launcher', String(appIcon));
  check('application android:roundIcon resolves to mipmap/ic_launcher_round', appRoundIcon === 'mipmap/ic_launcher_round', String(appRoundIcon));
}
for (const permission of PERMISSIONS) {
  check('permission ' + permission.replace('android.permission.', ''), permissionNames.has(permission));
}
for (const [kind, names] of Object.entries(COMPONENTS)) {
  const declared = new Set(elements.filter((e) => e.name === kind).map((e) => String(e.attrs.name).replace(/^\./, 'com.planora.app.')));
  for (const name of names) check(kind + ' ' + name.split('.').pop(), declared.has(name));
}
const manifestActions = new Set(elements.filter((e) => e.name === 'action').map((e) => String(e.attrs.name)));
for (const action of [
  'android.intent.action.BOOT_COMPLETED',
  'android.intent.action.MY_PACKAGE_REPLACED',
  'android.intent.action.TIME_SET',
  'android.intent.action.TIMEZONE_CHANGED',
  'android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED',
]) check('re-arm receiver action ' + action.split('.').pop(), manifestActions.has(action));
{
  const application = elements.find((e) => e.name === 'application');
  check('application label is Planora', Boolean(application) && application.attrs.label === 'Planora');
  const service = elements.find((e) => e.name === 'service' && String(e.attrs.name).includes('StepsService'));
  const type = service ? Number(service.attrs.foregroundServiceType) : 0;
  // ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH is 0x100.
  check('steps service is foreground type health', (type & 0x100) === 0x100,
    service ? 'foregroundServiceType=' + service.attrs.foregroundServiceType : 'service missing');
  check('application has no backup', Boolean(application) && application.attrs.allowBackup === false);
}

// version
const application = elements.find((e) => e.name === 'manifest');
check('applicationId is com.planora.app', Boolean(application) && application.attrs.package === 'com.planora.app', String(application && application.attrs.package));
const versionName = application && application.attrs.versionName;
const versionCode = application && application.attrs.versionCode;
check('versionName present', typeof versionName === 'string' && versionName.length > 0, String(versionName));
check('versionCode present', Number.isInteger(versionCode) && versionCode > 0, String(versionCode));
const expectedVersion = flag('expect-version');
const expectedCode = flag('expect-code');
if (expectedVersion) check('versionName is ' + expectedVersion, versionName === expectedVersion, String(versionName));
if (expectedCode) check('versionCode is ' + expectedCode, String(versionCode) === String(expectedCode), String(versionCode));

// dex
const dexFiles = zip.names.filter((n) => /^classes\d*\.dex$/.test(n));
const classes = new Map();
const methodCodeOffsets = new Map();
const allStrings = new Set();
for (const name of dexFiles) {
  const dex = parseDex(zip.read(name));
  for (const [className, methods] of dex.classes) classes.set(className, methods);
  for (const [signature, offset] of dex.methodCodeOffsets) methodCodeOffsets.set(signature, offset);
  for (const value of dex.strings) allStrings.add(value);
}
// A Kotlin companion object compiles to its own class, so its methods are
// checked alongside the class they belong to.
const methodsOf = (className) => {
  const merged = new Set(classes.get(className) || []);
  const companion = classes.get(className.replace(/;$/, '$Companion;'));
  if (companion) for (const method of companion) merged.add(method);
  return merged.size ? merged : null;
};

for (const [className, methods] of Object.entries(CLASS_METHODS)) {
  const declared = methodsOf(className);
  const short = className.replace(/^Lcom\/planora\/app\//, '').replace(';', '');
  if (!declared) {
    check('class ' + short, false, 'missing from the build');
    continue;
  }
  check('class ' + short, true, declared.size + ' methods');
  const missing = methods.filter((m) => !declared.has(m));
  check(short + ' methods', missing.length === 0, missing.length ? 'missing: ' + missing.join(', ') : methods.length + ' checked');
}
check('AlertsBridge.testNotification(String):boolean has DEX code',
  Number(methodCodeOffsets.get('Lcom/planora/app/AlertsBridge;->testNotification(Ljava/lang/String;)Z')) > 0,
  String(methodCodeOffsets.get('Lcom/planora/app/AlertsBridge;->testNotification(Ljava/lang/String;)Z') ?? 'missing'));
const stringList = [...allStrings];
for (const value of STRINGS) {
  check('string ' + value, stringList.some((candidate) => candidate.includes(value)));
}
const assetText = (path) => {
  const contents = zip.read('assets/' + path);
  return contents ? contents.toString('utf8') : null;
};
const doneflowAsset = assetText('js/ui/doneflow.js');
check('doneflow custom start/end controls packaged', Boolean(doneflowAsset) && doneflowAsset.includes('startCustom') && doneflowAsset.includes('endCustom'));
for (const path of ['js/ui/home.js', 'js/ui/plan.js']) {
  const source = assetText(path) || '';
  check(path + ' opens done flow before marking done',
    source.includes('openDoneFlow') && !/markBlock\s*\([^)]*['"]done['"]/.test(source));
}
const stateAsset = assetText('js/state.js') || '';
check('meal/task identity dedupe packaged',
  stateAsset.includes('One identity, one row') && stateAsset.includes('mealRank') && stateAsset.includes('byIdentity'));

// report
let failed = 0;
for (const result of results) {
  if (!result.ok) failed++;
  const line = (result.ok ? 'ok   ' : 'FAIL ') + result.name + (result.detail ? '  (' + result.detail + ')' : '');
  console.log(line);
}
console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed' + (failed ? ', ' + failed + ' failed' : ''));
console.log('versionName ' + versionName + ', versionCode ' + versionCode + ', ' + classes.size + ' classes parsed');
process.exit(failed ? 1 : 0);
