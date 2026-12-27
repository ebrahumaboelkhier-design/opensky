package app.opensky.mobile

import android.content.Intent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.Rule
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule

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
        // Only the CI-created empty emulator may dispatch the 30 trial intents.
        val exercise = InstrumentationRegistry.getArguments().getString("emptyAvd") == "yes" &&
            android.os.Build.HARDWARE in setOf("ranchu","goldfish")
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        for ((index,entry) in entries.withIndex()) {
            for (verb in listOf("افتح","شغل","open")) {
                val selected=command.parse("$verb ${entry.alias}",entries).matches.single()
                assertEquals(entry.id,selected.id)
                val component=android.content.ComponentName.unflattenFromString(selected.id)!!
                assertEquals(component,Intent.makeMainActivity(component).resolveActivity(pm))
                assertTrue(pm.getActivityInfo(component,0).exported)
                if (exercise) {
                    val home = android.content.ComponentName(ctx,MainActivity::class.java)
                    ctx.startActivity(Intent.makeMainActivity(home).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    assertTrue(device.wait(Until.hasObject(By.pkg(ctx.packageName)),8000L))
                    ctx.startActivity(Intent.makeMainActivity(component).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    val visible = device.wait(Until.hasObject(By.pkg(component.packageName)),3000L)
                    android.util.Log.i("A01Trial","app=$index verb=$verb visible=$visible")
                    assertTrue("Foreground mismatch for trial $index",visible)
                    device.pressHome()
                }
            }
        }
    }

}

class ChatTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    @Test fun phoneOnly() {
        val device=UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        fun send(text:String) {
            ui.onNodeWithTag("command").performTextReplacement(text)
            ui.waitUntil(10000L) {
                ui.onAllNodes(hasTestTag("submit") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
            }
            ui.onNodeWithTag("submit").performClick()
        }
        send("open missingA01")
        ui.onNodeWithText("مش لاقي",substring=true).assertExists()
        ui.onNodeWithTag("command").performTextReplacement("افتح الإعدادات")
        ui.onNodeWithText("إيقاف").performClick()
        ui.onNodeWithTag("submit").assertIsNotEnabled()
        send("افتح الإعدادات")
        assertTrue(device.wait(Until.hasObject(By.pkg("com.android.settings")),10000L))
    }
}

class PlanChatTest {
    @get:Rule val ui=createAndroidComposeRule<MainActivity>()
    @Test fun editAndStopBeforeLaunch(){
        ui.onNodeWithTag("history").performClick()
        ui.onNodeWithTag("keep").assertIsOff().performClick()
        ui.onNodeWithTag("keep").assertIsOn().performClick()
        ui.onNodeWithText("رجوع").performClick()
        val command="افتح الحاسبة لا قصدي افتح الإعدادات"
        ui.onNodeWithTag("command").performTextReplacement(command)
        ui.waitUntil(10000L){ui.onAllNodes(hasTestTag("submit") and isEnabled()).fetchSemanticsNodes().isNotEmpty()}
        ui.onNodeWithTag("submit").performClick()
        ui.onNodeWithText("راجع التصحيح").assertExists()
        ui.onNodeWithText("تعديل").performClick()
        ui.onNodeWithTag("command").assertTextContains(command)
        ui.onNodeWithTag("submit").performClick()
        ui.onNodeWithTag("reviewStop").performClick()
        ui.onNodeWithTag("submit").assertIsNotEnabled()
    }
}
