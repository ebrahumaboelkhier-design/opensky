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
                    view.fly(target(0),Speed.NORMAL,{failed.incrementAndGet()}) { _,_->stale.incrementAndGet() }
                    view.postDelayed({
                        val start=SystemClock.elapsedRealtimeNanos()
                        view.clearFlight()
                        Log.i("A03Stats","cancelDelay=$delay clearUs=${(SystemClock.elapsedRealtimeNanos()-start)/1000}")
                        stopped.countDown()
                    },delay)
                }
                assertTrue(stopped.await(5,TimeUnit.SECONDS))
            }
            scenario.onActivity {
                view.fly(target(1),Speed.NORMAL,{failed.incrementAndGet()}) { _,_->stale.incrementAndGet() }
            }
            SystemClock.sleep(65)
            for(mode in Speed.entries) {
                val samples=mutableListOf<Long>()
                var late=0
                repeat(30) { i ->
                    val done=CountDownLatch(1)
                    scenario.onActivity {
                        view.fly(target(i),mode,{failed.incrementAndGet();done.countDown()}) { ms,dropped ->
                            samples.add(ms);late+=dropped;done.countDown()
                        }
                    }
                    assertTrue(done.await(5,TimeUnit.SECONDS))
                    assertEquals(0,failed.get())
                }
                assertEquals(30,samples.size)
                samples.sort()
                Log.i("A03Stats","mode=$mode n=30 p50Ms=${samples[14]} p95Ms=${samples[28]} maxMs=${samples.last()} lateIntervals=$late")
            }
            assertEquals(0,stale.get())
        }
    }
}
