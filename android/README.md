# OpenSky A05 · phone only

Development ID `app.opensky.mobile.dev`. Open this directory as a Gradle project
in Android Studio, with JDK 17, Gradle 8.11.1 and Android SDK 35. Min API 29.
Keep the repository layout so that `../shared/mobile/commands.tsv` is available.
The generated debug APK is not a signed release for distribution.

From the repo root, `bash android/ci.sh` downloads and checksum-checks the
Gradle distribution and builds debug and test APKs and runs unit tests.
For a disposable Linux CI runner with KVM, Android command-line tools, emulator
and SDK licenses configured, use `bash android/ci.sh emulator` with no other
devices attached. It erases only its newly created temporary AVD. Never run
that CI mode against a personal device.

## Manual checks

1. Launch the app, check هاتفي is selected and الكمبيوتر is unavailable.
2. Type افتح الحاسبة or open calculator. On devices with another label,
   select التطبيقات والأسماء المختصرة and enter a local alias. Test aliases
   with two matching apps and cancel the chooser. Empty aliases clear a name.
3. Type افتح missingA01 and check that the app offers the list without opening
   a substitute. A successful dispatch is described as a request only.
4. Tap اضغط وتكلّم and speak Egyptian Arabic. Review the transcript before
   تنفيذ. Cancel the system dialog with Back. If the recognizer is unavailable
   or denied, text still works. Check إيقاف clears the pending draft.
5. Repeat on two physical devices, recording app label, command, actual foreground
   package, ambiguity or refusal. Do not log private dictation or account data.

No desktop pairing, accessibility service, always-on microphone or cursor is
part of A01. See the [unified plan](../docs/office/OpenSky_Unified_Plan_AR.md).

## A02 optional controls

Open تحكم, read the disclosure and enable OpenSky manually in Android
Accessibility settings on a test phone. Return there to disable it.
Opening apps alone still works without access. Use only non-sensitive test
screens. Try one of these requests with a matching local app label or alias.

- `افتح الملفات ثم انزل` or `افتح الملفات ثم اطلع`
- `افتح الملفات ثم اضغط بحث` for a unique accessible button
- `افتح الملفات ثم ارجع`
- `افتح الملاحظات ثم اكتب عنوان = تجربة` for an empty, focused plain text field
  with the matching hint. A host app may auto-save edits.

Tap تحديد, check the outlined target, then تأكيد to authorize one attempt.
إيقاف cancels pending work, including after preview. It cannot undo a sent
action. The request expires after 30 seconds. Missing or ambiguous targets
require a fresh command. Inspect the result when feedback is uncertain.
No gesture fallback, unattended chain or send command is provided.

The debug fixture exercises the node resolver and dispatcher through
UiAutomation. On two physical phones separately check service activation,
panel alignment with the keyboard up, rotation, Back, conflicting windows,
Stop before confirmation and switching apps. Verify no action on cancellation.
The animated Android pointer belongs to A03.

## A03 local pointer

Cycle حركة المؤشر before opening a target. Normal, fast and reduced motion
are session choices. Disabled system animations force reduced motion in the
service. The cyan outline and pointer draw in a non-touchable accessibility
overlay. Review stays separate. Stop during travel, at arrival and before
confirmation. No visual event sends input. The original 30 s lifetime includes
travel and review. A covered center or ambiguous window cancels the step.
For a physical run on two phones, use dummy targets only. Repeat 30 journeys
per mode with RTL, zoom, keyboard, rotation, a new dialog, app switch, lock
and service removal. Check the actual tip and touch passthrough. The emulator
fixture measures View draw-to-receipt intervals including scheduling, not
overlay service performance. Intervals above 1.5 refresh periods count as late.

## A04 reviewed local commands

Development build 0.4.0-a04. Try افتح الملفات وبعدين انزل ثم اضغط بحث or
open Files then scroll down then back with a supported app or alias. Only
scrolling may precede another step. Up to three actions share the original
30 seconds and one app. Each needs fresh selection and confirmation. A matching
scroll event offers another review, never an automatic input. Stop and return
to chat to replace a pending plan. A correction before submission can replace
the last step or the full request. Draft text following = stays literal.
History is off by default. Opting in keeps 30 local request summaries with
action categories only. Turning it off clears them. No audio or draft content
is kept by this feature. Speech recognition still uses the system recognizer.
The 30 text fixtures and their punctuation variants do not test real noise.

### A05 internal trial

Use a disposable device profile with synthetic data. Build locally with the
same internal debug keystore for upgrades. Check app/build/outputs/apk/debug/app-debug.apk
against the SHA-256 from that build. Never distribute the CI debug key or APK.
Run CI on clean emulators only. API 30 runs the full launch suite. API 35
runs the compatibility and pointer suites offline. Neither enables accessibility.

Record one row per manufacturer on two physical devices. Record API, build,
refresh rate, battery % and thermal status before and after 15 minutes of
the same workload at fixed brightness. Use the local فحص panel. No names,
IDs, transcripts, screenshots or headset addresses. Repeat 30 flights per mode.
During separate trials lock during review, remove wired and Bluetooth headsets
during dictation, disconnect data and Wi-Fi, interrupt service, revoke access
in Settings, deny the external recognizer its mic permission and restart.
Check that pending actions never resume, text stays available offline and no
voice result auto-runs. Record stop-to-disappearance and visible frame times.
Restore test settings manually. Review distribution policy before release.

| Device | API / build | Battery / heat | Motion / stop | Lock / service / permissions | Audio / offline |
|---|---|---|---|---|---|
| Vendor 1 | pending | pending | pending | pending | pending |
| Vendor 2 | pending | pending | pending | pending | pending |
