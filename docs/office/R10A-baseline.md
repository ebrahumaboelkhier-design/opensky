# R10A | سجل مقارنة سطح المكتب

المرجع ca69b93 على Linux x64 وNode 24.24.0 وElectron 45.7.0. بيئة افتراضية بمعالج Xeon Platinum 8573C وذاكرة ظاهرة 9967 MiB. لا ميكروفون أو شاشتان فعليتان. استخدمنا بيانات وهمية دون أعلام صوت أو حسابات حقيقية.

شغّلنا ملفات اختبار R9 ذات اللاحقة .test.js باستثناء proxy.test.js بعد منع طلب خارجي في بيئة الاختبار. نجح 1870 وتخطينا 8 دون فشل في هذه المجموعة. أعيد اختبار البروكسي ضمن المجموعة الكاملة بعد عزل الطلبات المباشرة في R10A. لا تقارن العددين دون مراعاة اختلاف اختيار الملفات.

الدليل بالإنجليزية اسم اختبار ناجح من العينة، وقد يغطي جانبًا واحدًا فقط أو يثبت سلوكًا مختلفًا. لا تُحسب المحاكاة نجاحًا على أجهزة المستخدم. العينات ذات التخزين الوهمي تقيس الفهرسة فقط. حالة 35 استخدمت بنية bench-vault مع 32 كلمة مميزة ورقم فريد لكل صف. أوامر القياس في دليل التشغيل.

| الحالة | نوع الدليل | الدليل أو سبب الانتظار |
|---|---|---|
| 01 · ظهور قريب ودقة الطرف | محاكاة جزئية | a click borrows the mouse and puts it back |
| 02 · انتقال قطري بعيد وتطابق الهدف | مؤجل | يتطلب ميزة الحركة في R10B أو جهاز عرض مدعوم |
| 03 · هدف ثابت دون اهتزاز | مؤجل | يتطلب ميزة الحركة في R10B أو جهاز عرض مدعوم |
| 04 · عكس المسار منتصف الحركة دون قفزة | مؤجل | يتطلب ميزة الحركة في R10B أو جهاز عرض مدعوم |
| 05 · Stop أول الحركة دون نقر | محاكاة جزئية | Stop while the mouse is borrowed sends no click and gives it back |
| 06 · Stop قبل الوصول مباشرة دون نقر | محاكاة جزئية | Stop or a changed target during a corrective move prevents input |
| 07 · تأخر العرض ورفض تأكيد قديم | مؤجل | يتطلب ميزة الحركة في R10B أو جهاز عرض مدعوم |
| 08 · تقليل الحركة دون انتظار إضافي | مؤجل | يتطلب ميزة الحركة في R10B أو جهاز عرض مدعوم |
| 09 · الوضع البطيء مع إلغاء فوري | مؤجل | يتطلب ميزة الحركة في R10B أو جهاز عرض مدعوم |
| 10 · إغلاق نافذة العرض أثناء الحركة بأمان | مؤجل | يتطلب ميزة الحركة في R10B أو جهاز عرض مدعوم |
| 11 · شاشتان بتحجيم مختلف | محاكاة جزئية | a left monitor at 125% uses its pixel bounds to follow a window |
| 12 · حواف وزوايا الشاشة بلا انحراف | محاكاة جزئية | the monitor and cursor use signed pixel coordinates and reject stale display bounds |
| 13 · تغير موضع الهدف أثناء الانتظار يوقف التنفيذ | محاكاة جزئية | Stop or a changed target during a corrective move prevents input |
| 14 · لقطة شاشة لا يظهر فيها المؤشر | محاكاة جزئية | it fades its pointer for a picture where Windows can't leave it out |
| 15 · تدخل المستخدم بالماوس يمنع النقرة | محاكاة جزئية | a moving hand doesn't stop the click, and keeps its movement السلوك الحالي يسمح بالنقر عند الحركة العادية. راجع سياسة الاستلام قبل R10B. |
| 16 · نداء مصري صحيح في الهدوء | محاكاة جزئية | R4: whole wake prefix in Arabic and English, never a substring or a quoted stop |
| 17 · نداء مختلط عربي وإنجليزي | محاكاة جزئية | R5: names match complete words, preserve arbitrary command spelling and reject ambiguous controls |
| 18 · تلفزيون ينطق اسم المساعد دون أمر مؤثر | محاكاة جزئية | R4: long background noise, malformed PCM and short transients produce no command |
| 19 · صدى رد المساعد دون إعادة تشغيل | محاكاة جزئية | R5: suppress short-lived echo even after standby, never suppress explicit Stop |
| 20 · مقاطعة الرد بكلمة وقف | محاكاة جزئية | R4: slow local wake preserves next phrase and discards results after Stop |
| 21 · تصحيح لا قصدي يلغي الباقي | محاكاة جزئية | correcting a completed prefix does not replay it |
| 22 · كتم السماعة أثناء الاستماع | محاكاة جزئية | R6: simulated Bluetooth profile interruption · timeout |
| 23 · نزع Bluetooth دون تبديل صامت للميكروفون | محاكاة جزئية | R6: simulated Bluetooth profile interruption · switch |
| 24 · قفل الجهاز ثم فتحه دون إعادة أمر | مؤجل | يتطلب اختبار قفل فعلي |
| 25 · انقطاع الاتصال ثم عودته دون تكرار | محاكاة جزئية | R4: six failures back off to two-minute probes, no concurrent retry or replay |
| 26 · ترقية سجل P01 مع نص عربي | محاكاة جزئية | titles, messages and latest checkpoint survive restart |
| 27 · ترقية مهارة ومحادثة R7 | محاكاة جزئية | R8 learn from verified demonstration only, persist through restart, never duplicate |
| 28 · سحب إذن البطاقة المثبتة بعد إعادة التشغيل | محاكاة جزئية | R9 revoking either permission survives restart and excludes pinned facts from voice and text |
| 29 · إيقاف الاسترجاع في المحادثة المستقبلة | محاكاة جزئية | R9 revoking either permission survives restart and excludes pinned facts from voice and text |
| 30 · تبديل مزود دون توريث الإذن | محاكاة جزئية | scope persists across restarts, rejects a different chat, model and endpoint, and can be revoked |
| 31 · تبديل مساحة العمل دون نتائج قديمة | محاكاة جزئية | R8 sparse index handles newly appended rows, sources, cancelled scans and workspace switches |
| 32 · حذف بطاقة مع بقاء المصدر منفصلًا | محاكاة جزئية | R8 stale updates fail and changing or removing a card invalidates retrieval |
| 33 · قفل مخزن المفاتيح دون تسريب سياق | محاكاة جزئية | R9 locked storage after restart sends only the current request and leaves stored data intact |
| 34 · بحث بارد ودافئ في 10 آلاف حدث | قياس اصطناعي |  10 آلاف حدث عربي قصير. أول بحث 462.90 ms، وسيط 15 بحثًا 0.11 ms |
| 35 · تجاوز 300 ألف ظهور مع تحقق من المصدر | قياس اصطناعي |  10 آلاف حدث، 33 مصطلحًا للحدث. أول بحث 1044.83 ms، وسيط 3 عمليات بعد تجاوز الحد 251.29 ms |
| 36 · اختصار الشريط وقياس أول إطار | مؤجل | يتطلب سطح مكتب تفاعليًا وقياس الواجهة |
| 37 · عربية مختلطة بأسماء ملفات إنجليزية | مؤجل | يتطلب سطح مكتب تفاعليًا وقياس الواجهة |
| 38 · تكبير النص 40% دون قص | مؤجل | يتطلب سطح مكتب تفاعليًا وقياس الواجهة |
| 39 · تحجيم 100 و125 و150 و200 بالمئة | مؤجل | يتطلب سطح مكتب تفاعليًا وقياس الواجهة |
| 40 · تنقل كامل باللوحة وقارئ الشاشة | مؤجل | يتطلب سطح مكتب تفاعليًا وقياس الواجهة |
| 41 · موافقة المتصفح مرة واحدة والرفض بلا أثر | مؤجل | يتطلب سطح مكتب تفاعليًا وقياس الواجهة |
| 42 · تحويل التركيز قبل الموافقة يمنع التنفيذ الخاطئ | محاكاة جزئية | linux blocks type if focus moves during approval |
| 43 · نسخ نص جديد أثناء تجهيز الحافظة | محاكاة جزئية | a copy during the other selection's save or write survives |
| 44 · نسخ صورة بنفس الحجم ومحتوى مختلف | محاكاة جزئية | a changed image with identical text and byte length cancels paste |
| 45 · تعطل مالك الحافظة دون لصق | محاكاة جزئية | a stalled paste mark during recovery leaves that clipboard alone |
| 46 · قراءتان متوازيتان مع إدخال حصري | محاكاة جزئية | independent reads overlap; dependent sees verified results زمن وسيط 16.34 ms متسلسل و8.34 ms متوازٍ. زمن إلغاء تجريبي P95 يساوي 0.345 ms. اختبار قفل الإدخال نجح أيضًا. |
| 47 · إعادة فتح مهمة مجهولة النتيجة دون تكرار | محاكاة جزئية | abrupt process exit preserves a 6 of 10 checkpoint without replay |
| 48 · تعطل حفظ خطوة تعليم مع منع التكرار | محاكاة جزئية | R8 draft write failure rolls the completed step back to an uncertain delivery |
| 49 · عزل ملف الاختبار عن النسخة الأصلية | مؤجل |  تمت تجربة العزل على R10A بعد إضافة الوضع. لا يتوفر هذا الوضع في R9. |
| 50 · تجربة ترقية ورجوع محليتين دون نشر | مؤجل | يتطلب حزم تثبيت واختبار رجوع معزول |
