const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "एक स्रोत से संपर्क नहीं हो सका",
  "{n} sources couldn't be reached": "{n} स्रोतों से संपर्क नहीं हो सका",
  "No source played": "कोई स्रोत नहीं चला",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor ने {title} के लिए मिले स्रोत आज़माए, पर उनमें से कोई नहीं चला।",
  "No source starts by itself": "कोई स्रोत अपने आप शुरू नहीं होता",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor को {title} के लिए स्रोत मिले, पर ऐसा कोई नहीं जिसे वह बिना पूछे चलाए। आप खुद एक चुन सकते हैं।",
  "No addon has a source for {title}.": "किसी ऐडऑन में {title} के लिए स्रोत नहीं है।",
  "Often it is one of these:": "अक्सर वजह इनमें से एक होती है:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "डीब्रिड कुंजी (TorBox, Real-Debrid और अन्य) नहीं है या उसकी अवधि खत्म हो चुकी है।",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "कोई स्ट्रीम ऐडऑन इंस्टॉल नहीं है (Torrentio, Comet, MediaFusion)।",
  "The title is too new, and no source has it yet.": "यह शीर्षक बहुत नया है और अभी किसी स्रोत में नहीं है।",
  "Open the source list": "स्रोत सूची खोलें",
  "Searching streams": "स्ट्रीम खोजी जा रही हैं",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid और Premiumize में कभी-कभी थोड़ी देर की रुकावट आती है, जब वे लिंक नहीं भेजते। कुछ मिनट रुककर फिर कोशिश करें, या अपनी सेवा का स्थिति पेज देखें।",
  "Auto-play peer-to-peer sources from now on": "अब से पीयर-टू-पीयर स्रोत अपने आप चलाएँ",
  "Stream via P2P": "P2P से चलाएँ",
  "Back to sources": "स्रोतों पर वापस जाएँ",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "आपके डीब्रिड को इस टोरेंट में समस्या आई। कोई दूसरा स्रोत चुनें या फिर कोशिश करें।",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "आपका डीब्रिड इस फ़ाइल के लिए चलने वाला लिंक नहीं दे सका। कोई दूसरा स्रोत चुनें या फिर कोशिश करें।",
  "blocked by the network policy": "नेटवर्क नीति ने रोका",
  "timed out": "समय समाप्त",
  "returned an error": "त्रुटि मिली",
  "couldn't be reached": "संपर्क नहीं हो सका",
  "Sources unavailable": "स्रोत उपलब्ध नहीं हैं",
  "The service refused the request, so there was nothing for the plugin to return.":
    "सेवा ने अनुरोध ठुकरा दिया, इसलिए प्लगइन के पास लौटाने को कुछ नहीं था।",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "सेटिंग में टोरेंट बंद हैं। जो स्ट्रीम कैश में नहीं हैं, वे तभी चलेंगी जब वे डीब्रिड सेवा या सीधे लिंक से आएँ।",
  "Switch quality": "क्वालिटी बदलें",
  "Quality labels come from addons": "क्वालिटी के लेबल ऐडऑन से आते हैं",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "रिज़ॉल्यूशन वही है जो ऐडऑन बताता है, और कुछ ऐडऑन गलत होते हैं। जो फ़िल्म अभी सिनेमाघरों में है, उसका 1080p या 4K अक्सर सिनेमाघर में की गई रिकॉर्डिंग होता है। Harbor साफ़ तौर पर मेल न खाने वालों को नीचे रखता है। अगर पहला स्रोत अजीब लगे, तो सूची से कोई दूसरा चुनें।",
  "{name} could not be reached": "{name} से संपर्क नहीं हो सका",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "इसलिए Harbor नहीं बता सकता कि इस शीर्षक के स्रोत हैं या नहीं। थोड़ी देर में फिर कोशिश करें।",
  "Still waiting for {names}": "अभी भी इनका इंतज़ार है: {names}",
  "wrong title": "गलत शीर्षक",
  "Cam Recording": "सिनेमाघर की रिकॉर्डिंग",
  "Standard Def": "सामान्य क्वालिटी",
  "Theater Capture": "सिनेमाघर में रिकॉर्ड",
  "Show {language} only": "सिर्फ़ {language} दिखाएँ",
  "{language} only · +{n}": "सिर्फ़ {language} · +{n}",
};

export default pickerWords;
