package app.opensky.mobile

enum class Speed(val title:String) {
    NORMAL("طبيعي"), FAST("سريع"), REDUCED("تقليل الحركة");
    fun ms(dp:Float):Int {
        if(dp<=0f || this==REDUCED) return 0
        val duration=(145f+dp*.27f).toInt().coerceAtMost(360)
        return if(this==FAST) duration*2/3 else duration
    }
}

data class Point(val x:Float,val y:Float)
fun arc(a:Point,b:Point,progress:Float):Point = sampleArc(a,b,progress,::Point)
fun bendLimit(delta:Float)=kotlin.math.abs(delta)*.08f

inline fun <T> sampleArc(a:Point,b:Point,progress:Float,emit:(Float,Float)->T):T {
    if(progress<=0f) return emit(a.x,a.y)
    if(progress>=1f) return emit(b.x,b.y)
    val t=progress*progress*(3-2*progress)
    val bend=.32f*t*(1-t)
    val dx=b.x-a.x
    val dy=b.y-a.y
    return emit(a.x+dx*t-dy*bend,a.y+dy*t+dx*bend)
}

// All transitions are serialized on the service main thread.
class Journey {
    private var serial=0L
    private var since:Long?=null
    private var destination:Match?=null
    private var landed=false
    fun arm(now:Long){cancel();since=now}
    fun remainingMs(now:Long):Long=since?.let{if(now<it)0L else (30000L-(now-it)).coerceAtLeast(0L)} ?: 0L
    fun live(now:Long):Boolean = since?.let { now>=it && now-it<30000L } == true
    fun cancel(){since=null;destination=null;landed=false;serial++}
    fun start(target:Match):Long {
        destination=target
        landed=false
        return ++serial
    }
    fun arrive(id:Long,target:Match):Boolean {
        if(serial!=id || landed || target!=destination) return false
        landed=true
        return true
    }
    fun take(id:Long,target:Match):Boolean {
        if(serial!=id) return false
        val valid=landed && destination==target
        destination=null
        landed=false
        return valid
    }
}
