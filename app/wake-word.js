// No dynamic patterns or fuzzy matching. Preserve the command exactly as spoken.
const separator = /[\s،,.!?:؟]+/u;
const builtin =
  /^(?:hey\s+|يا\s+)?(?:open\s*sky|[اأآ]و?بن\s*سكا[يى])(?=$|[\s،,.!?:؟])[\s،,.!?:؟]*/iu;
function fold(s) {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u064b-\u065fـ]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .replace(/ى/gu, "ي");
}
function wakeName(value, stop) {
  const label = value.normalize("NFC").trim().replace(/ +/gu, " ");
  const key = fold(label);
  if (
    label.length > 36 ||
    !/^\p{L}[\p{M}\p{L}]*(?: \p{L}[\p{M}\p{L}]*){0,3}$/u.test(label) ||
    (key.match(/\p{L}/gu)?.length ?? 0) < 3 ||
    stop(key) ||
    /^(stop|cancel|wait|pause|standby|stop listening|go to sleep|cancel task|وقف|توقف|استني|انتظر|وضع الانتظار|ارجع لوضع الانتظار|اقفل المايك|الغي المهمة|الغاء المهمة|لا قصدي|no i mean)$/u.test(
      key,
    )
  )
    throw Error("Choose a distinct name of 3–36 letters, up to four words.");
  return label;
}
function prefix(line, label) {
  if (!label) return line.match(builtin)?.[0];
  const words = fold(label).split(" ");
  const chunks = line.split(separator);
  for (const start of [0, 1]) {
    if (start && !/^(hey|يا)$/iu.test(chunks[0])) break;
    if (
      !words.every((w, i) => chunks[start + i] && fold(chunks[start + i]) === w)
    )
      continue;
    let index = 0;
    for (let i = 0; i < start + words.length; i++) {
      index += chunks[i].length;
      index += line.slice(index).match(/^[\s،,.!?:؟]+/u)?.[0].length ?? 0;
    }
    return line.slice(0, index);
  }
}
// Reference for OS playback or a future Android speech output adapter.
// Bound retained text and never use a model reply as a control event.
class EchoGuard {
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  remember(reply) {
    this.reference = fold(reply.slice(0, 512))
      .split(separator)
      .filter(Boolean)
      .join(" ");
    this.until = this.now() + 3500;
  }
  matches(line) {
    if (!this.reference || this.now() >= this.until) {
      this.reference = "";
      return false;
    }
    const key = fold(line).split(separator).filter(Boolean).join(" ");
    return key && (" " + this.reference + " ").includes(" " + key + " ");
  }
}
module.exports = { wakeName, prefix, EchoGuard };
