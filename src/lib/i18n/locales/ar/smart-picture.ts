// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "في انتظار حجم الفيديو",
  "8K video: nothing to add": "فيديو 8K: لا شيء يُضاف",
  "Shader files are missing. Open Settings, Shaders.":
    "ملفات المظللات مفقودة. افتح الإعدادات، المظللات.",
  "Film or series": "فيلم أو مسلسل",
  "Full chain": "السلسلة الكاملة",
  "Lighter upscaler": "مُحسِّن دقة أخف",
  "No upscaler": "بدون مُحسِّن دقة",
  "Sharpen only": "زيادة الحدة فقط",
  "Smart picture": "الصورة الذكية",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "أوقف الصورة الذكية من الإعدادات، المظللات لتختار المظللات بنفسك.",
  Faithful: "أمين للأصل",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "يُبقي الرسم كما هو: مُحسِّن دقة عصبي، وترميم خفيف، وخطوط أرفع.",
  Stylized: "منمّق",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "يسلّم الأنمي إلى Anime4K بالإعداد المسبق المختار في تأثيرات تظليل الأنمي. أكثر حدة ومعالجة.",
  "No neural upscaler. For laptops and older graphics cards.":
    "بدون مُحسِّن دقة عصبي. للحواسيب المحمولة والبطاقات الرسومية القديمة.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "مُحسِّن دقة عصبي أخف. يعمل على معظم البطاقات الرسومية.",
  "The full chain. Needs a strong graphics card.": "السلسلة الكاملة. تحتاج إلى بطاقة رسومية قوية.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "يختار Harbor المظللات لكل فيديو بنفسه: مجموعة للأنمي وأخرى للأفلام والمسلسلات، بما يناسب دقة الفيديو.",
  "Enable Smart picture": "تفعيل الصورة الذكية",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "ينزّل ملفات المظللات التي يحتاجها مرة واحدة. تتوقف اختياراتك الخاصة لـ Anime4K والمظللات مؤقتًا ما دام هذا الخيار مفعّلًا.",
  "Downloading the shader files...": "جارٍ تنزيل ملفات المظللات...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "متوقفة مؤقتًا: ملف إعدادات mpv مضبوط على «سلس على الأجهزة الضعيفة».",
  "Resting: videos open in an external player.": "متوقفة مؤقتًا: تُفتح الفيديوهات في مشغّل خارجي.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "متوقفة مؤقتًا: RTX Video Super Resolution مفعّل ويرفع دقة الفيديو بنفسه.",
  "Anime4K, fast": "Anime4K، سريع",
  Upscaler: "مُحسِّن الدقة",
  "Anime look": "مظهر الأنمي",
  Strength: "الشدة",
  "Automatic step-down": "التخفيف التلقائي",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "تقطّع التشغيل سابقًا، لذلك تعمل الصورة الذكية الآن بشكل أخف لهذا النوع من الفيديو على هذا الحاسوب.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "إذا تقطّع فيديو، تعمل الصورة الذكية بشكل أخف لهذا النوع من الفيديو وتتذكر ذلك.",
  Finishing: "اللمسات الأخيرة",
  "Adaptive sharpening, tuned for each resolution.": "زيادة حدة تكيفية، مضبوطة لكل دقة.",
  "Thinner anime lines": "خطوط أنمي أرفع",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "يجعل خطوط الرسم أدق بعد رفع الدقة. للأنمي فقط، مع المظهر الأمين للأصل.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "تتبع الاختيارات mpv-anime-build من Chinna95P، وتُستخدم ملفات المظللات المضبوطة الخاصة به.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "الصورة الذكية مفعّلة وتختار المظللات. تتوقف الاختيارات هنا مؤقتًا إلى أن توقفها.",
  "Running lighter": "تعمل بشكل أخف",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "مع ملف إعدادات mpv «أعلى جودة»، تستخدم الصورة الذكية أثناء عملها خوارزميات التحجيم وإزالة التدرّج اللوني الخاصة بها.",
  "shaders.load.light": "خفيف",
  "shaders.load.quality": "الجودة",
  "shaders.load.heavy": "ثقيل",
  "shaders.strength.light": "خفيفة",
  "shaders.strength.balanced": "متوازنة",
  "shaders.strength.max": "قصوى",
  "shaders.variant.light": "خفيف",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "تعيين عالي الجودة لدرجات الألوان والنطاق اللوني من HDR إلى SDR على شكل سلسلة مظللات، لمصادر PQ (HDR10). استخدمه بدلًا من تعيين درجات الألوان المدمج في Harbor. عطّل أولًا تحويل HDR إلى SDR المدمج، فلا يمكن تشغيلهما معًا. يتطلب عارض gpu-next، لذا فهو موثوق على Windows وغير متحقق منه على macOS.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "لم يُتحقق منه على macOS بعد. يتطلب عارض gpu-next، وهو موثوق على Windows.",
  "Shader files": "ملفات المظلل",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "تم التنزيل وهو جاهز للاستخدام. أعد التنزيل للحصول على إصدار أحدث من المؤلف.",
  "Light on the graphics card.": "خفيف على البطاقة الرسومية.",
  "Moderate load on the graphics card.": "حمل متوسط على البطاقة الرسومية.",
  "Heavy on the graphics card.": "ثقيل على البطاقة الرسومية.",
  "Applies to live action when you play it.": "ينطبق على التمثيل الحي عند تشغيله.",
};

export default smartPicture;
