package app.opensky.mobile

import android.app.KeyguardManager
import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager

// Never save a recognizer grant. A late result must drain before another launch.
class VoiceRequest {
    var pending=false
        private set
    private var valid=false
    fun begin():Boolean {
        if(pending) return false
        pending=true
        valid=true
        return true
    }
    fun interrupt(){valid=false}
    fun finish(unlocked:Boolean):Boolean {
        val accept=pending && valid && unlocked
        pending=false
        valid=false
        return accept
    }
}

fun Context.interactive() = getSystemService(PowerManager::class.java).isInteractive &&
    !getSystemService(KeyguardManager::class.java).isKeyguardLocked

fun Context.trialStatus():String {
    val battery=getSystemService(BatteryManager::class.java)
        .getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    val heat=getSystemService(PowerManager::class.java).currentThermalStatus
    val headset=getSystemService(AudioManager::class.java).getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        .any { it.type in setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET,AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
            AudioDeviceInfo.TYPE_BLE_HEADSET,AudioDeviceInfo.TYPE_USB_HEADSET) }
    return listOf("Android API ${Build.VERSION.SDK_INT}",
        "البطارية " + if(battery in 0..100) "$battery%" else "غير متاحة",
        "مستوى الحرارة حسب النظام $heat من 6",
        if(headset) "سماعة متصلة" else "لم تُرصد سماعة",
        if(ControlsService.current==null) "خدمة التحكم غير متصلة" else "خدمة التحكم متصلة",
        "اسحب صلاحية التحكم من إعدادات تسهيل الاستخدام. صلاحية الميكروفون تخص تطبيق التعرف على الصوت.").joinToString("\n")
}
