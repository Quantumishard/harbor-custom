const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "无法连接到一个来源",
  "{n} sources couldn't be reached": "无法连接到 {n} 个来源",
  "No source played": "没有来源可以播放",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor 已尝试为 {title} 找到的来源，但都无法播放。",
  "No source starts by itself": "没有会自动开始的来源",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor 找到了 {title} 的来源，但没有一个会在不询问的情况下开始播放。你可以自己选择一个。",
  "No addon has a source for {title}.": "没有插件提供 {title} 的来源。",
  "Often it is one of these:": "常见原因有：",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Debrid 密钥（TorBox、Real-Debrid 等）缺失或已过期。",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "未安装视频流插件（Torrentio、Comet、MediaFusion）。",
  "The title is too new, and no source has it yet.": "此条目太新，还没有任何来源。",
  "Open the source list": "打开来源列表",
  "Searching streams": "正在搜索视频流",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid、TorBox、AllDebrid 和 Premiumize 有时会短暂中断，期间不提供链接。请等待几分钟后重试，或查看你所用服务的状态页面。",
  "Auto-play peer-to-peer sources from now on": "今后自动播放 P2P 来源",
  "Stream via P2P": "通过 P2P 播放",
  "Back to sources": "返回来源列表",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "你的 Debrid 服务处理此种子时出现问题。请选择其他来源或重试。",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "你的 Debrid 服务无法为此文件提供可播放的链接。请选择其他来源或重试。",
  "blocked by the network policy": "被网络策略阻止",
  "timed out": "已超时",
  "returned an error": "返回错误",
  "couldn't be reached": "无法连接",
  "Sources unavailable": "来源不可用",
  "The service refused the request, so there was nothing for the plugin to return.":
    "该服务拒绝了请求，因此插件没有可返回的内容。",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "种子已在设置中停用。未缓存的视频流只有来自 Debrid 服务或直接链接时才能播放。",
  "Switch quality": "切换画质",
  "Quality labels come from addons": "画质标签由插件提供",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "分辨率以插件提供的为准，而有些插件会标错。仍在影院上映的电影若标为 1080p 或 4K，往往是影院偷录版。Harbor 会把明显不符的来源排得更靠后。如果第一个来源看起来不对，请从列表中选择另一个。",
  "{name} could not be reached": "无法连接到 {name}",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "因此 Harbor 无法确定此条目是否有来源。请稍后重试。",
  "Still waiting for {names}": "仍在等待 {names}",
  "wrong title": "条目不符",
  "Cam Recording": "影院偷录",
  "Standard Def": "标清",
  "Theater Capture": "影院录制",
  "Show {language} only": "只显示 {language}",
  "{language} only · +{n}": "仅 {language} · +{n}",
};

export default pickerWords;
