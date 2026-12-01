#!/usr/bin/env node
/**
 * Xcode 26.2+ / Swift 6.2+ refuse to compile expo-modules-jsi 58.0.x:
 *   JavaScriptObject.swift: error: sending 'slot' risks causing data races
 * The pointer is captured by a @JavaScriptActor-isolated closure that runs
 * synchronously on the same thread (the nonisolated(unsafe) marker is ignored
 * by the newer region-isolation checker). Passing the address as a Sendable
 * integer and rebuilding the pointer inside the closure keeps the meaning and
 * satisfies the checker. Runs after `npm install` (see the iOS workflow); a
 * no-op once Expo ships the fix.
 */
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'node_modules', 'expo-modules-jsi', 'apple', 'Sources', 'ExpoModulesJSI', 'Runtime', 'Values', 'JavaScriptObject.swift');
if (!fs.existsSync(file)) {
  console.log('patch-expo-jsi: file not found, nothing to do');
  process.exit(0);
}
const src = fs.readFileSync(file, 'utf8');
const before = `    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        try encode(JavaScriptValue.Slot(slot), runtime)
      }
    }`;
const after = `    // Patched (excerpts): hand the slot to the isolated closure as a Sendable address — the closure
    // runs synchronously on this thread, so this is the same pointer; newer Swift rejects the capture.
    let slotAddress = UInt(bitPattern: slot)
    try runtime._withUnsafeGuaranteedRef { runtime in
      try JavaScriptActor.assumeIsolated {
        let isolatedSlot = UnsafeMutablePointer<facebook.jsi.Value>(bitPattern: slotAddress)!
        try encode(JavaScriptValue.Slot(isolatedSlot), runtime)
      }
    }`;
if (src.includes(after)) {
  console.log('patch-expo-jsi: already patched');
} else if (src.includes(before)) {
  fs.writeFileSync(file, src.replace(before, after));
  console.log('patch-expo-jsi: patched', file);
} else {
  console.log('patch-expo-jsi: pattern not found (different expo-modules-jsi version?) — leaving the file alone');
}
