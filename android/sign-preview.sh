#!/usr/bin/env bash
set -euo pipefail
umask 077
tools="$ANDROID_HOME/build-tools/35.0.0"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
key="$tmp/office.p12"
if [[ -n ${OFFICE_KEY_B64:-} || -n ${OFFICE_PASSWORD:-} ]]; then
  : "${OFFICE_KEY_B64:?}" "${OFFICE_PASSWORD:?}"
  printf '%s' "$OFFICE_KEY_B64" | base64 -d > "$key"
  mode=stable
else
  export OFFICE_PASSWORD=$(openssl rand -hex 32)
  keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass:env OFFICE_PASSWORD -keyalg RSA -keysize 3072 -validity 3650 -alias office -dname "CN=OpenSky Office Trial"
  mode=temporary
fi
apk=OpenSky-Android.apk
input=android/app/build/outputs/apk/release/app-release-unsigned.apk
"$tools/zipalign" -f -P 16 4 "$input" "$tmp/aligned.apk"
"$tools/apksigner" sign --ks "$key" --ks-key-alias office --ks-pass env:OFFICE_PASSWORD --out "$apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$apk"
"$tools/zipalign" -c -P 16 4 "$apk"
"$tools/aapt" dump badging "$apk" > "$tmp/package"
grep -F "package: name='app.opensky.mobile.dev' versionCode='$((100000+GITHUB_RUN_NUMBER))'" "$tmp/package"
if grep -Eq 'application-debuggable|android.permission.(INTERNET|RECORD_AUDIO)' "$tmp/package"; then exit 1; fi
echo "signer=$mode" >> "$GITHUB_OUTPUT"
