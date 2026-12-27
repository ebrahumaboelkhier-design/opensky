package app.opensky.mobile

import org.junit.Assert.*
import org.junit.Test

class VoiceRequestTest {
    @Test fun discardLateLockedRepeatedAndRestoredResults(){
        val request=VoiceRequest()
        assertFalse(request.finish(true))
        assertTrue(request.begin())
        request.interrupt()
        assertFalse(request.begin())
        assertFalse(request.finish(true))
        assertTrue(request.begin())
        assertFalse(request.finish(false))
        assertTrue(request.begin())
        assertTrue(request.finish(true))
        assertFalse(request.finish(true))
    }
}
