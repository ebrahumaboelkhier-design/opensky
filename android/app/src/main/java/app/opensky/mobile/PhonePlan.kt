package app.opensky.mobile

// A plan never contains coordinates or grants. Only scrolling can precede
// another review. A navigation, draft or tap always ends the request.
data class PhonePlan(val app:Decision, val steps:List<Step>, val corrected:Boolean=false)
private val joiner=Regex("""\s+(?:ثم|وبعدين|بعدين|وبعد كده|وبعد كدا|بعد كده|بعد كدا|and then|then)\s+""", RegexOption.IGNORE_CASE)
private val correction=Regex("""\s+(?:لا[،,]?\s+قصدي|no[,]?\s+i mean)\s+""", RegexOption.IGNORE_CASE)
private val comma=Regex("""[،,]\s*""")
fun allowedChain(steps:List<Step>)=steps.size<=3 && steps.dropLast(1).all {
    it.action==Action.UP || it.action==Action.DOWN
}
private fun action(raw:String):Step? = when(normalized(raw)) {
    "انزل تحت","انزل شوية","انزل شويه","نزل تحت" -> Step(Action.DOWN)
    "اطلع فوق","اطلع شوية","اطلع شويه","طلع فوق" -> Step(Action.UP)
    "ارجع ورا","go back" -> Step(Action.BACK)
    else -> stepOf(raw.replaceFirst(Regex("""^(?:دوس على|اضغط على|دوس)\s+"""),"اضغط "))
}
fun Commands.plan(raw:String,apps:List<Entry>):PhonePlan? {
    if(raw.isBlank() || raw.length>320 || raw.any{it.isISOControl()})return null
    // Never interpret draft contents as a correction or a command.
    val head=raw.substringBefore('=')
    val suffix=raw.substring(head.length)
    val parts=correction.split(head.replace(comma," ").trim())
    if(parts.size>2)return null
    fun stop(s:String)=parse(s,emptyList()).status==Status.STOP
    val original=joiner.split(parts.first())
    if(original.any(::stop))return PhonePlan(Decision(Status.STOP),emptyList())
    val segments=if(parts.size==1) original else {
        val replacement=joiner.split(parts.last())
        if(replacement.any(::stop))return PhonePlan(Decision(Status.STOP),emptyList())
        when {
            parse(replacement.first(),apps).status!=Status.UNKNOWN -> replacement
            original.size>1 && replacement.size==1 && action(original.last())!=null -> original.dropLast(1)+replacement
            else -> return null
        }
    }
    if(segments.size !in 1..4 || (suffix.isNotEmpty() && segments.size==1))return null
    val decision=parse(segments.first(),apps)
    val steps=segments.drop(1).mapIndexed { i,token ->
        action(token+(if(i==segments.size-2)suffix else "")) ?: return null
    }
    if(!allowedChain(steps) || (suffix.isNotEmpty() && steps.lastOrNull()?.action!=Action.DRAFT))return null
    return PhonePlan(decision,steps,parts.size==2)
}

// Persist only a short, fixed-vocabulary request summary when opted in.
fun summary(steps:List<Step>)=listOf("طلب فتح تطبيق").plus(steps.map {
    when(it.action){
        Action.DOWN -> "نزول"
        Action.UP -> "صعود"
        Action.BACK -> "رجوع"
        Action.CLICK -> "ضغط"
        Action.DRAFT -> "مسودة"
    }
}).joinToString(" ← ")
