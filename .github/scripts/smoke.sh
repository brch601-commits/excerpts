#!/usr/bin/env bash
# Installs an APK on the running emulator, opens it, walks through onboarding
# (Get Started → name → Skip lock → Home) and records what happened.
# Usage: smoke.sh <apk path> <output dir>
# Exit 0 = the app was running and in front at the end; 1 = it died (see fatal.txt);
# 2 = running but not in front. Screenshots, on-screen text and logcat land in <output dir>.
set -u
APK="$1"
OUT="$2"
mkdir -p "$OUT"
HERE="$(cd "$(dirname "$0")" && pwd)"

WAIT_SECONDS="${SMOKE_WAIT_SECONDS:-20}"
UI="$OUT/ui.xml"

PKG=$("$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)/aapt" dump badging "$APK" 2>/dev/null | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
echo "Package: $PKG"
echo "$PKG" > "$OUT/package.txt"

# ---- helpers -------------------------------------------------------------
dump_ui() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 && adb pull /sdcard/ui.xml "$UI" > /dev/null 2>&1
}
screen_text() {  # visible text, one line each
  dump_ui && grep -o 'text="[^"]*"' "$UI" | sed 's/^text="//; s/"$//' | grep -v '^$' | head -80
}
tap_text() {     # tap_text "Label"  → 0 when tapped
  dump_ui || return 1
  local xy
  xy=$(python3 "$HERE/uitap.py" "$UI" --text "$1") || return 1
  echo "tap '$1' at $xy"
  adb shell input tap $xy
}
tap_class() {    # tap_class android.widget.EditText
  dump_ui || return 1
  local xy
  xy=$(python3 "$HERE/uitap.py" "$UI" --class "$1") || return 1
  echo "tap <$1> at $xy"
  adb shell input tap $xy
}
shot() {  # screenshot → $OUT/<name>.png (exec-out first; /data/local/tmp as the fallback)
  if ! adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null || [ ! -s "$OUT/$1.png" ]; then
    adb shell screencap -p /data/local/tmp/shot.png && adb pull /data/local/tmp/shot.png "$OUT/$1.png" > /dev/null || echo "(screenshot $1 failed)"
  fi
}
alive() { [ -n "$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')" ]; }

# ---- device prep ---------------------------------------------------------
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
sleep "$WAIT_SECONDS"
shot screen-1-launch
echo "--- on screen after ${WAIT_SECONDS}s:"
screen_text | tee "$OUT/screen-text-launch.txt" || true

# ---- onboarding walk-through (best effort; never fails the test by itself) -----
if alive; then
  echo "== onboarding"
  if tap_text "Get Started"; then
    sleep 3; shot screen-2-setup
    if tap_class android.widget.EditText; then
      sleep 1
      adb shell input text "Ada"; sleep 1
      adb shell input keyevent KEYCODE_ENTER; sleep 2     # returnKeyType=done → saves the name
      tap_text "Save name" && sleep 2
    fi
    # Cloud: "Continue without a lock" (1.2.0+) or "Skip for now"; offline: fingerprint is required, so we stop here.
    if ! tap_text "Continue without a lock" && ! tap_text "Skip for now"; then
      adb shell input swipe 540 1700 540 500 300; sleep 1
      tap_text "Continue without a lock" || tap_text "Skip for now" || true
    fi
    sleep 4
    # Home asks for notification permission the first time (daily prompts); allow it.
    if tap_text "Allow"; then sleep 3; fi
    # Cloud 1.2.0+: the Free / Plus sheet comes before the dashboard.
    if tap_text "Continue with Free"; then sleep 4; fi
    if tap_text "Allow"; then sleep 3; fi
    shot screen-3-home
  else
    echo "no 'Get Started' button found (not the welcome screen?)"
  fi
fi

echo "== final state"
sleep 2
shot screen-final
adb shell dumpsys window windows 2>/dev/null | grep -E "mCurrentFocus|mFocusedApp" | tee "$OUT/focus.txt" || true
adb shell dumpsys activity activities 2>/dev/null | grep -E "mResumedActivity|topResumedActivity" | tee -a "$OUT/focus.txt" || true
echo "--- on screen at the end:"
screen_text | tee "$OUT/screen-text.txt" || true

echo "== screen (small JPEG, base64) — decode to see what the emulator showed"
shrink() {  # shrink in.png out.jpg — whichever tool the runner has
  if command -v ffmpeg > /dev/null; then ffmpeg -loglevel error -y -i "$1" -vf scale=360:-2 -q:v 7 "$2"
  elif command -v convert > /dev/null; then convert "$1" -resize 360x -quality 60 "$2"
  else python3 -c "from PIL import Image; import sys; im=Image.open(sys.argv[1]); im.thumbnail((360, 800)); im.convert('RGB').save(sys.argv[2], quality=60)" "$1" "$2"; fi
}
for name in screen-1-launch screen-final; do
  if [ -s "$OUT/$name.png" ] && shrink "$OUT/$name.png" "$OUT/$name-small.jpg" && [ -s "$OUT/$name-small.jpg" ]; then
    echo "-----BEGIN $name-----"; base64 -w0 "$OUT/$name-small.jpg"; echo; echo "-----END $name-----"
  else
    echo "(no screenshot for $name)"
  fi
done

echo "== logs"
adb logcat -d -v threadtime > "$OUT/logcat-full.txt" 2>/dev/null || true
grep -E "FATAL EXCEPTION|AndroidRuntime|ReactNativeJS|ReactNative|ExpoModulesCore|Expo|$PKG|libc|DEBUG|SIGSEGV|SIGABRT|died|Force finishing|has crashed|ANR " "$OUT/logcat-full.txt" > "$OUT/logcat-app.txt" || true
echo "--- app-related log lines: $(wc -l < "$OUT/logcat-app.txt")"
grep -n -A 40 "FATAL EXCEPTION" "$OUT/logcat-full.txt" | head -150 > "$OUT/fatal.txt" || true
grep -n -B 5 -A 60 "signal [0-9]* (SIG" "$OUT/logcat-full.txt" | head -150 >> "$OUT/fatal.txt" || true

PID=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true)
echo "Process id at the end: '${PID}'"
echo "${PID:-none}" > "$OUT/pid.txt"

if [ -s "$OUT/fatal.txt" ]; then
  echo "::group::Crash"
  cat "$OUT/fatal.txt"
  echo "::endgroup::"
fi
echo "::group::App log lines (first 200)"
head -200 "$OUT/logcat-app.txt"
echo "::endgroup::"
echo "::group::JavaScript log lines"
grep -E "ReactNativeJS" "$OUT/logcat-full.txt" | head -100
echo "::endgroup::"

if [ -z "$PID" ]; then
  echo "::error::$PKG is not running at the end — see the Crash group above"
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
