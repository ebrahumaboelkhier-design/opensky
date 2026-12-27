package app.opensky.mobile

import android.content.Intent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.*
import org.junit.Assert.*
import org.junit.Test

class PhoneTest {
    @Suppress("DEPRECATION")
    @Test fun installedActivities() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val pm = ctx.packageManager
        val command = Commands(ctx.assets.open("commands.tsv").bufferedReader().use { it.readLines() })
        val entries = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0)
            .filter { it.activityInfo.exported && it.activityInfo.packageName != ctx.packageName }
            .distinctBy { it.activityInfo.packageName }.take(10).mapIndexed { i, r ->
                Entry(android.content.ComponentName(r.activityInfo.packageName,r.activityInfo.name).flattenToString(),
                    r.loadLabel(pm).toString(),"تجربة $i")
            }
        assertEquals(10,entries.size)
        for (entry in entries) {
            for (verb in listOf("افتح","شغل","open")) {
                val selected=command.parse("$verb ${entry.alias}",entries).matches.single()
                assertEquals(entry.id,selected.id)
                val component=android.content.ComponentName.unflattenFromString(selected.id)!!
                assertEquals(component,Intent.makeMainActivity(component).resolveActivity(pm))
                assertTrue(pm.getActivityInfo(component,0).exported)
            }
        }
    }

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
