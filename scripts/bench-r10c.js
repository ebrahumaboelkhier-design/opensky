// No microphone or provider. Clock spans recognized Stop to the local
// cancellation boundary of a fake driver, not ASR or physical input latency.
const { HandsFree, parse } = require("../app/hands-free");
const { VoiceSession } = require("../app/voice-session");
const { spokenStop } = require("../app/languages");
const { Room } = require("../app/speech");
const { metrics } = require("../app/voice-trace");
const assert = require("node:assert/strict");
const names = [
  "يا أُوبن سكاي",
  "يَا أوبِن سكاى",
  "يا OpenSky",
  "Hey Open Sky",
  "أوبن سكاي",
  "OpenSky",
];
let missed = 0;
for (let i = 0; i < 60; i++) {
  if (
    parse(names[i % names.length] + "، افتح Chrome", true, spokenStop)?.text !==
    "افتح Chrome"
  )
    missed++;
}
const room = new Room(10);
let falseWakes = 0,
  recognitions = 0;
const v = new HandsFree(
  {
    blocked: () => false,
    loud: (b) => room.loud(Buffer.from(b), true),
    recognize: async () => {
      recognitions++;
      return "";
    },
    indicate: () => falseWakes++,
    stopWord: spokenStop,
  },
  "wake",
);
const noise = Array.from(
  { length: 32 },
  (_, i) => new Int16Array(320).fill(i * 6).buffer,
);
for (let i = 0; i < 360000; i++) v.push(noise[i % noise.length]);
assert.equal(recognitions, 0);
v.close();
const times = [];
const { Guard } = require("../app/controls/guard");
const guard = new Guard({ access: { close() {} } });
const pcm = new ArrayBuffer(640);
const capture = new VoiceSession();
for (let i = 0; i < 330; i++) {
  const id = capture.begin();
  const before = guard.signal;
  capture.ready(id, 16000);
  let end;
  const h = new HandsFree(
    {
      stopWord: spokenStop,
      stop: () => {
        h.close();
        capture.stop();
        guard.reset(false, { keepWarm: false });
        end = performance.now();
      },
    },
    "continuous",
  );
  const start = performance.now();
  h.accept("وقف");
  assert.equal(before.aborted, true);
  assert.ok(!capture.accept(id, "mic", pcm));
  if (i >= 30) times.push(end - start);
}
console.log(
  "R10C metrics",
  JSON.stringify({
    synthetic: true,
    samples: times.length,
    hours: 2,
    attempts: 60,
    missed,
    falseWakes,
    ...metrics(times, missed, 60, falseWakes, 2),
  }),
);
