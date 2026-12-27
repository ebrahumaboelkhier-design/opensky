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
import android.widget.FrameLayout
import kotlin.math.hypot

// Screen coordinates stay physical even on RTL layouts. The containing window
// never receives touches. A receipt only unlocks the separate review button.
class SkyPointer(context:Context): FrameLayout(context) {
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
    private var startMs=0L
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
    private val radius=kotlin.math.ceil(28*d).toInt()
    private var arrived=false
    // Keep the stationary outline in the parent display list. Only the small
    // cursor layer moves. Count actual draws, never scheduled callbacks.
    private val cursor=object:View(context){
        override fun onDraw(c:Canvas){ drawCursor(c) }
    }
    private val frames=android.view.Choreographer.getInstance()
    private val advance=android.view.Choreographer.FrameCallback { frameNs ->
        if(moving && initialized) position(frameNs/1_000_000L)
    }
    init {
        setWillNotDraw(false)
        importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        isClickable=false
        addView(cursor,LayoutParams(radius*2,radius*2,android.view.Gravity.TOP or android.view.Gravity.LEFT))
    }
    fun clearFlight(){
        frames.removeFrameCallback(advance)
        serial++;receipt=null;invalid=null;moving=false;initialized=false
        cursor.invalidate()
        invalidate()
    }
    override fun onDetachedFromWindow(){clearFlight();super.onDetachedFromWindow()}
    fun fly(rect:Rect,mode:Speed,failed:()->Unit,done:(Long,Int)->Unit) {
        clearFlight()
        box=Rect(rect);speed=mode;invalid=failed;receipt=done
        moving=true;initialized=false;last=0;late=0;intervals=0;drawSpanNs=0
        startMs=SystemClock.uptimeMillis()
        started=SystemClock.elapsedRealtimeNanos()
        lateNs=1_500_000_000.0/(display?.refreshRate?.takeIf { it>0 } ?: 60f)
        invalidate()
    }
    override fun onDraw(c:Canvas) {
        if(!moving) return
        val id=serial
        getLocationOnScreen(screen)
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
        }
        c.drawRoundRect(bounds,6*d,6*d,pen)
        position(drawingTime)
    }
    private fun position(frameMs:Long) {
        val progress=if(duration==0) 1f else ((frameMs-startMs).toFloat()/duration).coerceIn(0f,1f)
        val p=arc(origin,end,progress)
        tip.set(p.x.coerceIn(0f,width-1f),p.y.coerceIn(0f,height-1f))
        hasTip=true
        cursor.x=tip.x-radius
        cursor.y=tip.y-radius
        arrived=progress>=1f
        cursor.invalidate()
    }
    private fun drawCursor(c:Canvas) {
        if(!moving || !initialized) return
        val id=serial
        getLocationOnScreen(screen)
        val now=SystemClock.elapsedRealtimeNanos()
        if(offsetX!=screen[0] || offsetY!=screen[1]) {
            post { if(id==serial) invalid?.invoke() };return
        }
        if(last>0){intervals++;drawSpanNs+=now-last}
        if(last>0 && now-last>lateNs) late++
        last=now
        c.save()
        c.translate(radius.toFloat(),radius.toFloat())
        if(arrived) c.drawCircle(0f,0f,10*d,pen)
        c.scale(if(end.x>width-22*d) -1f else 1f,if(end.y>height-25*d) -1f else 1f)
        c.drawBitmap(sprite,-2*d,-2*d,filter)
        c.restore()
        frames.removeFrameCallback(advance)
        if(!arrived) frames.postFrameCallback(advance)
        else if(receipt!=null) postOnAnimation {
            if(serial!=id || !isAttachedToWindow) return@postOnAnimation
            val callback=receipt
            receipt=null
            callback?.invoke((SystemClock.elapsedRealtimeNanos()-started)/1000000,late)
        }
    }
}
