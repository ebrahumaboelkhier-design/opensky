package app.opensky.mobile

import android.os.Build
import android.content.pm.PackageManager
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.junit.Assert.*
import org.junit.Test
import org.junit.Rule

class TrialTest {
    @get:Rule val ui=createAndroidComposeRule<MainActivity>()

    @Test fun localOnly() {
        val app=ui.activity
        for(p in listOf("INTERNET","RECORD_AUDIO","ACCESS_NETWORK_STATE","BLUETOOTH_CONNECT"))
            assertEquals(PackageManager.PERMISSION_DENIED,app.checkSelfPermission("android.permission.$p"))
        ui.onNodeWithTag("trial").performClick()
        ui.onNodeWithText("فحص محلي · A05").assertIsDisplayed()
        ui.onNodeWithText("رجوع").performClick()
        ui.onNodeWithTag("command").performTextInput("وقف")
        ui.waitUntil(15000){ui.onAllNodes(hasTestTag("submit") and isEnabled()).fetchSemanticsNodes().isNotEmpty()}
        ui.onNodeWithTag("submit").performClick()
        ui.onNodeWithTag("command").assert(androidx.compose.ui.test.SemanticsMatcher.expectValue(androidx.compose.ui.semantics.SemanticsProperties.EditableText,androidx.compose.ui.text.AnnotatedString("")))
    }

    @Test fun sleepClearsDraft() {
        org.junit.Assume.assumeTrue(InstrumentationRegistry.getArguments().getString("emptyAvd")=="yes" &&
            Build.HARDWARE in setOf("ranchu","goldfish"))
        val device=UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        ui.onNodeWithTag("command").performTextInput("تجربة")
        try {
            device.sleep()
            assertFalse(device.isScreenOn)
            Thread.sleep(700)
        } finally {
            device.wakeUp()
            device.executeShellCommand("wm dismiss-keyguard")
        }
        ui.waitForIdle()
        ui.onNodeWithTag("command").assert(androidx.compose.ui.test.SemanticsMatcher.expectValue(androidx.compose.ui.semantics.SemanticsProperties.EditableText,androidx.compose.ui.text.AnnotatedString("")))
    }
}
