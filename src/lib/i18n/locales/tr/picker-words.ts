const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "Bir kaynağa ulaşılamadı",
  "{n} sources couldn't be reached": "{n} kaynağa ulaşılamadı",
  "No source played": "Hiçbir kaynak oynatılamadı",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor, {title} için bulduğu kaynakları denedi ama hiçbiri oynatılamadı.",
  "No source starts by itself": "Hiçbir kaynak kendiliğinden başlamıyor",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor, {title} için kaynaklar buldu ama hiçbirini sormadan başlatmıyor. Birini kendiniz seçebilirsiniz.",
  "No addon has a source for {title}.": "Hiçbir eklentide {title} için kaynak yok.",
  "Often it is one of these:": "Nedeni çoğu zaman bunlardan biridir:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Bir debrid anahtarı (TorBox, Real-Debrid ve diğerleri) eksik veya süresi dolmuş.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Yüklü bir yayın eklentisi yok (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "Bu içerik çok yeni ve henüz hiçbir kaynakta yok.",
  "Open the source list": "Kaynak listesini aç",
  "Searching streams": "Yayınlar aranıyor",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid ve Premiumize zaman zaman bağlantı göndermedikleri kısa kesintiler yaşar. Birkaç dakika bekleyip yeniden deneyin ya da hizmetinizin durum sayfasına bakın.",
  "Auto-play peer-to-peer sources from now on": "P2P kaynaklarını bundan sonra otomatik oynat",
  "Stream via P2P": "P2P ile oynat",
  "Back to sources": "Kaynaklara dön",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Debrid hizmetiniz bu torrentle ilgili bir sorun yaşadı. Başka bir kaynak seçin veya yeniden deneyin.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Debrid hizmetiniz bu dosya için oynatılabilir bir bağlantı sağlayamadı. Başka bir kaynak seçin veya yeniden deneyin.",
  "blocked by the network policy": "ağ ilkesi tarafından engellendi",
  "timed out": "zaman aşımına uğradı",
  "returned an error": "hata döndürdü",
  "couldn't be reached": "ulaşılamadı",
  "Sources unavailable": "Kaynaklar kullanılamıyor",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Hizmet isteği reddetti, bu yüzden eklentinin döndüreceği bir şey yoktu.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Torrentler ayarlarda kapalı. Önbellekte olmayan yayınlar yalnızca bir debrid hizmetinden veya doğrudan bağlantıdan geliyorsa oynatılır.",
  "Switch quality": "Kaliteyi değiştir",
  "Quality labels come from addons": "Kalite etiketleri eklentilerden gelir",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "Çözünürlük, eklentinin bildirdiği değerdir ve bazı eklentiler yanılır. Hâlâ sinemada olan bir filmde 1080p veya 4K çoğu zaman sinemada yapılmış bir kayıttır. Harbor açık uyuşmazlıkları aşağıda sıralar. İlk kaynak tuhaf görünüyorsa listeden başka birini seçin.",
  "{name} could not be reached": "{name} adlı eklentiye ulaşılamadı",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Bu yüzden Harbor bu içeriğin kaynağı olup olmadığını bilemiyor. Birazdan yeniden deneyin.",
  "Still waiting for {names}": "Hâlâ bekleniyor: {names}",
  "wrong title": "yanlış içerik",
  "Cam Recording": "Sinema kaydı",
  "Standard Def": "Standart çözünürlük",
  "Theater Capture": "Sinema çekimi",
  "Show {language} only": "Yalnızca {language} göster",
  "{language} only · +{n}": "Yalnızca {language} · +{n}",
};

export default pickerWords;
