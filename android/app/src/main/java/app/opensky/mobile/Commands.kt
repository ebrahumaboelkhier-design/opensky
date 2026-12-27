package app.opensky.mobile

fun normalized(s: String) = s.lowercase().replace(Regex("[ً-ْـ]"), "")
    .replace(Regex("[أإآ]"), "ا").trim().trimEnd('.', '!', '؟', '?').trim()
    .replace(Regex("\\s+"), " ")

data class Entry(val id: String, val label: String, val alias: String = "")
enum class Status { STOP, UNKNOWN, MISSING, CHOOSE, OPEN }
data class Decision(val status: Status, val matches: List<Entry> = emptyList())

class Commands(lines: List<String>) {
    private val words = lines.filter { it.isNotBlank() }.associate {
        val cols = it.split('\t')
        cols.first() to cols.drop(1).map(::normalized)
    }
    fun parse(text: String, apps: List<Entry>): Decision {
        val s = normalized(text)
        if (s in words.getValue("stop")) return Decision(Status.STOP)
        val prefix = words.getValue("open").sortedByDescending { it.length }
            .firstOrNull { s.startsWith("$it ") } ?: return Decision(Status.UNKNOWN)
        val name = s.removePrefix("$prefix ")
        val synonyms = words.filterKeys { it != "open" && it != "stop" }.values
            .filter { name in it }.flatten() + name
        val found = apps.filter {
            normalized(it.label) in synonyms || normalized(it.alias) == name
        }.distinctBy { it.id }
        return Decision(when(found.size) {
            0 -> Status.MISSING
            1 -> Status.OPEN
            else -> Status.CHOOSE
        }, found)
    }
}
