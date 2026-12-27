package app.opensky.mobile

import android.app.AlertDialog
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class ControlTest {
    @Test fun nativeTargets() {
        val inst=InstrumentationRegistry.getInstrumentation()
        val ui=inst.uiAutomation
        val pkg=inst.targetContext.packageName
        fun read(step:Step):List<Target>{
            ui.waitForIdle(200,5000)
            val root=ui.rootInActiveWindow ?: error("Missing fixture")
            return targets(root,pkg,0,step)
        }
        ActivityScenario.launch(ControlsFixture::class.java).use { scenario ->
            val click=Step(Action.CLICK,"search")
            val ticket=Ticket()
            val button=read(click).single()
            ticket.preview(listOf(button.key))
            ticket.cancel()
            assertFalse(ticket.take(read(click).map{it.key}))
            scenario.onActivity { assertEquals(0,it.clicks) }
            ticket.preview(listOf(button.key))
            assertTrue(ticket.take(read(click).map{it.key}))
            assertTrue(button.dispatch { false })
            assertFalse(ticket.take(listOf(button.key)))
            scenario.onActivity {assertEquals(1,it.clicks);it.field.requestFocus()}
            val draft=Step(Action.DRAFT,"note","ملاحظة تجريبية")
            val empty=read(draft).single()
            ticket.preview(listOf(empty.key))
            ticket.cancel()
            assertFalse(ticket.take(read(draft).map{it.key}))
            scenario.onActivity {assertTrue(it.field.text.isEmpty());it.field.setText("Manual")}
            ui.waitForIdle(200,5000)
            assertFalse(empty.dispatch { false })
            scenario.onActivity {assertEquals("Manual",it.field.text.toString());it.field.setText("")}
            assertTrue(read(draft).single().dispatch { false })
            assertTrue(read(draft).isEmpty())
            scenario.onActivity {assertEquals(draft.draft,it.field.text.toString())}
            assertTrue(read(Step(Action.DOWN)).single().dispatch { false })
            ui.waitForIdle(500,5000)
            scenario.onActivity {assertTrue(it.scroller.scrollY>0);it.body.addView(it.button(),0)}
            assertTrue(read(click).isEmpty())
            scenario.onActivity {it.body.removeViewAt(0)}
            assertEquals(1,read(click).size)
            scenario.onActivity { AlertDialog.Builder(it).setMessage("Dialog").show() }
            assertTrue(read(click).isEmpty())
            scenario.onActivity {assertEquals(1,it.clicks)}
        }
    }
}
