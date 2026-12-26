// These are complete phrases, never prefixes or fuzzy matches.
const { LocalCommands } = require("./commands");
class FastCommands extends LocalCommands {
  peek(input, language = "auto") {
    if (language === "auto" || language === "ar") {
      const phrase = input
        .trim()
        .replace(/[.!،。]+$/u, "")
        .replace(/[\u064b-\u0652]/gu, "")
        .replace(/\s+/g, " ");
      const match =
        /^(?:[اإ]نزل تحت|[اإ]نزل شوية|[اإ]طلع فوق|[اإ]طلع شوية)$/u.exec(phrase);
      if (match) {
        const size = phrase.endsWith("شوية") ? 200 : 600;
        return { action: "scroll", dy: phrase.includes("طلع") ? -size : size };
      }
    }
    return super.peek(input, language);
  }
}
function question(text) {
  if (!text || text.length > 120) return false;
  const s = text
    .trim()
    .toLowerCase()
    .replace(/[?؟.!]+$/u, "");
  return (
    /^(?:what(?:'s| is) (?:this|on (?:my |the )?screen)|what does this (?:mean|say)|describe (?:this|the screen)|(?:إيه|ايه|ما هو) (?:ده|دا|دي|هذا|اللي (?:على|في) الشاشة)|اشرح(?:لي| لي)? (?:ده|دا|دي))$/u.test(
      s,
    ) && !/[,،;:\n]/u.test(s)
  );
}
module.exports = { FastCommands, question };
