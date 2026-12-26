const accountSync: Record<string, string> = {
  "Bring your profiles, sign-ins and API keys to this TV.":
    "انقل ملفاتك الشخصية وجلسات تسجيل الدخول ومفاتيح API إلى هذا التلفزيون.",
  "Bringing your things over": "جارٍ نقل بياناتك",
  "Harbor sync": "مزامنة Harbor",
  "The same Harbor on every device you sign in on.": "نفس Harbor على كل جهاز تسجّل الدخول عليه.",
  "Sync this device": "مزامنة هذا الجهاز",
  "Sync sign-ins": "مزامنة تسجيلات الدخول",
  "Sync paid API keys": "مزامنة مفاتيح API المدفوعة",
  "sync.setupHint": "انقل ملفاتك الشخصية وعمليات تسجيل الدخول ومفاتيح API إلى هذا الجهاز.",
  "sync.tmdbNotice": "عند تفعيل مزامنة مفاتيح API، يشارك حساب Harbor هذا المفتاح بين أجهزتك.",
  "sync.stremioNotice":
    "إذا فعّلت مزامنة تسجيل الدخول، يتيح لك حساب Harbor استخدام تسجيل الدخول هذا على أجهزتك الأخرى دون مشاركة كلمة المرور.",
  "sync.deviceHint":
    "تتم مزامنة الملفات الشخصية والقوائم وتقدّم القراءة والإعدادات. تبقى كلمات المرور وأرقام PIN للملفات وسرّ عميل Trakt ورمز Cloudflare وتسجيلات الدخول الأخرى هنا. وتبقى المفاتيح المدفوعة هنا ما لم تفعّل مزامنتها.",
  "sync.signInsHint":
    "يشارك حساب Harbor جلسات Stremio وTrakt وAniList وMyAnimeList وSimkl مع أجهزتك الأخرى دون كلمات المرور. يؤدي إيقاف المزامنة إلى حذفها من الحساب وتبقى أجهزتك مسجّلة الدخول.",
  "sync.paidHint":
    "يشارك المفاتيح المدفوعة مثل مفاتيح ديبريد والذكاء الاصطناعي. عند إيقاف المزامنة تُحذف من الحساب وتبقى على أجهزتك.",
  "sync.paidWarning":
    "قد يترتب على استخدام هذه المفاتيح رسوم. يمكن لكل من يسجّل الدخول إلى أي ملف شخصي في حساب Harbor هذا استخدامها. يحفظها خادم Harbor مشفّرة.",
  "Sync API keys": "مزامنة مفاتيح API",
  "Shares your keys for TMDB, ratings, subtitles and similar services with your other devices through your Harbor account. Turning this off removes them from the account, not from your devices.":
    "تشارك مفاتيح TMDB والتقييمات والترجمات والخدمات المشابهة مع أجهزتك الأخرى عبر حساب Harbor. إيقاف هذا الخيار يزيلها من الحساب، وليس من أجهزتك.",
  "devices.syncPairings": "إقران أجهزتي تلقائيًا",
  "devices.syncPairingsHint":
    "تقترن الأجهزة المسجّلة في حساب Harbor الخاص بك ببعضها. وتتصل عندما تكون على الشبكة نفسها.",
  "Settings on other devices": "الإعدادات على الأجهزة الأخرى",
  "Computers, phones and TVs each keep their own theme, layout and player settings.":
    "تحتفظ أجهزة الكمبيوتر والهواتف والتلفزيونات كلٌّ منها بإعداداته الخاصة للسمة والتخطيط والمشغّل.",
  "Apply to all devices": "تطبيق على جميع الأجهزة",
  "Gives your other computers, phones and TVs all settings of this device.":
    "ينقل جميع إعدادات هذا الجهاز إلى أجهزة الكمبيوتر والهواتف والتلفزيونات الأخرى لديك.",
  "Apply to all devices?": "هل تريد التطبيق على جميع الأجهزة؟",
  "Your other computers, phones and TVs take over these settings from this device. You can undo this under Account, Sync.":
    "ستعتمد أجهزة الكمبيوتر والهواتف والتلفزيونات الأخرى لديك هذه الإعدادات من هذا الجهاز. يمكنك التراجع من الحساب ثم المزامنة.",
  "Applied to all devices": "تم التطبيق على جميع الأجهزة",
  "Undo apply to all devices": "التراجع عن التطبيق على جميع الأجهزة",
  "Press again to replace the settings of your other devices":
    "اضغط مرة أخرى لاستبدال إعدادات أجهزتك الأخرى",
  "Use this page on all your devices": "استخدام هذه الصفحة على جميع أجهزتك",
  "Covers everything under {page}. Computers, phones and TVs keep these settings separately.":
    "يشمل كل ما ضمن «{page}». تحفظ أجهزة الكمبيوتر والهواتف والتلفزيونات هذه الإعدادات بشكل منفصل.",
  "Copy settings to this device": "نسخ الإعدادات إلى هذا الجهاز",
  "Copy settings to this device?": "هل تريد نسخ الإعدادات إلى هذا الجهاز؟",
  "Uses the settings of your other kind of device here.": "يستخدم هنا إعدادات نوع جهازك الآخر.",
  "Your Harbor account has settings from another kind of device. Copy its theme, layout and player settings, or keep what this device has.":
    "يحتوي حساب Harbor الخاص بك على إعدادات من نوع آخر من الأجهزة. انسخ السمة والتخطيط وإعدادات المشغّل منه، أو احتفظ بإعدادات هذا الجهاز.",
  "Copy settings from: {device}": "نسخ الإعدادات من: {device}",
  "Settings copied": "تم نسخ الإعدادات",
  "Settings restored": "تمت استعادة الإعدادات",
  "Earlier settings of this device": "الإعدادات السابقة لهذا الجهاز",
  "Replaced on {date}.": "استُبدلت في {date}.",
  "Restore earlier settings": "استعادة الإعدادات السابقة",
  Computers: "أجهزة الكمبيوتر",
  Phones: "الهواتف",
  TVs: "التلفزيونات",
  "Sync is off on this device.": "المزامنة متوقفة على هذا الجهاز.",
  "Sign in to your Harbor account to sync.": "سجّل الدخول إلى حساب Harbor للمزامنة.",
  "Could not reach Harbor. Your changes are kept and sync later.":
    "تعذّر الوصول إلى Harbor. تم الاحتفاظ بتغييراتك وستتم مزامنتها لاحقًا.",
  "Some lists are too long to sync. They stay on this device.":
    "بعض القوائم أطول من أن تتم مزامنتها. تبقى على هذا الجهاز.",
  "Pair my devices automatically": "إقران أجهزتي تلقائيًا",
  "devices.unpaired": "لم يعد مقترنًا. انسَه ثم أقرنه مرة أخرى.",
  "devices.connectionsOff": "الاتصالات متوقفة",
  "devices.accountPaired": "تم الإقران عبر حساب Harbor الخاص بك",
  "devices.accountPairedOn": "تم الإقران عبر حساب Harbor الخاص بك في {date}",
  "devices.forgetHere": "نسيان على هذا الجهاز",
  "devices.forgetEverywhere": "نسيان على جميع أجهزتي",
  "devices.forgetEverywhereHint": "لجهاز فقدته أو بعته: لن يتصل به أي من أجهزتك حتى تقرنه مجددًا.",
};

export default accountSync;
