package app.opensky.mobile

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.*
import android.view.*
import android.view.accessibility.AccessibilityEvent as Event
import android.view.accessibility.AccessibilityWindowInfo as Window
import android.widget.*

class ControlsService : AccessibilityService() {
    companion object { var current:ControlsService?=null
        private set }
    private val timer=Handler(Looper.getMainLooper())
    private val wm by lazy { getSystemService(WindowManager::class.java) }
    private val ticket=Ticket()
    private var request:Pair<String,Step>?=null
    private var panel:View?=null
    private var border:View?=null
    private var selected:Target?=null
    private var pending:Target?=null
    private var generation=0
    override fun onServiceConnected(){ current=this }
    override fun onInterrupt()=stop()
    override fun onDestroy(){ stop(); if(current===this) current=null; super.onDestroy() }
    override fun onConfigurationChanged(c:Configuration){super.onConfigurationChanged(c);stop()}
    private fun unlocked() = !getSystemService(KeyguardManager::class.java).isKeyguardLocked &&
        getSystemService(PowerManager::class.java).isInteractive
    fun stop() {
        generation++
        ticket.cancel()
        timer.removeCallbacksAndMessages(null)
        listOfNotNull(panel,border).forEach { runCatching { wm.removeViewImmediate(it) } }
        request=null; panel=null; border=null; selected=null; pending=null
    }
    private fun finish(message:String) {
        stop()
        Toast.makeText(this,message,Toast.LENGTH_SHORT).show()
    }
    fun arm(pkg:String,step:Step):Boolean {
        stop()
        if (!unlocked() || pkg in setOf(packageName,"android","com.android.systemui","com.android.settings",
            "com.android.permissioncontroller","com.google.android.permissioncontroller",
            "com.android.packageinstaller","com.google.android.packageinstaller")) return false
        request=pkg to step
        val id=generation
        timer.postDelayed({ if(id==generation) stop() },30000)
        return true
    }
    private fun params(w:Int,h:Int,touch:Boolean) = WindowManager.LayoutParams(
        w,h,WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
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
                        val mark=View(this@ControlsService).apply {
                            background=GradientDrawable().apply { setStroke(6,Color.CYAN) }
                        }
                        wm.addView(mark,params(r-l,b-t,false).apply {
                            gravity=Gravity.TOP or Gravity.LEFT
                            flags=flags or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                            x=l; y=t
                        })
                        border=mark
                        text="تأكيد · ${step.describe()}"
                    } else {
                        isEnabled=false
                        if(!ticket.take(found.map{it.key}) || found.single().node!=previous.node) {
                            finish("الهدف اتغير. تم الإلغاء."); return@setOnClickListener
                        }
                        val target=found.single()
                        pending=target
                        if(!target.dispatch { performGlobalAction(GLOBAL_ACTION_BACK) }) {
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
        if (!unlocked()) return emptyList()
        val app=windows.filter { it.type==Window.TYPE_APPLICATION }.singleOrNull() ?: return emptyList()
        if(!app.isActive || !app.isFocused || app.parent!=null) return emptyList()
        val root=rootInActiveWindow ?: return emptyList()
        if(root.windowId!=app.id || root.packageName?.toString()!=pkg) return emptyList()
        return targets(root,pkg,wm.defaultDisplay.rotation,step)
    }
    override fun onAccessibilityEvent(event: Event) {
        val (pkg,step)=request ?: return
        if(!unlocked()){stop();return}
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
            if(matched) finish("تم رصد الاستجابة")
            else if(changed) finish("تغيّرت النافذة. راجع النتيجة.")
            return
        }
        if(event.eventType!=Event.TYPE_WINDOW_STATE_CHANGED || sourcePkg==packageName) return
        if(panel!=null) {
            if(sourcePkg!=pkg || selected!=null) stop()
        } else if(sourcePkg==pkg) {
            runCatching { showPanel(pkg,step) }.onFailure { stop() }
        }
    }
}
