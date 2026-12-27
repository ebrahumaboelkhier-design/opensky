# Opensky roadmap

## Office fork · fast interaction

Branch `feature/fast-interaction` through F04 R10E and Android A05, compared with
`main` at `987c88b`. The sections below this branch plan track upstream.
Use [PRODUCT.md](PRODUCT.md) for switches and behavior and
[SECURITY.md](SECURITY.md) for data handling. These features are opt-in.

### Implemented and tested in code

| Stage | What works in the branch | Limits to keep visible |
| --- | --- | --- |
| P01–P03 | Local checkpoints, workspaces, chats, history and destination-specific context | Enable workspace memory explicitly. Test migration and real OS storage before distribution. |
| Fast voice and F02 | Overlap speech preparation, compare active frames and preview local Omni | Preview needs a compatible local endpoint. Measure screen cost and end-to-end latency separately. |
| F03 | Recognize stable Arabic and English prefixes, stop or correct the remainder | Local Whisper, up to three early actions, Chrome, Calculator or scrolling. Completed input cannot be undone. |
| F04 through R3 | Concurrent reads, serialized input, checkpoints, read-only task review and capture generations | Four workers, 32 outstanding jobs. No automatic replay of uncertain actions. |
| R4–R6 | Hands-free sessions, custom wake name, interruption, headset and transport recovery, one profile skill | Device accuracy, power, echo and reconnection need live checks. |
| R7 | Workspace skills, confirmed-step resume, linked search and optional local embeddings | One to eight supported steps. Dense retrieval still scans the workspace. |
| R8 | Knowledge map, consent-based recall, incremental word index, verified demos and recovery drafts | Up to three eligible excerpts per request. Check pinned cards and destination changes. Demos execute real guarded steps. |

Linux Node 24 baseline at `aa5de04`: 1,873 passed, 0 failed, 8 platform
skips (6 Windows, 2 macOS). Prettier passed. Run `node --test` again after
each fix. These results cover neither installed packages nor live devices.

Three alternating runs of [bench-vault.js](scripts/bench-vault.js) on R7
and R8 with identical synthetic data (10,000 Arabic events, mock keystore)
gave median first searches of 490.16 and 467.94 ms. The median of the
three warm-search medians fell from 110.33 to 0.12 ms. Keep cold start,
memory and real keystore costs separate from repeated word searches.

### F04 R10E and Android A05

- [x] Isolate Office paths, Linux login, package metadata and update policy.
- [x] Add APK signature checks, local diagnostics, lock and late voice tests.
- [ ] Validate installed upgrade and rollback on physical systems, including
  Windows and macOS, with separate signing and distribution review.
- [ ] Complete both manufacturer rows in android/README.md before B01.
  A separate isolated receiver is also required. F05 remains separate.

### F04 R10D and Android A04

- [x] Retain a bounded prefix during overflow. Compare cold and repeated
  searches, source IDs, CPU and process memory on the same datasets.
- [x] Check locked reads, deleted sources, sharing revocation and provider
  boundaries with generated histories. Keep field migration tests separate.
- [x] Review local compound commands and corrections, opt into short action
  summaries, and measure pointer frame intervals again.
- [ ] Check physical lock and migration on supported desktop systems and
  recognition of 30 mixed sentences in quiet and noise on two phones.
- R10E and A05 follow this milestone.
  Pairing still requires A05 and an isolated desktop receiver.

### F04 R10C and Android A03 · pending physical checks

- [x] Test accented names, stale recovery, device changes, echo, late
  recognition and lock. Add a synthetic benchmark and an opt-in event trace.
- [x] Draw a touch-through local pointer, bind review to one journey and
  check deadline, identity and visibility before dispatch.
- [ ] Measure cases 16–25 on actual microphones. Include TV and acoustic
  echo, locks, a Bluetooth disconnect, noise and a provider interruption.
- [ ] Repeat 30 transitions per speed on each of two phones. Verify touch,
  zoom, RTL, keyboard, system bars, cancellation and frame timing.
- R10D memory migration and A04 local commands follow this milestone.
  Track evidence in the [unified plan](docs/office/OpenSky_Unified_Plan_AR.md).

### F04 R10B and Android A02 · device acceptance pending

- [x] Opt-in desktop motion, reduced motion, cancellation and target checks.
  [Reproduce renderer checks](PRODUCT.md#f04-r10b-and-android-a02).
- [x] Single-step phone controls with explicit preview and confirmation.
  [Run the debug fixture and device checks](android/README.md).
- [ ] Repeat cases 01–15 on Windows and macOS, including physical takeover,
  capture exclusion and mixed scales. Keep the switch off by default.
- [ ] Check the service, overlay, keyboard and Back on two real phones.
  R10C and A03 add the simulated checks above. Pairing
  remains deferred until A05 and an isolated desktop receiver.

### F04 R10A and Android A01 · parallel development

Start with the [unified plan in Arabic](docs/office/OpenSky_Unified_Plan_AR.md).
Desktop testing and the native mobile client now proceed in parallel.
The Android client is phone-first. Pairing starts after local controls have
been validated. There is no remote control in A01.

- [x] Desktop test profile, update suppression, shared phrase checks and
  [50-case baseline inventory](docs/office/R10A-baseline.md).
- [x] A01 debug build with local chat and recognition drafts. Unit tests for
  duplicate names and missing apps. See [build notes](android/README.md).
- [ ] Physical device checks, actual speech quality and repeatable launch
  measurements. Track the next device checks in the unified plan.

### F04 R9 — stabilization

- [x] **Clipboard.** Three [regressions](test/paste.test.js) failed before
  the fix and passed after it. Recheck every saved format before each
  write. Abort on changed bytes, slow reads or Stop. See the remaining
  timing limitation in [PRODUCT.md](PRODUCT.md#f04-r9--clipboard-and-recall-regression-checks).
- [x] **Recall after restart.** Added two [tests](test/f04-r8.test.js) for
  revoked chat retrieval, card sharing and unavailable protected storage.
  Separately opened synthetic databases from P01 (`ac33646`) and R7
  (`970309f`) twice with a mock keystore. P01 Arabic history and checkpoint,
  R7 workspace, chat selection, note and skill ID survived.
- [x] **Branch CI.** [Fast interaction](.github/workflows/fast-interaction.yml)
  checks branch pushes on hosted Linux with read-only repository access.
  It runs the unit suite, chat and default desktop smoke checks and three
  synthetic benchmarks. Existing upstream native test restrictions remain.
- [x] **Browser approval.** The first hosted run exposed a TypeError on
  review display. The input counter snapshot shadowed the hands-free
  controller. Renamed the snapshot and retained the post-approval input check.

Local Linux Node 24 result: 1,878 passed, 0 failed, 8 platform skips.
Headless Electron chat smoke and F02 passed. The full desktop smoke timed
out locally without a display. The [hosted X11 run](https://github.com/ebrahumaboelkhier-design/opensky/actions/runs/52012861425)
passed all steps after the browser approval fix, including default desktop,
workspace chats and synthetic benchmarks.

Synthetic timings on this runner, not live assistant latency:

| Check | Observation |
| --- | --- |
| Two independent reads, 50 trials | Median 16.75 ms serial vs 8.49 ms parallel. Abort p95 1.70 ms. |
| 10,000 short Arabic events | 687.29 ms first search, 0.16 ms median warm. Peak process RSS about 86 MiB with mock storage. |
| 10,000 events with 33 terms each | Full-scan fallback returned the expected sources. 1,574.47 ms first search, 218.57 ms median of three warm queries. |

### Next work in priority order

1. [ ] **Live clipboard validation.** Exercise GNOME clipboard managers,
   large images, slow owners and a new copy at the instant of writing.
2. [ ] **Native CI coverage.** Review trusted runner and source checks
   before adapting Windows focus, Linux installer and dual-screen jobs.
3. [ ] **Verify R8 data and recovery on a packaged build.** Migrate a copy
   of P01 and R7 history, restart and check chat selection, skill links and
   drafts. Exercise unavailable OS key storage, workspace switches, revoked
   sharing, pinned cards, edits and deletion. Inspect mock outgoing requests
   for stale context. Interrupt a demo at each step and verify no duplicate
   input. Confirm users can distinguish removing a card from deleting its source.
4. [ ] **Qualify voice and desktop actions on each target OS.** Record Arabic
   and English wake misses, false wakes, echo, headset changes, lock/unlock,
   offline recovery and Stop latency. Check focus changes and multi-display
   input. Verify no replay after correction, cancellation or reconnect.
   Record OS, hardware, provider and flags with each result.
5. [ ] **Decide the distribution model before shipping.** For an independent
   build, assign distinct app identity, profile and installer, configure
   signing, update feed and support links. Test coexistence, backup, upgrade
   and rollback without touching the upstream profile. For an internal
   experiment, document the upstream feed and keep update checks off in
   test profiles. Preserve license and attribution in either case.
6. [ ] **Measure performance before adding infrastructure.** Run the F02,
   F04 and vault benchmarks with cold and warm profiles. Track p50/p95,
   RAM, CPU and idle power. Repeat the 300,000-term fallback and test dense search,
   deletion and restart with the real keystore. Compare an external index
   only if the measured workload justifies its cost.
7. [ ] **Reduce maintenance risk incrementally.** Add integration tests
   around voice, task and memory boundaries before extracting them from
   main.js. Track boolean via electron-builder and lodash.isequal via
   electron-updater. Retest installation and packaging after upgrades.

Mobile adapters, arbitrary desktop skill recording and an external vector
service remain outside the verified desktop scope. Revisit them separately.

**First, make everyday commands dependable.** You should be able to install Opensky, open an app, scroll a page, type in the intended window and stop the moment you take over. A missed command is frustrating. A command that reaches the wrong window can do harm. We fix that risk first.

Until 31 December 2026, we’re focusing on fixing bugs instead of adding new features. [Here’s why, and how you can help](ANNOUNCEMENT.md).

The [latest release](https://github.com/saadkamal/opensky/releases/latest) tells you what you can download. A change merged into `main` can still be waiting for a release. [Join the discussion about priorities](https://github.com/saadkamal/opensky/discussions/296) or read the [original roadmap conversation](https://github.com/saadkamal/opensky/issues/144).

## Now · 0.9.17 and reliability

[Opensky 0.9.17](https://github.com/saadkamal/opensky/releases/tag/v0.9.17) finishes more of what you ask for. A long request pauses so you can carry on, instead of ending as a failure, and an AI that asks for an impossible close-up can correct itself. A small AI on your own computer makes Opensky ask far less often before harmless clicks. “Stop” ends listening in more than 60 languages. On Macs, the first click in another window counts. On Windows 11 26H2, Opensky can see the screen again. On Linux, it finds the right screen on more computers with two monitors, and `opensky-cli` can type when you answer over SSH.

[Opensky 0.9.16](https://github.com/saadkamal/opensky/releases/tag/v0.9.16) shows Gemini Live a clear picture after every step, so it hits small buttons on the second and third click too. When Google loses an answer, Opensky asks again instead of saying “Done”. On Macs, a space you ask for no longer turns into a full stop.

[Opensky 0.9.15](https://github.com/saadkamal/opensky/releases/tag/v0.9.15) types every character on Linux, also those that aren’t on your keyboard, and ChatGPT works even if the Codex on your computer is too old for it. On Windows, you can now keep Opensky to one window, and your AI can pick entries in Settings by name. A key you enter is used even if another one is set on the computer.

[Opensky 0.9.14](https://github.com/saadkamal/opensky/releases/tag/v0.9.14) sends Google a sharper picture while you talk to Gemini Live, so a spoken request hits a small button more often.

[Opensky 0.9.13](https://github.com/saadkamal/opensky/releases/tag/v0.9.13) finishes more requests. ChatGPT and other AIs can plan several steps at once, correct a wrong app name, and no longer repeat the same step over and over. If you use Codex yourself, your own Codex tools and speed setting stay out of Opensky. Clicks arrive on GNOME, short requests are understood in the right language, and Opensky connects on networks that need a proxy. On Windows PCs with an ARM processor, speech and the private AI are two to three times faster.

[Opensky 0.9.12](https://github.com/saadkamal/opensky/releases/tag/v0.9.12) scrolls again on Macs with Apple silicon, and asks “Did that work?” far less often after a scroll, a click or typing. On Windows, one scroll no longer goes twice as far, line breaks arrive in browsers, and apps recognize shortcuts and Return. Downloads and connections work on slow or dropping internet connections and behind antivirus programs that check secure connections.

[Opensky 0.9.11](https://github.com/saadkamal/opensky/releases/tag/v0.9.11) keeps going when something on the screen changes while the AI is thinking, and clicks and types on pages that never stand still, such as a browser game or a page with a video. On Linux it types into a box that was already selected. A click on the microphone no longer gets lost, and “click three dots” does what it says.

[Opensky 0.9.10](https://github.com/saadkamal/opensky/releases/tag/v0.9.10) works on the screen you’re using when you have several (Mac, Windows and X11), and a fan or a hum no longer keeps a spoken request from ending. Moving the mouse on Linux doesn’t stop your request any more. On Windows, Opensky reads buttons with its own signed program instead of PowerShell, which some antivirus programs stop. Hyprland and GNOME pause far less often by mistake.

[Opensky 0.9.9](https://github.com/saadkamal/opensky/releases/tag/v0.9.9) checks whether a page scrolled in the requested direction and, when it can identify the field, whether typing changed it. You can limit typed requests to [one window](docs/commands.md#keep-other-windows-private), [learn a workflow](docs/commands.md#learn-a-workflow) and edit it before saving, or run **Check my computer** to see which controls are ready.

This release also fixes a repeated pause when you use two screens on Windows. On a local server, you can browse the model list before Opensky tests the one you choose. The Linux CLI now opens folders using the names and locations set by your desktop.

[Opensky 0.9.8](https://github.com/saadkamal/opensky/releases/tag/v0.9.8) understands “Stop” and “Stop listening” as standalone requests when Whisper transcribes your voice locally. It waits briefly for a newly selected tab to display its document. This release also fixes missed arrow keys and focus changes on Windows, a GNOME AppImage startup failure and Mac setup instructions when every shortcut is taken.

[Opensky 0.9.7](https://github.com/saadkamal/opensky/releases/tag/v0.9.7) can check which tab is selected before a saved workflow clicks **Next**. A model needs a fresh screen before a second click and can request a close-up of small controls on supported connections. You can also [work in a separate browser window](docs/browser.md). Our [desktop checks](docs/desktop-benchmarks.md) now score what the test app received and where it finished.

[Opensky 0.9.6](https://github.com/saadkamal/opensky/releases/tag/v0.9.6) checks for duplicate control names beyond the first group of buttons. Where an app reports a checkbox or tab’s state, Opensky checks the result of a click before continuing. It also checks which app came forward after a supported Mac or Windows launch.

[Opensky 0.9.5](https://github.com/saadkamal/opensky/releases/tag/v0.9.5) gives you more time to finish speaking and keeps Stop within reach while Opensky turns speech into text. You can skip practice with the keyboard and cancel or resume a local model download.

[Opensky 0.9.4](https://github.com/saadkamal/opensky/releases/tag/v0.9.4) restores the Mac Dock icon and lets you choose a display on Mac and Windows. You can keep typing in one app while Opensky checks a visible button in another. This release also fixes interruptions, setup and update checks.

[Opensky 0.9.3](https://github.com/saadkamal/opensky/releases/tag/v0.9.3) repairs ChatGPT setup, catches refused keys, and fixes missed shortcuts and stuck update checks. It also addresses false pauses on Windows and the sharing check on GNOME.

[Opensky 0.9.2](https://github.com/saadkamal/opensky/releases/tag/v0.9.2) pauses by mistake far less often, mostly on Windows, and keeps typing out of the wrong window.

[Opensky 0.9.1](https://github.com/saadkamal/opensky/releases/tag/v0.9.1) has its own pointer on Mac and Windows, so you can keep using your mouse. It asks less often and keeps itself up to date.

[Opensky 0.9.0](https://github.com/saadkamal/opensky/releases/tag/v0.9.0) has a new look and a new setup on macOS, Windows and Linux. On Mac and Windows you can speak right after installing it, and you can keep the AI on your own computer. Opensky walks you through each permission and asks for approval when a mistake would cost something. See [every screen](design/SCREENS.md), [each step](design/FLOWS.md) and [the rules behind them](DESIGN.md).

We still need a Windows 11 result with Smart App Control enabled. The issues below track what we’re checking next.

| Priority | What a good result looks like |
| --- | --- |
| Windows launch [#110](https://github.com/saadkamal/opensky/issues/110) · [#157](https://github.com/saadkamal/opensky/issues/157) | Both Setup and the ZIP launch on Windows 11 with Smart App Control on. Keep protection enabled. Report the build and which package you tried. |
| Input and interruption [#79](https://github.com/saadkamal/opensky/issues/79) · [#106](https://github.com/saadkamal/opensky/issues/106) · [#175](https://github.com/saadkamal/opensky/issues/175) | Compare approving by mouse with the keyboard shortcut. Each should allow just one action. A change of target or user takeover cancels input. Try a blank document with sample text and tell us your display scale and input method. |
| Capture and Stop [#134](https://github.com/saadkamal/opensky/issues/134) | A failed capture releases its stream. A fresh request can recover, and Stop ends sharing even if a request is still opening. A simulated failure test is particularly useful. |
| Local voice [#161](https://github.com/saadkamal/opensky/issues/161) | On a sample page, compare typed and spoken `scroll down`. Tell us whether Whisper was ready, the last status shown and whether Stop ended listening. |

## Next · Close the gaps

- **App launching.** Confirm that [opening Chrome](https://github.com/saadkamal/opensky/issues/28) works on both system and per-user Windows installs with Chrome off PATH. Check the missing-app message too.
- **Linux.** Verify that sharing ends on Stop on [GNOME Wayland](https://github.com/saadkamal/opensky/issues/55). Check the [four experimental commands](docs/linux.md#niri-and-sway) on one display on [niri or Sway](https://github.com/saadkamal/opensky/issues/85).
- **Regression tests.** In [#149](https://github.com/saadkamal/opensky/issues/149), show that replaying a workflow after a manual page change cannot click Next twice. In [#45](https://github.com/saadkamal/opensky/issues/45), start with a simulated desktop that changes focus during approval.

## In progress · A simpler Opensky

- **Linux.** Include speech in the download, as on Mac and Windows. Today it needs [Whisper set up separately](docs/local.md#add-voice-with-whisper).
- **What’s left of the new design.** [What’s built so far](DESIGN.md#whats-built) lists the parts still to come.

## Later · Larger changes

We’ll revisit new providers, wider platform support and longer automation plans once the affected commands have repeatable tests and someone can maintain them. Proposals that expand access need a clear consent model, a way to stop safely and a failure test. A timer expiring is never consent.

## How to help this week

Native speakers can [review a translated guide](https://github.com/saadkamal/opensky/discussions/176). Even one clearer sentence about permissions or how to stop sharing helps.

Pick one case above. A single result, including a success, helps. Reply on the linked issue with the download version or source commit, OS, steps and outcome. Use sample data. [Report vulnerabilities privately](SECURITY.md). If you want to write a fix, [check for work in progress](CONTRIBUTING.md) first.

The [maintainer](GOVERNANCE.md) updates this page when priorities change. Each issue or pull request records what was tested, who contributed and what still needs testing. Check the [release notes](https://github.com/saadkamal/opensky/releases) to see when a merged fix reaches the app. Release dates depend on verification.
