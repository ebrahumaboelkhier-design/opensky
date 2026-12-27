#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
cache="$(mktemp -d)"
trap 'rm -rf "$cache"' EXIT
curl --retry 3 -fsSL https://services.gradle.org/distributions/gradle-8.11.1-bin.zip -o "$cache/dist.zip"
echo "f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6  $cache/dist.zip" | sha256sum -c -
unzip -q "$cache/dist.zip" -d "$cache"
gradle="$cache/gradle-8.11.1/bin/gradle"
if [[ ${1:-} == preview ]]; then
  [[ "$2" =~ ^[1-9][0-9]{0,5}$ ]]
  "$gradle" --max-workers=2 "-PofficeBuild=$2" :app:testReleaseUnitTest :app:assembleRelease
  exit 0
fi
"$gradle" --max-workers=2 :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
grep "A04 textVariation" app/build/test-results/testDebugUnitTest/TEST-app.opensky.mobile.PlanTest.xml
if [[ ${1:-} == emulator ]]; then
  export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
  export ANDROID_AVD_HOME="$cache/avd"
  mkdir -p "$ANDROID_AVD_HOME"
  api=${2:-30}
  [[ "$api" == 30 || "$api" == 35 ]]
  apk=app/build/outputs/apk/debug/app-debug.apk
  "$ANDROID_HOME/build-tools/35.0.0/apksigner" verify "$apk"
  sha256sum "$apk"
  [[ -z "$(adb devices | tail -n +2 | grep -v '^$' || true)" ]]
  export ANDROID_SERIAL=emulator-5578
  image="system-images;android-$api;default;x86_64"
  sdkmanager "$image" >/dev/null
  avdmanager create avd --device pixel_4 -n skytest -k "$image" --force </dev/null
  test -s "$ANDROID_AVD_HOME/skytest.ini"
  emulator -list-avds
  emulator -port 5578 -avd skytest -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader_indirect -wipe-data >"$cache/emulator.log" 2>&1 &
  pid=$!
  trap 'kill "$pid" 2>/dev/null || true; rm -rf "$cache"' EXIT
  for i in {1..100}; do
    if ! kill -0 "$pid"; then tail -40 "$cache/emulator.log"; exit 1; fi
    if [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; then break; fi
    sleep 3
  done
  [[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
  adb shell input keyevent 82
  adb shell settings put global window_animation_scale 0
  adb shell settings put global transition_animation_scale 0
  adb shell settings put global animator_duration_scale 0
  args=()
  if [[ "$api" == 35 ]]; then
    adb shell svc wifi disable
    adb shell svc data disable
    suite=app.opensky.mobile.TrialTest,app.opensky.mobile.MotionDeviceTest
    if [[ -f app/src/androidTest/java/app/opensky/mobile/BaselineDeviceTest.kt ]]; then
      suite=app.opensky.mobile.BaselineDeviceTest,app.opensky.mobile.MotionDeviceTest,app.opensky.mobile.ReverseCandidateTest,app.opensky.mobile.ReverseReferenceTest,app.opensky.mobile.TrialTest
    fi
    args+=("-Pandroid.testInstrumentationRunnerArguments.class=$suite")
  fi
  adb logcat -c
  # Stream just these synthetic counters so the baseline cannot roll out
  # of the device log buffer during the 30 launch trials.
  adb logcat -s A04Stats:I A03Stats:I A05Again:I A04Again:I A01Trial:I >"$cache/stats" &
  logger=$!
  trap 'kill "$logger" "$pid" 2>/dev/null || true; rm -rf "$cache"' EXIT
  "$gradle" --max-workers=2 "${args[@]}" -Pandroid.testInstrumentationRunnerArguments.emptyAvd=yes :app:connectedDebugAndroidTest || {
    cat "$cache/stats"
    grep -h -A8 '<failure' app/build/outputs/androidTest-results/connected/debug/*.xml || true
    exit 1
  }
  show_motion() {
    local tag=$1
    grep -E "$tag *:" "$cache/stats"
    for mode in OUTLINE NORMAL FAST REDUCED; do
      grep -Eq "$tag *: mode=$mode n=30 " "$cache/stats"
    done
  }
  show_motion A03Stats
  if [[ -f app/src/androidTest/java/app/opensky/mobile/BaselineDeviceTest.kt ]]; then
    show_motion A04Stats
    show_motion A05Again
    show_motion A04Again
  fi
  if [[ "$api" == 35 ]]; then exit 0; fi
  grep -E "A01Trial *: .*visible=" "$cache/stats" >"$cache/trials"
  cat "$cache/trials"
  test "$(grep -c "visible=true" "$cache/trials")" -eq 30
  test "$(wc -l <"$cache/trials")" -eq 30
fi
