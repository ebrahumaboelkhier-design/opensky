package app.opensky.mobile

import org.junit.Test
import org.junit.Assert.*

class PlanTest {
    private val commands=Commands(requireNotNull(javaClass.getResourceAsStream("/commands.tsv")).bufferedReader().use { it.readLines() })
    private val apps=listOf(Entry("a","Files","الملفات"),Entry("b","Notes","الملاحظات"),Entry("c","Chrome","كروم"))
    @Test fun thirtyRequests() {
        val inputs=listOf("افتح الملفات","شغل Files","افتحلي الملاحظات","open Notes","افتح Chrome","شغل كروم")
        val cases=listOf(
            " وبعدين انزل تحت" to listOf(Action.DOWN),
            " ثم اطلع فوق ثم دوس على بحث" to listOf(Action.UP,Action.CLICK),
            " then scroll down and then back" to listOf(Action.DOWN,Action.BACK),
            " بعد كده انزل لا قصدي اطلع" to listOf(Action.UP),
            " وبعدين انزل وبعدين اطلع ثم اكتب عنوان = Test" to listOf(Action.DOWN,Action.UP,Action.DRAFT))
        for(noise in listOf(false,true)){
            var appHits=0
            var stepHits=0
            for((i,name) in inputs.withIndex())for((tail,expected) in cases){
                val text=if(noise) "  "+name.replace("افتح","إِفتح")+"، "+tail+"  " else name+tail
                val p=commands.plan(text,apps) ?: error("Rejected fixture $i")
                if(p.app.matches.singleOrNull()?.id==apps[i/2].id)appHits++
                if(p.steps.map{it.action}==expected)stepHits++
            }
            println("A04 textVariation=$noise app=$appHits/30 actions=$stepHits/30")
            assertEquals(30,appHits)
            assertEquals(30,stepHits)
        }
    }
    @Test fun correctionsAndLimits(){
        fun read(s:String)=commands.plan(s,apps)
        assertEquals("b",read("open Files، لا قصدي افتح الملاحظات")!!.app.matches.single().id)
        assertEquals(Status.STOP,read("افتح Files ثم وقف ثم انزل")!!.app.status)
        assertEquals(Status.STOP,read("وقف لا قصدي افتح كروم")!!.app.status)
        assertEquals(Status.CHOOSE,commands.plan("open Files",apps+Entry("d","Files"))!!.app.status)
        for(s in listOf("then tap delete","ثم اضغط بحث ثم ارجع","ثم انزل ثم انزل ثم انزل ثم انزل","ثم ارجع ثم انزل","ثم اكتب عنوان =","ثم ادفع","ثم افتح كروم","ثم انزل ثم افتح الملاحظات"))
            assertNull(read("open Files $s"))
        val plan=read("open Notes then draft title = Test, لا قصدي افتح كروم")!!
        assertEquals("Test, لا قصدي افتح كروم",plan.steps.single().draft)
        assertFalse(summary(plan.steps).contains("Test"))
        assertFalse(summary(plan.steps).contains("كروم"))
        assertNull(read("open Files"+"x".repeat(320)))
        val g=Journey()
        g.arm(12)
        assertEquals(1L,g.remainingMs(30011))
        assertEquals(0L,g.remainingMs(30012))
        g.cancel()
        assertEquals(0L,g.remainingMs(13))
    }
}
