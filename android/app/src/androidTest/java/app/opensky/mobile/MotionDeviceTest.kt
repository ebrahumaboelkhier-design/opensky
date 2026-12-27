package app.opensky.mobile

import android.graphics.Rect
import android.util.Log
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class MotionDeviceTest {
    @Test fun flights() {
        ActivityScenario.launch(ControlsFixture::class.java).use { scenario ->
            lateinit var view:SkyPointer
            val baseline=mutableListOf<Long>()
            lateinit var outline:android.view.View
            val ready=CountDownLatch(1)
            scenario.onActivity { activity ->
                outline=android.view.View(activity).apply {
                    background=android.graphics.drawable.GradientDrawable().apply {
                        setStroke(6,android.graphics.Color.CYAN)
                    }
                }
                activity.setContentView(outline,android.view.ViewGroup.LayoutParams(30,30))
                outline.post { ready.countDown() }
            }
            assertTrue(ready.await(5,TimeUnit.SECONDS))
            // A02-style static outline, same fixture, next frame after draw.
            repeat(30) { i ->
                val drawn=CountDownLatch(1)
                scenario.onActivity {
                    val root=outline.parent as android.view.View
                    val start=SystemClock.elapsedRealtimeNanos()
                    val listener=object:android.view.ViewTreeObserver.OnDrawListener {
                        var sent=false
                        override fun onDraw(){
                            if(sent)return
                            sent=true
                            outline.postOnAnimation {
                                outline.viewTreeObserver.removeOnDrawListener(this)
                                baseline.add((SystemClock.elapsedRealtimeNanos()-start)/1000000)
                                drawn.countDown()
                            }
                        }
                    }
                    outline.viewTreeObserver.addOnDrawListener(listener)
                    outline.x=root.width*(if(i%2==0) .25f else .75f)-15
                    outline.y=root.height*(if(i%3==0) 1f else 2f)/3-15
                    outline.invalidate()
                }
                assertTrue(drawn.await(5,TimeUnit.SECONDS))
            }
            baseline.sort()
            Log.i("A03Stats","mode=OUTLINE n=30 p50Ms=${baseline[14]} p95Ms=${baseline[28]} maxMs=${baseline.last()}")
            val laidOut=CountDownLatch(1)
            scenario.onActivity { activity ->
                view=SkyPointer(activity)
                activity.setContentView(view)
                view.postOnAnimation { laidOut.countDown() }
            }
            assertTrue(laidOut.await(5,TimeUnit.SECONDS))
            val stale=AtomicInteger()
            val failed=AtomicInteger()
            fun target(index:Int):Rect {
                val at=IntArray(2)
                view.getLocationOnScreen(at)
                val x=at[0]+view.width*(if(index%2==0) 1 else 3)/4
                val y=at[1]+view.height*(if(index%3==0) 1 else 2)/3
                return Rect(x-15,y-15,x+15,y+15)
            }
            for(delay in listOf(0L,110L)) {
                val stopped=CountDownLatch(1)
                scenario.onActivity {
                    view.fly(target(if(delay==0L) 0 else 1),Speed.NORMAL,{failed.incrementAndGet()}) { _,_->stale.incrementAndGet() }
                    view.postDelayed({
                        val start=SystemClock.elapsedRealtimeNanos()
                        view.clearFlight()
                        Log.i("A03Stats","cancelDelay=$delay clearUs=${(SystemClock.elapsedRealtimeNanos()-start)/1000}")
                        stopped.countDown()
                    },delay)
                }
                assertTrue(stopped.await(5,TimeUnit.SECONDS))
                assertEquals("Unexpected receipt during cancel at $delay",0,stale.get())
                assertEquals("Target rejected at $delay",0,failed.get())
            }
            // ActivityScenario may wait for main-loop idle. Schedule the turn
            // from the same UI callback as departure, not after an idle wait.
            val redirected=CountDownLatch(1)
            scenario.onActivity {
                view.fly(target(0),Speed.NORMAL,{failed.incrementAndGet()}) { _,_->stale.incrementAndGet() }
                view.postDelayed({
                    view.fly(target(1),Speed.NORMAL,{failed.incrementAndGet();redirected.countDown()}) { _,_->redirected.countDown() }
                },65L)
            }
            assertTrue(redirected.await(5,TimeUnit.SECONDS))
            assertEquals("Superseded flight acknowledged",0,stale.get())
            assertEquals("Target rejected during redirect",0,failed.get())
            // Cancel a visual receipt already scheduled for the next frame.
            val cancelled=CountDownLatch(1)
            scenario.onActivity {
                val observer=object:android.view.ViewTreeObserver.OnDrawListener {
                    var once=false
                    override fun onDraw(){
                        if(once)return
                        once=true
                        view.postOnAnimation {
                            view.viewTreeObserver.removeOnDrawListener(this)
                            view.clearFlight()
                            cancelled.countDown()
                        }
                    }
                }
                view.viewTreeObserver.addOnDrawListener(observer)
                view.fly(target(1),Speed.REDUCED,{failed.incrementAndGet()}) { _,_->stale.incrementAndGet() }
            }
            assertTrue(cancelled.await(5,TimeUnit.SECONDS))
            for(mode in Speed.entries) {
                val samples=mutableListOf<Long>()
                var late=0
                var intervals=0
                var drawNs=0L
                repeat(30) { i ->
                    val done=CountDownLatch(1)
                    scenario.onActivity {
                        view.fly(target(i),mode,{failed.incrementAndGet();done.countDown()}) { ms,dropped ->
                            samples.add(ms);late+=dropped
                            intervals+=view.intervals;drawNs+=view.drawSpanNs
                            done.countDown()
                        }
                    }
                    assertTrue(done.await(5,TimeUnit.SECONDS))
                    assertEquals("Invalid target $mode $i",0,failed.get())
                }
                assertEquals(30,samples.size)
                samples.sort()
                Log.i("A03Stats","mode=$mode n=30 p50Ms=${samples[14]} p95Ms=${samples[28]} maxMs=${samples.last()} lateIntervals=$late intervals=$intervals drawNs=$drawNs")
            }
            assertEquals("Receipt after cancellation",0,stale.get())
        }
    }
}
