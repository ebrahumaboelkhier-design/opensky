package app.opensky.mobile

import android.content.Intent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.*
import org.junit.Assert.*
import org.junit.Test

class PhoneTest {
    @Test fun phoneOnly() {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val ctx=instrumentation.targetContext
        val device=UiDevice.getInstance(instrumentation)
        fun send(text:String) {
            val field=device.wait(Until.findObject(By.clazz("android.widget.EditText")),10000L)
            assertNotNull(field)
            field!!.text=text
            device.waitForIdle()
            device.wait(Until.findObject(By.text("تنفيذ")),5000L)!!.click()
        }
        ctx.startActivity(Intent.makeMainActivity(android.content.ComponentName(ctx,MainActivity::class.java)))
        send("open missingA01")
        assertTrue(device.wait(Until.hasObject(By.textContains("مش لاقي")),5000L))
        send("افتح الإعدادات")
        assertTrue(device.wait(Until.hasObject(By.pkg("com.android.settings")),10000L))
    }
}
