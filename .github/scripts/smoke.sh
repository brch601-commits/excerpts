#!/usr/bin/env bash
# Installs an APK on the running emulator, launches it, and records what happened.
# Usage: smoke.sh <apk path> <output dir>
# Exit code 0 = the app was still running and had a window after the wait;
# otherwise the crash (or whatever stopped it) is in <output dir>/logcat*.txt.
set -u
APK="$1"
OUT="$2"
mkdir -p "$OUT"

WAIT_SECONDS="${SMOKE_WAIT_SECONDS:-35}"

PKG=$("$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)/aapt" dump badging "$APK" 2>/dev/null | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
echo "Package: $PKG"
echo "$PKG" > "$OUT/package.txt"

adb wait-for-device
adb shell settings put global window_animation_scale 0 || true
adb shell settings put global transition_animation_scale 0 || true
adb shell settings put global animator_duration_scale 0 || true
adb shell input keyevent 82 || true   # unlock
# Let the freshly booted emulator settle (the launcher often ANRs in the first seconds).
sleep "${SMOKE_SETTLE_SECONDS:-25}"
adb shell input keyevent KEYCODE_HOME || true
sleep 3

echo "== install"
adb uninstall "$PKG" > /dev/null 2>&1 || true
adb install -r "$APK" 2>&1 | tee "$OUT/install.txt"

adb logcat -c || true
LAUNCH=$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$PKG" | tail -1 | tr -d '\r')
echo "Launcher activity: $LAUNCH"

echo "== launch"
adb shell am start -W -n "$LAUNCH" 2>&1 | tee "$OUT/am-start.txt"

for i in $(seq 1 "$WAIT_SECONDS"); do
  sleep 1
  if [ "$i" = "8" ] || [ "$i" = "20" ]; then
    adb exec-out screencap -p > "$OUT/screen-${i}s.png" 2>/dev/null || true
  fi
done

echo "== final screenshot + window state"
adb exec-out screencap -p > "$OUT/screen-final.png" 2>/dev/null || true
adb shell dumpsys window windows 2>/dev/null | grep -E "mCurrentFocus|mFocusedApp" | tee "$OUT/focus.txt" || true
adb shell dumpsys activity activities 2>/dev/null | grep -E "mResumedActivity|topResumedActivity" | tee -a "$OUT/focus.txt" || true
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 && adb pull /sdcard/ui.xml "$OUT/ui.xml" > /dev/null 2>&1 || true
if [ -f "$OUT/ui.xml" ]; then
  # Visible text on screen, one line each — tells splash from onboarding from error screen.
  grep -o 'text="[^"]*"' "$OUT/ui.xml" | sed 's/^text="//; s/"$//' | grep -v '^$' | head -60 | tee "$OUT/screen-text.txt" || true
fi

echo "== screen (small JPEG, base64) — decode to see what the emulator showed"
if command -v convert > /dev/null && [ -s "$OUT/screen-final.png" ]; then
  convert "$OUT/screen-final.png" -resize 33% -quality 60 "$OUT/screen-small.jpg" 2>/dev/null && {
    echo "-----BEGIN SCREEN-----"; base64 -w0 "$OUT/screen-small.jpg"; echo; echo "-----END SCREEN-----"; }
fi

echo "== logs"
adb logcat -d -v threadtime > "$OUT/logcat-full.txt" 2>/dev/null || true
grep -E "FATAL EXCEPTION|AndroidRuntime|ReactNativeJS|ReactNative|ExpoModulesCore|Expo|$PKG|libc|DEBUG|SIGSEGV|SIGABRT|died|Force finishing|has crashed|ANR " "$OUT/logcat-full.txt" > "$OUT/logcat-app.txt" || true
echo "--- app-related log lines: $(wc -l < "$OUT/logcat-app.txt")"
grep -n -A 40 "FATAL EXCEPTION" "$OUT/logcat-full.txt" | head -150 > "$OUT/fatal.txt" || true
grep -n -B 5 -A 60 "signal [0-9]* (SIG" "$OUT/logcat-full.txt" | head -150 >> "$OUT/fatal.txt" || true

PID=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true)
echo "Process id after ${WAIT_SECONDS}s: '${PID}'"
echo "${PID:-none}" > "$OUT/pid.txt"

if [ -s "$OUT/fatal.txt" ]; then
  echo "::group::Crash"
  cat "$OUT/fatal.txt"
  echo "::endgroup::"
fi
echo "::group::App log lines (first 200)"
head -200 "$OUT/logcat-app.txt"
echo "::endgroup::"

if [ -z "$PID" ]; then
  echo "::error::$PKG is not running after launch — see fatal.txt / logcat-app.txt in the smoke artifact"
  echo "RESULT=crashed" >> "$OUT/result.txt"
  exit 1
fi
if ! grep -q "$PKG" "$OUT/focus.txt" 2>/dev/null; then
  echo "::warning::$PKG is running but not in the foreground"
  echo "RESULT=background" >> "$OUT/result.txt"
  exit 2
fi
echo "RESULT=running" >> "$OUT/result.txt"
echo "OK: $PKG is running and focused"
