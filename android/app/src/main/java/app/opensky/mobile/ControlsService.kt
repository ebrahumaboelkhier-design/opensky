package app.opensky.mobile

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.*
import android.view.*
import android.view.accessibility.AccessibilityEvent as Event
import android.view.accessibility.AccessibilityWindowInfo as Window
import android.widget.*

class ControlsService : AccessibilityService() {
    companion object { var current:ControlsService?=null
        private set
        private val epoch=androidx.compose.runtime.mutableLongStateOf(0L)
        val generationId get()=epoch.longValue
        private fun invalidateReview(){epoch.longValue++}
    }
    private val timer=Handler(Looper.getMainLooper())
    private val wm by lazy { getSystemService(WindowManager::class.java) }
    private val ticket=Ticket()
    private var request:Pair<String,Step>?=null
    private var remaining=emptyList<Step>()
    private var expectedWindow:Int?=null
    private var panel:View?=null
    private var border:SkyPointer?=null
    private val journey=Journey()
    private var flight=0L
    private var speed=Speed.NORMAL
    private fun active()=journey.live(SystemClock.elapsedRealtime()) && unlocked()
    private fun visible(key:Match):Boolean {
        val (l,t,r,b)=key.bounds
        val x=l+(r-l)/2
        val y=t+(b-t)/2
        val frame=Rect()
        val bar=panel ?: return false
        if(!bar.isAttachedToWindow) return false
        val pos=IntArray(2)
        bar.getLocationOnScreen(pos)
        if(y in pos[1] until pos[1]+bar.height) return false
        return windows.none {
            it.type!=Window.TYPE_APPLICATION && it.type!=Window.TYPE_ACCESSIBILITY_OVERLAY &&
                run { it.getBoundsInScreen(frame); frame.contains(x,y) }
        }
    }
    private fun valid(pkg:String,step:Step,target:Target):Boolean {
        val fresh=scan(pkg,step).singleOrNull() ?: return false
        return fresh.key==target.key && fresh.node==target.node && visible(fresh.key) && active()
    }
    private var selected:Target?=null
    private var pending:Target?=null
    private var generation=0
    private val screenOff=object:android.content.BroadcastReceiver(){
        override fun onReceive(context:android.content.Context,intent:android.content.Intent) {
            if(intent.action==android.content.Intent.ACTION_SCREEN_OFF) stop()
        }
    }
    override fun onCreate(){
        super.onCreate()
        registerReceiver(screenOff,android.content.IntentFilter(android.content.Intent.ACTION_SCREEN_OFF))
    }
    override fun onServiceConnected(){ invalidateReview(); current=this }
    override fun onUnbind(intent:android.content.Intent):Boolean {
        stop()
        if(current===this) {current=null;invalidateReview()}
        return super.onUnbind(intent)
    }
    override fun onInterrupt(){invalidateReview();stop()}
    override fun onDestroy(){ unregisterReceiver(screenOff);stop(); if(current===this) {current=null;invalidateReview()}; super.onDestroy() }
    override fun onConfigurationChanged(c:Configuration){super.onConfigurationChanged(c);stop()}
    private fun unlocked() = !getSystemService(KeyguardManager::class.java).isKeyguardLocked &&
        getSystemService(PowerManager::class.java).isInteractive
    fun stop() {
        generation++
        journey.cancel()
        border?.clearFlight()
        ticket.cancel()
        timer.removeCallbacksAndMessages(null)
        listOfNotNull(panel,border).forEach { runCatching { wm.removeViewImmediate(it) } }
        request=null; remaining=emptyList();expectedWindow=null;panel=null; border=null; selected=null; pending=null
    }
    private fun finish(message:String) {
        stop()
        Toast.makeText(this,message,Toast.LENGTH_SHORT).show()
    }
    fun arm(pkg:String,steps:List<Step>,mode:Speed):Boolean {
        stop()
        if(steps.isEmpty() || !allowedChain(steps))return false
        val step=steps.first()
        if (!unlocked() || pkg in setOf(packageName,"android","com.android.systemui","com.android.settings",
            "com.android.permissioncontroller","com.google.android.permissioncontroller",
            "com.android.packageinstaller","com.google.android.packageinstaller")) return false
        speed=if(android.animation.ValueAnimator.areAnimatorsEnabled()) mode else Speed.REDUCED
        journey.arm(SystemClock.elapsedRealtime())
        remaining=steps.drop(1)
        request=pkg to step
        val id=generation
        timer.postDelayed({ if(id==generation) stop() },30000)
        return true
    }
    private fun params(w:Int,h:Int,touch:Boolean) = WindowManager.LayoutParams(
        w,h,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or
            (if(touch) 0 else WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE),PixelFormat.TRANSLUCENT)
    private fun showPanel(pkg:String, step:Step) {
        val id=generation
        val row=LinearLayout(this).apply {
            setBackgroundColor(Color.rgb(16,27,54))
            layoutDirection=View.LAYOUT_DIRECTION_RTL
        }
        val action=Button(this).apply {
            text="تحديد · ${step.describe()}"
            setOnClickListener {
                if(id!=generation || pending!=null) return@setOnClickListener
                runCatching {
                    val found=scan(pkg,step)
                    val previous=selected
                    if(previous==null) {
                        val key=ticket.preview(found.map{it.key})
                        if(key==null) { finish("الهدف غير متاح أو غير محدد. لم يتم التنفيذ."); return@setOnClickListener }
                        selected=found.single()
                        val (l,t,r,b)=key.bounds
                        val target=found.single()
                        if(!visible(key) || !active()) { finish("الهدف محجوب أو انتهى الطلب");return@setOnClickListener }
                        isEnabled=false
                        text="جارٍ التحديد"
                        val mark=SkyPointer(this@ControlsService)
                        val token=journey.start(key)
                        flight=token
                        wm.addView(mark,params(-1,-1,false).apply {
                            gravity=Gravity.TOP or Gravity.LEFT
                            softInputMode=WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                        })
                        border=mark
                        val startedAt=SystemClock.elapsedRealtime()
                        val timeout=Runnable { if(id==generation && token==flight) stop() }
                        timer.postDelayed(timeout,1800)
                        mark.fly(Rect(l,t,r,b),speed,{ if(id==generation && token==flight) stop() }) { _,_ ->
                            if(id==generation && token==flight) {
                                timer.removeCallbacks(timeout)
                                if(SystemClock.elapsedRealtime()-startedAt<1800 && journey.arrive(token,key) && runCatching { valid(pkg,step,target) }.getOrDefault(false)) {
                                    text="تأكيد · ${step.describe()}"
                                    isEnabled=true
                                } else finish("الهدف اتغير. تم الإلغاء.")
                            }
                        }
                    } else {
                        isEnabled=false
                        if(!journey.take(flight,previous.key) || !ticket.take(found.map{it.key}) || found.single().node!=previous.node || !visible(previous.key) || !active()) {
                            finish("الهدف اتغير. تم الإلغاء."); return@setOnClickListener
                        }
                        val target=found.single()
                        pending=target
                        if(!target.dispatch({ active() && visible(target.key) }) { performGlobalAction(GLOBAL_ACTION_BACK) }) {
                            finish("تعذر التنفيذ. لن أعيد المحاولة."); return@setOnClickListener
                        }
                        timer.postDelayed({
                            if(generation==id) finish("لم أتأكد من النتيجة. راجع الشاشة.")
                        },1800)
                    }
                }.onFailure { finish("تعذر التحقق. راجع الشاشة.") }
            }
        }
        row.addView(action,LinearLayout.LayoutParams(0,-2,1f))
        row.addView(Button(this).apply { text="إيقاف"; setOnClickListener { if(generation==id) stop() } })
        wm.addView(row,params(-1,-2,true).apply { gravity=Gravity.TOP })
        panel=row
    }
    @Suppress("DEPRECATION")
    private fun scan(pkg:String,step:Step):List<Target> {
        if (!active()) return emptyList()
        val app=windows.filter { it.type==Window.TYPE_APPLICATION }.singleOrNull() ?: return emptyList()
        if(expectedWindow!=null && expectedWindow!=app.id)return emptyList()
        if(!app.isActive || !app.isFocused || app.parent!=null) return emptyList()
        val root=rootInActiveWindow ?: return emptyList()
        if(root.windowId!=app.id || root.packageName?.toString()!=pkg) return emptyList()
        return targets(root,pkg,wm.defaultDisplay.rotation,step)
    }
    override fun onAccessibilityEvent(event: Event) {
        val (pkg,step)=request ?: return
        if(!active()){stop();return}
        val sourcePkg=event.packageName?.toString()
        val sent=pending
        if(sent!=null) {
            val changed=event.eventType==Event.TYPE_WINDOW_STATE_CHANGED &&
                sourcePkg!=null && sourcePkg!=packageName && event.windowId!=sent.key.window
            val matched=sourcePkg==pkg && event.windowId==sent.key.window && when(step.action) {
                Action.UP,Action.DOWN -> event.eventType==Event.TYPE_VIEW_SCROLLED && event.source==sent.node
                Action.CLICK -> event.eventType==Event.TYPE_VIEW_CLICKED && event.source==sent.node
                Action.DRAFT -> event.eventType==Event.TYPE_VIEW_TEXT_CHANGED && event.source==sent.node &&
                    sent.node.refresh() && !sent.node.isPassword && sent.node.text?.toString()==step.draft
                Action.BACK -> false
            }
            if(matched && remaining.isNotEmpty()) {
                // Fresh UI and ticket for the next step. No action is sent
                // from this event. Keep the original expiry across reviews.
                if(!active() || !sent.node.refresh() || sent.node.windowId!=sent.key.window) {stop();return}
                expectedWindow=sent.key.window
                val next=remaining.first()
                remaining=remaining.drop(1)
                val id=++generation
                ticket.cancel()
                pending=null;selected=null
                timer.removeCallbacksAndMessages(null)
                border?.clearFlight()
                runCatching {
                    listOfNotNull(panel,border).forEach { wm.removeViewImmediate(it) }
                    panel=null;border=null
                    request=pkg to next
                    val left=journey.remainingMs(SystemClock.elapsedRealtime())
                    if(left<=0L || scan(pkg,next).size!=1){finish("راجع الشاشة. اتلغت الخطوات المتبقية.");return}
                    timer.postDelayed({if(generation==id)stop()},left)
                    showPanel(pkg,next)
                }.onFailure {stop()}
            } else if(matched) finish("تم رصد الاستجابة")
            else if(changed) finish("تغيّرت النافذة. راجع النتيجة.")
            return
        }
        if(event.eventType==Event.TYPE_WINDOWS_CHANGED && selected!=null) {
            // Adding our own overlay also changes the window list.
            if(!runCatching { valid(pkg,step,selected!!) }.getOrDefault(false)) stop()
            return
        }
        if(event.eventType!=Event.TYPE_WINDOW_STATE_CHANGED || sourcePkg==packageName) return
        if(panel!=null) {
            if(sourcePkg!=pkg || selected!=null || expectedWindow!=null) stop()
        } else if(sourcePkg==pkg) {
            runCatching { showPanel(pkg,step) }.onFailure { stop() }
        }
    }
}
