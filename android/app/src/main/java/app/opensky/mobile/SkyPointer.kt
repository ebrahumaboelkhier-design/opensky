package app.opensky.mobile

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Path
import android.graphics.Color
import android.os.SystemClock
import android.view.View
import kotlin.math.hypot

// Screen coordinates stay physical even on RTL layouts. The containing window
// never receives touches. A receipt only unlocks the separate review button.
class SkyPointer(context:Context): View(context) {
    private val d=resources.displayMetrics.density
    private val pen=Paint(Paint.ANTI_ALIAS_FLAG)
    private val arrow=Path().apply {
        moveTo(0f,0f);lineTo(4*d,22*d);lineTo(9*d,15*d)
        lineTo(19*d,14*d);close()
    }
    // Rasterize the three arrow layers once, retaining a transparent stroke margin.
    private val sprite=android.graphics.Bitmap.createBitmap(kotlin.math.ceil(25*d).toInt(),
        kotlin.math.ceil(30*d).toInt(),android.graphics.Bitmap.Config.ARGB_8888).also {
        val canvas=Canvas(it)
        canvas.translate(2*d,4*d)
        pen.color=0x55000000
        canvas.drawPath(arrow,pen)
        canvas.translate(0f,-2*d)
        pen.color=Color.rgb(41,176,255)
        canvas.drawPath(arrow,pen)
        pen.style=Paint.Style.STROKE
        pen.strokeJoin=Paint.Join.ROUND
        pen.strokeWidth=2*d
        pen.color=Color.WHITE
        canvas.drawPath(arrow,pen)
        pen.color=Color.rgb(52,199,255)
    }
    private val filter=Paint(Paint.FILTER_BITMAP_FLAG)
    private val screen=IntArray(2)
    private val bounds=RectF()
    private val tip=android.graphics.PointF()
    private var hasTip=false
    private val damage=Rect()
    // The arc bows at most 0.32 * 0.25 times the perpendicular distance.
    // Include both ends, the whole target and the mirrored arrow plus stroke.
    private fun clipFlight() {
        val padX=bendLimit(origin.y-end.y)+28*d
        val padY=bendLimit(origin.x-end.x)+28*d
        RectF(bounds).apply {
            union(origin.x,origin.y)
            inset(-padX,-padY)
            roundOut(damage)
        }
        damage.intersect(0,0,width,height)
        clipBounds=damage
    }
    private var origin=Point(0f,0f)
    private var end=origin
    private var serial=0L
    private var started=0L
    private var last=0L
    private var late=0
    private var duration=0
    var intervals=0
        private set
    var drawSpanNs=0L
        private set
    private var moving=false
    private var receipt:((Long,Int)->Unit)?=null
    private var box=Rect()
    private var speed=Speed.NORMAL
    private var initialized=false
    private var invalid:(()->Unit)?=null
    private var lateNs=25_000_000.0
    private var offsetX=0
    private var offsetY=0
    init { importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_NO; isClickable=false }
    fun clearFlight(){
        serial++;receipt=null;invalid=null;moving=false;clipBounds=null;invalidate()
    }
    override fun onDetachedFromWindow(){clearFlight();super.onDetachedFromWindow()}
    fun fly(rect:Rect,mode:Speed,failed:()->Unit,done:(Long,Int)->Unit) {
        clearFlight()
        box=Rect(rect);speed=mode;invalid=failed;receipt=done
        moving=true;initialized=false;last=0;late=0;intervals=0;drawSpanNs=0
        started=SystemClock.elapsedRealtimeNanos()
        lateNs=1_500_000_000.0/(display?.refreshRate?.takeIf { it>0 } ?: 60f)
        invalidate()
    }
    override fun onDraw(c:Canvas) {
        if(!moving) return
        val id=serial
        getLocationOnScreen(screen)
        val now=SystemClock.elapsedRealtimeNanos()
        if(!initialized) {
            offsetX=screen[0];offsetY=screen[1]
            bounds.set(box)
            bounds.offset(-offsetX.toFloat(),-offsetY.toFloat())
            end=Point(bounds.centerX(),bounds.centerY())
            if(!bounds.intersect(0f,0f,width.toFloat(),height.toFloat()) ||
                !bounds.contains(end.x,end.y)) {
                post { if(id==serial) invalid?.invoke() };return
            }
            origin=if(hasTip) Point(tip.x,tip.y) else Point((end.x+64*d).coerceAtMost(width-1f),(end.y+80*d).coerceAtMost(height-1f))
            duration=speed.ms(hypot(origin.x-end.x,origin.y-end.y)/d)
            initialized=true
            clipFlight()
        }
        if(offsetX!=screen[0] || offsetY!=screen[1]) {
            post { if(id==serial) invalid?.invoke() };return
        }
        val progress=if(duration==0) 1f else ((now-started)/1e6f/duration).coerceIn(0f,1f)
        if(last>0){intervals++;drawSpanNs+=now-last}
        if(last>0 && now-last>lateNs) late++
        last=now
        sampleArc(origin,end,progress){px,py ->
            tip.set(px.coerceIn(0f,width-1f),py.coerceIn(0f,height-1f))
        }
        val x=tip.x
        val y=tip.y
        hasTip=true
        c.drawRoundRect(bounds,6*d,6*d,pen)
        if(progress>=1f) c.drawCircle(x,y,10*d,pen)
        c.save()
        c.translate(x,y)
        c.scale(if(end.x>width-22*d) -1f else 1f,if(end.y>height-25*d) -1f else 1f)
        c.drawBitmap(sprite,-2*d,-2*d,filter)
        c.restore()
        if(progress<1f) invalidate()
        else if(receipt!=null) postOnAnimation {
            if(serial!=id || !isAttachedToWindow) return@postOnAnimation
            val callback=receipt
            receipt=null
            callback?.invoke((SystemClock.elapsedRealtimeNanos()-started)/1000000,late)
        }
    }
}
