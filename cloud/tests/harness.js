// Runtime harness: maps "@/..." + Expo/RN modules to mocks, wraps node:sqlite in the expo-sqlite async API.
const Module = require('module');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DIST = path.join(__dirname, 'dist', 'src');
const mocks = {};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (request.startsWith('@/')) return origResolve.call(this, path.join(DIST, request.slice(2)), parent, ...rest);
  if (mocks[request]) return `mock:${request}`;
  return origResolve.call(this, request, parent, ...rest);
};
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request.startsWith('mock:')) return mocks[request.slice(5)];
  if (mocks[request]) return mocks[request];
  return origLoad.call(this, request, parent, ...rest);
};

// ---- fake clock
let fakeNow = Date.parse('2026-11-27T09:00:00Z');
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...args) { if (args.length === 0) { super(fakeNow); } else { super(...args); } }
  static now() { return fakeNow; }
};
const clock = { set: (ms) => { fakeNow = ms; }, advance: (ms) => { fakeNow += ms; }, now: () => fakeNow };

// ---- mocks
const scheduled = [];
let notifCounter = 0;
const cancelled = [];
const dismissed = [];
mocks['expo-notifications'] = {
  AndroidImportance: { MAX: 7, HIGH: 6, DEFAULT: 5 },
  AndroidNotificationVisibility: { PRIVATE: 2 },
  IosAuthorizationStatus: { AUTHORIZED: 2 },
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', TIME_INTERVAL: 'timeInterval' },
  setNotificationHandler() {},
  async setNotificationChannelAsync() {},
  async getPermissionsAsync() { return { granted: true }; },
  async requestPermissionsAsync() { return { granted: true }; },
  async getExactAlarmPermissionsAsync() { return { granted: true }; },
  async requestExactAlarmPermissionsAsync() { return { granted: true }; },
  async scheduleNotificationAsync(req) { const id = `n-${++notifCounter}`; scheduled.push({ id, ...req }); return id; },
  async cancelScheduledNotificationAsync(id) { cancelled.push(id); },
  async dismissNotificationAsync(id) { dismissed.push(id); },
  async getLastNotificationResponseAsync() { return null; },
  addNotificationResponseReceivedListener() { return { remove() {} }; },
};
mocks['react-native'] = { Platform: { OS: 'android' }, Alert: { alert() {} }, Linking: { async openSettings() {} }, AppState: { currentState: 'active', addEventListener() { return { remove() {} }; } } };
mocks['expo-haptics'] = { ImpactFeedbackStyle: {}, NotificationFeedbackType: {}, async impactAsync() {}, async notificationAsync() {}, async selectionAsync() {} };
mocks['expo-local-authentication'] = { AuthenticationType: { FINGERPRINT: 1 }, SecurityLevel: { NONE: 0, BIOMETRIC_STRONG: 3 }, async hasHardwareAsync() { return true; }, async isEnrolledAsync() { return true; }, async supportedAuthenticationTypesAsync() { return [1]; }, async getEnrolledLevelAsync() { return 3; }, async authenticateAsync() { return { success: true }; } };
const secure = {};
mocks['expo-secure-store'] = { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, async setItemAsync(k, v) { secure[k] = v; }, async getItemAsync(k) { return secure[k] ?? null; } };
mocks['expo-intent-launcher'] = { ActivityAction: { SECURITY_SETTINGS: 'x' }, async startActivityAsync() {} };
mocks['expo-image-picker'] = {};
// The local TimerNotification native module is absent under Node; the JS fallback path is exercised instead.
const nativeTimerCalls = [];
mocks['expo'] = { requireOptionalNativeModule: (name) => (name === 'TimerNotification' && process.env.FAKE_NATIVE_TIMER ? { show: (...a) => nativeTimerCalls.push(['show', ...a]), dismiss: (...a) => nativeTimerCalls.push(['dismiss', ...a]), isAvailable: () => true } : null) };
mocks['expo-audio'] = { RecordingPresets: { HIGH_QUALITY: {} }, AudioModule: { async getRecordingPermissionsAsync() { return { granted: true }; }, async requestRecordingPermissionsAsync() { return { granted: true }; } }, async setAudioModeAsync() {}, useAudioPlayer() { return { play() {}, async seekTo() {} }; } };
const nodeCrypto = require('crypto');
mocks['expo-crypto'] = { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, async digestStringAsync(_alg, data) { return nodeCrypto.createHash('sha256').update(data).digest('hex'); } };
mocks['expo-document-picker'] = { async getDocumentAsync() { return { canceled: true, assets: null }; } };
mocks['expo-mail-composer'] = { MailComposerStatus: { SENT: 'sent', SAVED: 'saved', CANCELLED: 'cancelled' }, async isAvailableAsync() { return false; }, async composeAsync() { return { status: 'cancelled' }; } };
mocks['expo-sharing'] = { async isAvailableAsync() { return false; }, async shareAsync() {} };
// Minimal stand-in for fflate: a JSON "store" archive is enough to exercise our own logic.
const enc = new TextEncoder(); const dec = new TextDecoder();
mocks['fflate'] = {
  strToU8: (s) => enc.encode(s),
  strFromU8: (u) => dec.decode(u),
  zipSync: (files) => { const obj = {}; for (const [k, v] of Object.entries(files)) obj[k] = Buffer.from(v).toString('base64'); return Uint8Array.from([0x50, 0x4b, 0x03, 0x04, ...enc.encode(JSON.stringify(obj))]); },
  unzipSync: (bytes) => { const obj = JSON.parse(dec.decode(bytes.slice(4))); const out = {}; for (const [k, v] of Object.entries(obj)) out[k] = new Uint8Array(Buffer.from(v, 'base64')); return out; },
};

// in-memory file system for expo-file-system
const fs = { dirs: new Set(['doc:/']), files: new Map() };
function join(...parts) { return parts.join('/').replace(/\/+/g, '/'); }
class Directory {
  constructor(...uris) { this.uri = join(...uris.map((u) => (typeof u === 'string' ? u : u.uri))); }
  get exists() { return fs.dirs.has(this.uri); }
  get name() { return this.uri.split('/').filter(Boolean).pop(); }
  get size() { let s = 0; fs.files.forEach((v, k) => { if (k.startsWith(this.uri)) s += v.length; }); return s; }
  get parentDirectory() { return new Directory(path.dirname(this.uri)); }
  create() { fs.dirs.add(this.uri); }
  delete() { fs.dirs.delete(this.uri); }
  list() { const out = []; fs.files.forEach((_, k) => { if (path.dirname(k) === this.uri) out.push(new File(k)); }); return out; }
}
class File {
  constructor(...uris) { this.uri = join(...uris.map((u) => (typeof u === 'string' ? u : u.uri))); }
  get exists() { return fs.files.has(this.uri); }
  get name() { return path.basename(this.uri); }
  delete() { fs.files.delete(this.uri); }
  write(content) { fs.files.set(this.uri, typeof content === 'string' ? content : new Uint8Array(content)); }
  textSync() { const v = fs.files.get(this.uri); return typeof v === 'string' ? v : dec.decode(v); }
  async text() { return this.textSync(); }
  async bytes() { const v = fs.files.get(this.uri); return typeof v === 'string' ? enc.encode(v) : v; }
  async copy(dest) { fs.files.set(dest.uri, fs.files.get(this.uri)); }
  async move(dest) { fs.files.set(dest.uri, fs.files.get(this.uri)); fs.files.delete(this.uri); }
}
mocks['expo-file-system'] = { Directory, File, Paths: { document: new Directory('doc:/'), cache: new Directory('cache:/') } };

// ---- expo-sqlite adapter over node:sqlite
function wrap(nativeDb) {
  const api = {
    async execAsync(sql) { nativeDb.exec(sql); },
    async runAsync(sql, params = []) { const r = nativeDb.prepare(sql).run(...params.map((p) => (p === undefined ? null : p))); return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) }; },
    async getFirstAsync(sql, params = []) { const r = nativeDb.prepare(sql).get(...params); return r === undefined ? null : { ...r }; },
    async getAllAsync(sql, params = []) { return nativeDb.prepare(sql).all(...params).map((r) => ({ ...r })); },
    async withTransactionAsync(fn) { nativeDb.exec('BEGIN'); try { await fn(); nativeDb.exec('COMMIT'); } catch (e) { nativeDb.exec('ROLLBACK'); throw e; } },
  };
  return api;
}
function openDb() { return wrap(new DatabaseSync(':memory:')); }
mocks['expo-sqlite'] = { openDatabaseAsync: async () => openDb() };

module.exports = { clock, scheduled, cancelled, dismissed, nativeTimerCalls, openDb, fs, secure };
