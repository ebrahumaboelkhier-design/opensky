package app.opensky.mobile
import org.junit.Assert.*
import org.junit.Test

class ControlPolicyTest {
    @Test fun explicitActionsOnly() {
        assertEquals(Action.CLICK,stepOf("اضغط بحث")?.action)
        assertEquals(Action.DOWN,stepOf("انزل")?.action)
        assertEquals(Action.UP,stepOf("scroll up")?.action)
        assertEquals(Action.BACK,stepOf("ارجع")?.action)
        assertEquals("Project A",stepOf("اكتب عنوان = Project A")?.draft)
        for(s in listOf("اضغط إرسال","tap pay","tap delete","draft password = secret","اكتب بحث = ","tap search then back"))
            assertNull(stepOf(s))
    }
    @Test fun rejectStaleOrRepeated() {
        val original=Match("pkg",1,0,"0/2","button",listOf(0,0,10,10),Step(Action.CLICK,"search"))
        val ticket=Ticket()
        for(change in listOf(original.copy(app="other"),original.copy(window=2),original.copy(rotation=1),
            original.copy(id="dialog"),original.copy(path="0/3"),original.copy(bounds=listOf(0,0,12,12)))) {
            ticket.preview(listOf(original))
            assertFalse(ticket.take(listOf(change)))
            assertFalse(ticket.take(listOf(original)))
        }
        assertNull(ticket.preview(listOf(original,original)))
        assertFalse(ticket.take(listOf(original)))
        ticket.preview(listOf(original))
        ticket.cancel()
        assertFalse(ticket.take(listOf(original)))
        ticket.preview(listOf(original))
        assertTrue(ticket.take(listOf(original)))
        assertFalse(ticket.take(listOf(original)))
    }
}
