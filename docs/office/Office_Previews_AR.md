# تجربة OpenSky Office على Windows وAndroid

افتح [الإصدارات](https://github.com/ebrahumaboelkhier-design/opensky/releases) واختر أحدث **OpenSky Office • Build** بعلامة **Pre-release**. استخدم ملفي نفس البناء. يربط اسم الوسم رقم البناء بأول ثمانية أحرف من معرّف الكود. لا تعتمد على رابط latest لأنه يخص الإصدار المستقر.

## الملفات

- `OpenSky-Office-Setup.exe` مثبّت Windows x64 لحساب المستخدم. البرنامج اسمه OpenSky Office. يستخدم مجلدًا مستقلًا عن Opensky. الملف غير موقّع بشهادة ناشر Windows وقد يعرض النظام تحذيرًا. راجع المصدر والبصمة قبل التشغيل.
- `OpenSky-Android.apk` لأندرويد 10 فأحدث. اسم الحزمة `app.opensky.mobile.dev`. هذه حزمة تجربة Release غير قابلة للتصحيح، وخدمة التحكم فيها اختيارية. الربط بالكمبيوتر مؤجل. استخدم بيانات اختبار فقط.
- `SHA256SUMS.txt` بصمتا الملفين. من مجلد التنزيل في PowerShell شغّل `Get-FileHash -Algorithm SHA256 .\OpenSky-Office-Setup.exe, .\OpenSky-Android.apk` وقارن كل قيمة بالقيمة المناظرة في الملف. تتغير البصمات بين الإصدارات.

## تشغيل الميزات الاختيارية

شغّل البرنامج من قائمة Start للتجربة العادية. لتجربة المؤشر السلس، اخرج من التطبيق بالكامل ثم استخدم نسخة من اختصاره وأضف مسافة ثم `--smooth-pointer` إلى نهاية خانة Target بعد علامة الاقتباس الأخيرة. الذاكرة المحلية اختيارية عبر `--workspace-memory`، والمهام المتوازية عبر `--parallel-tasks`. لا تُفعّل هذه الخيارات الاستماع الدائم تلقائيًا.

## التحديث

التجهيز والنشر التلقائيان يخصان GitHub. تثبيت تحديث الجهاز يدوي. أغلق نسخة الكمبيوتر قبل تشغيل المثبّت الجديد. احتفظ بالملفات السابقة واختبر الرجوع على بيانات تجريبية منفصلة، خصوصًا عند اختلاف مخطط قاعدة البيانات.

Android يتطلب نفس مفتاح التوقيع لتحديث نفس الحزمة. إذا ذكرت صفحة الإصدار توقيعًا مؤقتًا، لن يقبل النظام عادةً تثبيت البناء التالي فوقه. إزالة التطبيق تمسح بياناته المحلية وقد تفقد الأسماء المختصرة والإعدادات والسجل، والنسخ الاحتياطي التلقائي معطل. لا تحذف نسخة فيها بيانات مهمة. الانتقال من توقيع مؤقت إلى ثابت يحتاج أيضًا إلى معالجة اختلاف التوقيع أول مرة.

### إعداد مفتاح ثابت مرة واحدة لمالك المستودع

استخدم مفتاح تجربة مستقلًا عن أي مفتاح إنتاج. يلزم JDK وGitHub CLI بحساب مسؤول عن المستودع. لا ترسل المفتاح أو كلمة مروره في المحادثة، ولا تحفظهما في المستودع أو في ملفات الإصدار. احفظ نسخة احتياطية مشفرة خارج المشروع. إن كان لديك مفتاح مضبوط بالفعل فلا تستبدله. راجع [أسرار Actions](https://github.com/ebrahumaboelkhier-design/opensky/settings/secrets/actions) أولًا.

على جهازك في PowerShell، وبعد `gh auth login`، شغّل الأوامر التالية لإنشاء مفتاح جديد فقط إذا لم يكن هناك مفتاح قائم. اختر كلمة مرور قوية في نافذة keytool ثم أدخل نفس الكلمة عند طلب GitHub CLI. لا تبدأ دفعة جديدة حتى يكتمل ضبط السرين.

```powershell
$repo = 'ebrahumaboelkhier-design/opensky'
$key = Join-Path $HOME 'opensky-office-preview.p12'
if (Test-Path -LiteralPath $key) { throw 'Key already exists' }
keytool -genkeypair -keystore $key -storetype PKCS12 -alias office -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=OpenSky Office Preview"
if ($LASTEXITCODE -ne 0) { throw 'Key generation failed' }
[Convert]::ToBase64String([IO.File]::ReadAllBytes($key)) | gh secret set OFFICE_ANDROID_KEY_B64 --repo $repo
if ($LASTEXITCODE -ne 0) { throw 'Key upload failed' }
gh secret set OFFICE_ANDROID_PASSWORD --repo $repo
if ($LASTEXITCODE -ne 0) { throw 'Password upload failed' }
```

في أول بناء بعد الإعداد قارن بصمة الشهادة في سجل التوقيع ببصمة `keytool -list -v -keystore $key -alias office`. احصر صلاحية تعديل مسارات البناء والفرع في أشخاص موثوقين.

## متى يظهر الإصدار؟

- يبدأ [Office preview](https://github.com/ebrahumaboelkhier-design/opensky/actions/workflows/office-preview.yml?query=branch%3Afeature%2Ffast-interaction) عند دفع تعديلات التطبيق أو الأصول أو Android أو الملفات المشتركة أو أدوات التغليف والبناء أو حزم Node على `feature/fast-interaction`. تعديلات Markdown وحدها لا تنشئ حزمة.
- يفحص البناء موارد Windows ومكونات الصوت المحلية وملف التطبيق ثم يشغّل النسخة المفكوكة بأمر التوقف في ملف مؤقت. ويفحص توقيع APK ومحاذاته ورقم النسخة. لا يعني ذلك اجتياز خطوات التثبيت اليدوية أو الاعتماد على هاتف حقيقي.
- ينتظر النشر نجاح Fast interaction وAndroid A05 على نفس معرّف الكود. عند فشل اختبار راجع سببه أولًا. أعد المهمة المتعثرة ثم أعد خطوة الإصدار الفاشلة إذا لزم الأمر. تجنب إعادة بناء إصدار منشور بنفس الوسم. استخدم دفعة جديدة للمراجعات الجديدة.
