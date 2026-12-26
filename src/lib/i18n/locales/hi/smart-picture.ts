// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "वीडियो के आकार की प्रतीक्षा है",
  "8K video: nothing to add": "8K वीडियो: जोड़ने के लिए कुछ नहीं",
  "Shader files are missing. Open Settings, Shaders.": "शेडर फ़ाइलें नहीं मिलीं। सेटिंग्स, शेडर खोलें।",
  "Film or series": "फ़िल्म या सीरीज़",
  "Full chain": "पूरी चेन",
  "Lighter upscaler": "हल्का अपस्केलर",
  "No upscaler": "कोई अपस्केलर नहीं",
  "Sharpen only": "केवल शार्पनिंग",
  "Smart picture": "स्मार्ट पिक्चर",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "शेडर खुद चुनने के लिए सेटिंग्स, शेडर में स्मार्ट पिक्चर बंद करें।",
  Faithful: "मूल जैसा",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "चित्र को जैसा है वैसा रखता है: न्यूरल अपस्केलर, हल्का रीस्टोर और पतली रेखाएँ।",
  Stylized: "स्टाइलाइज़्ड",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "एनीमे को Anime4K को सौंपता है, एनीमे शेडर में चुने गए प्रीसेट के साथ। ज़्यादा शार्प और ज़्यादा प्रोसेस्ड।",
  "No neural upscaler. For laptops and older graphics cards.":
    "कोई न्यूरल अपस्केलर नहीं। लैपटॉप और पुराने ग्राफ़िक्स कार्ड के लिए।",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "हल्का न्यूरल अपस्केलर। ज़्यादातर ग्राफ़िक्स कार्ड पर चलता है।",
  "The full chain. Needs a strong graphics card.": "पूरी चेन। शक्तिशाली ग्राफ़िक्स कार्ड चाहिए।",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor हर वीडियो के लिए शेडर खुद चुनता है: एक सेट एनीमे के लिए, एक फ़िल्मों और सीरीज़ के लिए, वीडियो के रिज़ॉल्यूशन के अनुसार।",
  "Enable Smart picture": "स्मार्ट पिक्चर चालू करें",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "ज़रूरी शेडर फ़ाइलें एक बार डाउनलोड करता है। इसके चालू रहने तक आपके अपने Anime4K और शेडर विकल्प रुके रहते हैं।",
  "Downloading the shader files...": "शेडर फ़ाइलें डाउनलोड हो रही हैं...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "रुका हुआ: mpv प्रोफ़ाइल कम क्षमता वाले PC पर भी स्मूद पर सेट है।",
  "Resting: videos open in an external player.": "रुका हुआ: वीडियो बाहरी प्लेयर में खुलते हैं।",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "रुका हुआ: RTX Video Super Resolution चालू है और वीडियो को खुद अपस्केल करता है।",
  "Anime4K, fast": "Anime4K, तेज़",
  Upscaler: "अपस्केलर",
  "Anime look": "एनीमे लुक",
  Strength: "तीव्रता",
  "Automatic step-down": "अपने आप स्तर घटाना",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "पहले प्लेबैक अटका था, इसलिए स्मार्ट पिक्चर अब इस कंप्यूटर पर उस तरह के वीडियो के लिए हल्का चलता है।",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "अगर कोई वीडियो अटकता है, तो स्मार्ट पिक्चर उस तरह के वीडियो के लिए हल्का चलता है और इसे याद रखता है।",
  Finishing: "फ़िनिशिंग",
  "Adaptive sharpening, tuned for each resolution.": "अडैप्टिव शार्पनिंग, हर रिज़ॉल्यूशन के लिए ट्यून की गई।",
  "Thinner anime lines": "एनीमे की पतली रेखाएँ",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "अपस्केलिंग के बाद लाइन आर्ट को बारीक बनाता है। केवल एनीमे, मूल जैसे लुक के साथ।",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "ये विकल्प Chinna95P के mpv-anime-build का अनुसरण करते हैं, और उसकी ट्यून की गई शेडर फ़ाइलें इस्तेमाल होती हैं।",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "स्मार्ट पिक्चर चालू है और शेडर खुद चुनता है। जब तक आप इसे बंद नहीं करते, यहाँ के विकल्प रुके रहते हैं।",
  "Running lighter": "हल्का चल रहा है",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "mpv प्रोफ़ाइल अधिकतम क्वालिटी होने पर, स्मार्ट पिक्चर चलते समय अपने खुद के स्केलर और डीबैंडिंग इस्तेमाल करता है।",
  "shaders.load.light": "हल्का",
  "shaders.load.quality": "क्वालिटी",
  "shaders.load.heavy": "भारी",
  "shaders.strength.light": "हल्की",
  "shaders.strength.balanced": "संतुलित",
  "shaders.strength.max": "अधिकतम",
  "shaders.variant.light": "हल्का",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "PQ (HDR10) स्रोतों के लिए, शेडर पाइपलाइन के रूप में उच्च गुणवत्ता वाली HDR से SDR टोन और गैमट मैपिंग। इसे Harbor की बिल्ट-इन टोन-मैपिंग की जगह इस्तेमाल करें। पहले बिल्ट-इन HDR से SDR कन्वर्ज़न बंद करें, यह इसके साथ नहीं चल सकता। इसे gpu-next रेंडरर चाहिए, इसलिए यह Windows पर भरोसेमंद है और macOS पर जाँचा नहीं गया है।",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "macOS पर अभी जाँचा नहीं गया है। इसे gpu-next रेंडरर चाहिए, जो Windows पर भरोसेमंद है।",
  "Shader files": "शेडर फ़ाइलें",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "डाउनलोड हो चुका है और इस्तेमाल के लिए तैयार है। लेखक का नया वर्शन पाने के लिए फिर से डाउनलोड करें।",
  "Light on the graphics card.": "ग्राफ़िक्स कार्ड पर हल्का लोड।",
  "Moderate load on the graphics card.": "ग्राफ़िक्स कार्ड पर मध्यम लोड।",
  "Heavy on the graphics card.": "ग्राफ़िक्स कार्ड पर भारी लोड।",
  "Applies to live action when you play it.": "लाइव एक्शन चलाते समय उस पर लागू होता है।",
};

export default smartPicture;
