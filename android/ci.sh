#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
cache="$(mktemp -d)"
trap 'rm -rf "$cache"' EXIT
curl --retry 3 -fsSL https://services.gradle.org/distributions/gradle-8.11.1-bin.zip -o "$cache/dist.zip"
echo "f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6  $cache/dist.zip" | sha256sum -c -
unzip -q "$cache/dist.zip" -d "$cache"
gradle="$cache/gradle-8.11.1/bin/gradle"
"$gradle" --max-workers=2 :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
if [[ ${1:-} == emulator ]]; then
  export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
  image='system-images;android-30;default;x86_64'
  sdkmanager "$image" >/dev/null
  echo no | avdmanager create avd -n skyTest -k "$image" --force
  emulator -avd skyTest -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader_indirect -wipe-data >"$cache/emulator.log" 2>&1 &
  pid=$!
  trap 'kill "$pid" 2>/dev/null || true; rm -rf "$cache"' EXIT
  for i in {1..100}; do
    if ! kill -0 "$pid"; then tail -40 "$cache/emulator.log"; exit 1; fi
    if [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; then break; fi
    sleep 3
  done
  adb shell input keyevent 82
  "$gradle" --max-workers=2 :app:connectedDebugAndroidTest
fi
