package app.opensky.mobile

import org.junit.Assert.*
import org.junit.Test

class MotionTest {
    private val key=Match("example",7,0,"0/1","button",listOf(10,20,100,90),Step(Action.CLICK,"بحث"))
    @Test fun arcStaysInsideDamageBounds(){
        val points=listOf(Point(0f,0f),Point(1080f,0f),Point(0f,2400f),Point(1080f,2400f),Point(300f,580f))
        for(a in points) for(b in points) for(i in 0..100){
            val xPad=bendLimit(a.y-b.y)+.001f
            val yPad=bendLimit(a.x-b.x)+.001f
            val p=arc(a,b,i/100f)
            assertTrue(p.x>=minOf(a.x,b.x)-xPad && p.x<=maxOf(a.x,b.x)+xPad)
            assertTrue(p.y>=minOf(a.y,b.y)-yPad && p.y<=maxOf(a.y,b.y)+yPad)
        }
    }
    @Test fun cancelAndRetarget() {
        val gate=Journey()
        val first=gate.start(key)
        gate.cancel()
        assertFalse(gate.arrive(first,key))
        val late=gate.start(key)
        assertTrue(gate.arrive(late,key))
        gate.cancel()
        assertFalse(gate.take(late,key))
        val second=gate.start(key)
        val third=gate.start(key.copy(window=9))
        assertFalse(gate.arrive(second,key))
        assertFalse(gate.arrive(third,key))
        assertTrue(gate.arrive(third,key.copy(window=9)))
        assertFalse(gate.arrive(third,key.copy(window=9)))
        assertFalse(gate.take(third,key))
        assertFalse(gate.take(third,key.copy(window=9)))
    }
    @Test fun deadlineAndGeometry() {
        val gate=Journey()
        gate.arm(100)
        assertTrue(gate.live(30099))
        assertFalse(gate.live(30100))
        assertFalse(gate.live(90))
        gate.cancel()
        assertFalse(gate.live(200))
        val from=Point(90f,40f)
        val to=Point(9f,70f)
        val mid=arc(from,to,.5f)
        assertEquals(mid,arc(mid,to,0f))
        assertEquals(to,arc(from,to,1f))
        assertTrue(Speed.FAST.ms(100f)<Speed.NORMAL.ms(100f))
        assertEquals(0,Speed.REDUCED.ms(100f))
        assertEquals(0,Speed.NORMAL.ms(0f))
        val id=gate.start(key)
        assertFalse(gate.take(id,key))
        assertFalse(gate.arrive(id,key))
        val next=gate.start(key)
        assertTrue(gate.arrive(next,key))
        assertFalse(gate.take(id,key))
        assertTrue(gate.take(next,key))
        assertFalse(gate.take(next,key))
    }
}
