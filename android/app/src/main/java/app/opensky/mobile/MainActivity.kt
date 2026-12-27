package app.opensky.mobile

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import android.speech.RecognizerIntent
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    private val voice=VoiceRequest()
    private var locked by mutableIntStateOf(0)
    private val interruptions=object:android.content.BroadcastReceiver(){
        override fun onReceive(context:android.content.Context,intent:Intent){
            voice.interrupt()
            if(intent.action==Intent.ACTION_SCREEN_OFF){
                ControlsService.current?.stop()
                locked++
            }
        }
    }
    override fun onDestroy(){
        unregisterReceiver(interruptions)
        super.onDestroy()
    }
    override fun onStart() { super.onStart(); ControlsService.current?.stop() }
    private var refresh by mutableIntStateOf(0)
    override fun onResume() { super.onResume(); refresh++ }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        registerReceiver(interruptions,android.content.IntentFilter(Intent.ACTION_SCREEN_OFF).apply {
            addAction(android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        })
        setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                MaterialTheme(colorScheme = darkColorScheme(
                    background = Color(0xFF101B36), primary = Color(0xFFAAC8FF),
                    surface = Color(0xFF182949), onSurface = Color.White
                )) { Phone(refresh) }
            }
        }
    }

    private val prefs by lazy { getSharedPreferences("aliases", MODE_PRIVATE) }
    private val history by lazy { getSharedPreferences("action_summaries", MODE_PRIVATE) }
    private val commands by lazy { Commands(assets.open("commands.tsv").bufferedReader().use { it.readLines() }) }
    @Suppress("DEPRECATION")
    private fun catalog(): List<Entry> =
        packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0)
            .filter { it.activityInfo.exported && it.activityInfo.packageName != packageName }
            .map {
                val id = ComponentName(it.activityInfo.packageName,it.activityInfo.name).flattenToString()
                Entry(id,it.loadLabel(packageManager).toString(),prefs.getString(id,"").orEmpty())
            }.distinctBy { it.id }.sortedBy { it.label }

    @Composable
    private fun Phone(version: Int) {
        var apps by remember { mutableStateOf<List<Entry>?>(null) }
        var speed by rememberSaveable { mutableStateOf(Speed.NORMAL) }
        var draft by remember { mutableStateOf("") }
        var journal by remember { mutableStateOf(false) }
        var keep by remember { mutableStateOf(history.getBoolean("enabled",false)) }
        var summaries by remember { mutableStateOf(if(keep) history.getString("rows","").orEmpty().lines().filter{it.isNotBlank()} else emptyList()) }
        val connection=ControlsService.generationId
        var review by remember(connection,locked) { mutableStateOf<PhonePlan?>(null) }
        var disclosure by remember { mutableStateOf(false) }
        var picker by remember { mutableStateOf(false) }
        var editing by remember { mutableStateOf<Entry?>(null) }
        var choices by remember { mutableStateOf(emptyList<Entry>()) }
        var listening by remember { mutableStateOf(false) }
        var status by remember { mutableStateOf(false) }
        LaunchedEffect(locked) {
            if(locked>0){draft="";review=null;choices=emptyList();editing=null;disclosure=false}
        }
        val messages = remember { mutableStateListOf<Pair<Boolean,String>>() }
        fun say(s:String, user:Boolean=false) {
            messages.add(user to s)
            if(messages.size>60) messages.removeAt(0)
        }
        LaunchedEffect(version) {
            apps = withContext(Dispatchers.IO) { catalog() }
        }
        fun launch(entry: Entry, steps: List<Step> = emptyList()) {
            choices = emptyList()
            val target = ComponentName.unflattenFromString(entry.id) ?: return
            if(steps.isNotEmpty() && ControlsService.current?.arm(target.packageName,steps,speed)!=true) {
                say("التطبيق غير مدعوم أو الخدمة غير مفعّلة")
                return
            }
            try {
                startActivity(Intent.makeMainActivity(target).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                say("طلبت فتح ${entry.label}")
                if(keep){
                    summaries=(listOf(summary(steps))+summaries).take(30)
                    history.edit().putString("rows",summaries.joinToString("\n")).apply()
                }
            } catch (_: RuntimeException) {
                ControlsService.current?.stop()
                say("تعذر فتح التطبيق. راجع تثبيته وصلاحياته.")
                refresh++
            }
        }
        fun stop() {
            ControlsService.current?.stop()
            voice.interrupt()
            review=null
            choices=emptyList()
            draft=""
            say("تم إلغاء الطلبات المعلقة")
        }
        fun submit() {
            val text=draft.trim()
            val list=apps ?: return
            if(text.isEmpty() || listening) return
            choices=emptyList()
            val plan=commands.plan(text,list)
            if(plan==null){say("راجع الأمر. متاح لحد ٣ خطوات، والضغط والرجوع والكتابة في الآخر.");return}
            if(plan.app.status==Status.STOP){stop();return}
            if(plan.app.status==Status.OPEN && plan.steps.isNotEmpty() && ControlsService.current==null) {disclosure=true;return}
            when(plan.app.status) {
                Status.OPEN -> {
                    val app=plan.app.matches.single()
                    if(plan.steps.isNotEmpty() || plan.corrected){review=plan;return}
                    say(text,true)
                    draft=""
                    launch(app)
                }
                Status.CHOOSE -> if(plan.steps.isNotEmpty() || plan.corrected) say("اختر اسمًا مختصرًا فريدًا للتطبيق أولا") else {choices=plan.app.matches; say("أي تطبيق تقصد؟")}
                Status.MISSING -> say("مش لاقي التطبيق. اختار اسمه من قائمة التطبيقات.")
                Status.STOP -> stop()
                Status.UNKNOWN -> say("جرّب «افتح الحاسبة» أو «وقف»")
            }
        }
        val speech=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { response ->
            listening=false
            if(voice.finish(interactive())) {
                val words=response.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
                if(response.resultCode==Activity.RESULT_OK && !words.isNullOrBlank()) {
                    if(words.length>320){draft="";say("الأمر طويل. اختصره وجرّب تاني.");return@rememberLauncherForActivityResult}
                    draft=words
                    say("راجع الكلام واضغط تنفيذ")
                } else say("لم يصل أمر صوتي. تقدر تكتب هنا.")
            }
        }
        Surface(Modifier.fillMaxSize(),color=MaterialTheme.colorScheme.background) {
            Column(Modifier.safeDrawingPadding().imePadding().padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                    TextButton(onClick={status=true},modifier=Modifier.testTag("trial")){Text("فحص")}
                    Text("OpenSky",Modifier.weight(1f),style=MaterialTheme.typography.headlineMedium)
                    TextButton(onClick={stop()}) { Text("إيقاف",color=Color(0xFFFFB4AC)) }
                }
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    FilterChip(true,{},label={Text("هاتفي")})
                    FilterChip(false,{},enabled=false,label={Text("الكمبيوتر · لاحقًا")})
                }
                Row {
                TextButton(onClick={disclosure=true}){ Text("تحكم") }
                TextButton(onClick={picker=true},enabled=apps!=null){ Text("التطبيقات والأسماء المختصرة") }
                }
                Row {
                TextButton(onClick={speed=Speed.entries[(speed.ordinal+1)%Speed.entries.size]}) {
                    Text("حركة المؤشر · ${speed.title}")
                }
                TextButton(onClick={journal=true},modifier=Modifier.testTag("history")){Text("السجل")}
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(),reverseLayout=true,verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    items(messages.asReversed()) { (user,msg) ->
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=if(user) Arrangement.Start else Arrangement.End) {
                            Surface(shape=RoundedCornerShape(16.dp),color=if(user) Color(0xFF254F91) else Color(0xFF203358)) {
                                Text(msg,Modifier.padding(14.dp))
                            }
                        }
                    }
                    item { Text("اكتب «افتح الحاسبة» أو اختار اسم تطبيق. المحادثة مؤقتة.",color=Color(0xFFB4CEFA)) }
                }
                OutlinedTextField(draft,{draft=it; choices=emptyList()},Modifier.fillMaxWidth().testTag("command"),placeholder={Text("اكتب أمرًا")},maxLines=2)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    Button(modifier=Modifier.testTag("submit"),onClick={submit()},enabled=apps!=null && draft.length<=320 && draft.isNotBlank() && !listening){Text("تنفيذ")}
                    OutlinedButton(enabled=!listening,onClick={
                        choices=emptyList()
                        if(!voice.begin()) return@OutlinedButton
                        listening=true
                        try {
                            speech.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,"ar-EG")
                                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true))
                        } catch (_: RuntimeException) {
                            voice.finish(false)
                            listening=false
                            say("خدمة الصوت غير متاحة. استخدم الكتابة.")
                        }
                    }) { Text("اضغط وتكلّم") }
                }
                Text("خدمة صوت النظام قد تستخدم الإنترنت. للإلغاء اضغط رجوع.",fontSize=12.sp)
            }
        }
        review?.let { plan ->
            val app=plan.app.matches.single()
            AlertDialog(onDismissRequest={review=null},title={Text(if(plan.corrected)"راجع التصحيح" else "راجع الخطوات")},
                text={Text((listOf("افتح "+app.label+" · "+app.id.substringBefore('/'))+plan.steps.map{it.describe()}).joinToString("\n"))},
                confirmButton={TextButton(onClick={
                    review=null
                    if(connection!=ControlsService.generationId || !interactive()){
                        stop()
                        return@TextButton
                    }
                    say(summary(plan.steps),true)
                    draft=""
                    launch(app,plan.steps)
                }){Text("فتح التطبيق")}},
                dismissButton={Row {
                    TextButton(onClick={review=null}){Text("تعديل")}
                    TextButton(onClick={stop()},modifier=Modifier.testTag("reviewStop")){Text("إيقاف")}
                }})
        }
        if(journal) AlertDialog(onDismissRequest={journal=false},title={Text("سجل الطلبات المحلي")},
            text={Column {
                Text("آخر ٣٠ طلبًا بنوع الخطوة فقط، بدون النص أو اسم التطبيق. السجل لا يثبت التنفيذ. إيقاف الحفظ يمسحه.")
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text("حفظ على الهاتف")
                    Switch(checked=keep,modifier=Modifier.testTag("keep"),onCheckedChange={
                        keep=it
                        if(!it)summaries=emptyList()
                        history.edit().clear().putBoolean("enabled",it).apply()
                    })
                }
                LazyColumn(Modifier.heightIn(max=200.dp)){items(summaries){Text(it)}}
            }},
            confirmButton={TextButton(onClick={journal=false}){Text("رجوع")}},
            dismissButton={TextButton(onClick={summaries=emptyList();history.edit().remove("rows").apply()}){Text("مسح السجل")}})
        if(status) AlertDialog(onDismissRequest={status=false},
            title={Text("فحص محلي · A05")},
            text={Text(remember(version,connection){trialStatus()},Modifier.verticalScroll(rememberScrollState()))},
            confirmButton={TextButton(onClick={status=false;stop();disclosure=true}){Text("إدارة التحكم")}},
            dismissButton={TextButton(onClick={status=false}){Text("رجوع")}})
        if(disclosure) AlertDialog(onDismissRequest={disclosure=false},
            title={Text("تحكم اختياري في تطبيق واحد")},
            text={Text("جرّب افتح الملفات وبعدين انزل ثم اضغط بحث. كل خطوة محتاجة تحديد وتأكيد منفصل. الخدمة تقدر تشوف عناصر الشاشة وتنفذ إجراء. عند طلب التحديد تفحص عناصر التطبيق المختار محليًا دون حفظها. انتظر وصول المؤشر وراجع الهدف قبل التأكيد. الإيقاف يلغي الطلب المعلق. لتفعيل الخدمة أو تعطيلها افتح إعدادات تسهيل الاستخدام. لا تدخل أسرارًا أو بيانات دفع.")},
            confirmButton={TextButton(onClick={
                disclosure=false
                runCatching {startActivity(Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS))}
                    .onFailure {say("افتح تسهيل الاستخدام من إعدادات الهاتف")}
            }){Text("إعدادات الخدمة")}},
            dismissButton={TextButton(onClick={disclosure=false}){Text("رجوع")}})
        if(picker || choices.isNotEmpty()) {
            val choosing=choices.isNotEmpty()
            fun dismiss() { picker=false;choices=emptyList() }
            AlertDialog(onDismissRequest={dismiss()},title={Text(if(choosing)"اختار التطبيق" else "اختار تطبيقًا لتسميته")},
                text={
                    LazyColumn(Modifier.heightIn(max=370.dp)) {
                        items(if(choosing) choices else apps.orEmpty()) { entry ->
                            Column(Modifier.fillMaxWidth().clickable {
                                dismiss()
                                if(choosing) launch(entry) else editing=entry
                            }.padding(10.dp)){
                                Text(entry.label+"  "+entry.alias)
                                Text(entry.id.substringBefore('/'),fontSize=12.sp)
                            }
                        }
                    }
                }, confirmButton={TextButton(onClick={dismiss()}){Text("إلغاء")}})
        }
        editing?.let { e ->
            var alias by remember(e.id){mutableStateOf(e.alias)}
            AlertDialog(onDismissRequest={editing=null},title={Text(e.label)},
                text={OutlinedTextField(alias,{alias=it.take(48)},label={Text("اسم عربي أو إنجليزي")},singleLine=true)},
                confirmButton={TextButton(onClick={
                    prefs.edit().putString(e.id,alias.trim()).apply()
                    apps=apps?.map{if(it.id==e.id) it.copy(alias=alias.trim()) else it}
                    editing=null
                    refresh++
                }){Text("حفظ")}},
                dismissButton={TextButton(onClick={editing=null}){Text("إلغاء")}})
        }
    }
}
