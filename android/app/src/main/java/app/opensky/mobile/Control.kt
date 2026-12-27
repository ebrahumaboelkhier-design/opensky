package app.opensky.mobile

enum class Action { CLICK, DOWN, UP, BACK, DRAFT }
data class Step(val action: Action, val label: String = "", val draft: String = "") {
    fun describe() = when(action) {
        Action.CLICK -> "اضغط $label"
        Action.DOWN -> "انزل"
        Action.UP -> "اطلع"
        Action.BACK -> "ارجع"
        Action.DRAFT -> "مسودة في $label"
    }
}

// Only explicit, single-step requests. Preserve the draft exactly as typed.
fun stepOf(raw: String): Step? {
    val label = normalized(raw)
    return when (label) {
        "انزل", "scroll down" -> Step(Action.DOWN)
        "اطلع", "scroll up" -> Step(Action.UP)
        "ارجع", "back" -> Step(Action.BACK)
        else -> {
            val name = label.substringAfter(' ', "")
            when {
                label.substringBefore(' ') in setOf("اضغط","tap") &&
                    name in setOf("بحث","search","المزيد","more","التفاصيل","details","عرض","view","الصفحة الرئيسية","home","القائمة","menu") ->
                        Step(Action.CLICK, name)
                label.substringBefore(' ') in setOf("اكتب","draft") && '=' in raw -> {
                    val field = name.substringBefore('=').trim()
                    val content = raw.substringAfter('=').trim()
                    if (field in setOf("ملاحظة","note","عنوان","title","بحث","search") &&
                        content.length in 1..120 && content.none { it.isISOControl() })
                        Step(Action.DRAFT,field,content) else null
                }
                else -> null
            }
        }
    }
}

data class Match(val app:String, val window:Int, val rotation:Int, val path:String,
                 val id:String, val bounds:List<Int>, val step:Step)

// Main thread only. Take the ticket before calling the driver, including on failure.
class Ticket {
    private var expected:Match?=null
    fun preview(matches:List<Match>): Match? {
        expected=matches.singleOrNull()
        return expected
    }
    fun cancel(){ expected=null }
    fun take(current:List<Match>):Boolean {
        val previous=expected
        cancel()
        return previous!=null && previous==current.singleOrNull()
    }
}
