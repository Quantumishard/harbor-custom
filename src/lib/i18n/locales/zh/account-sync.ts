const accountSync: Record<string, string> = {
  "Bring your profiles, sign-ins and API keys to this TV.":
    "将你的个人资料、登录状态和 API 密钥带到这台电视上。",
  "Bringing your things over": "正在传输你的数据",
  "Harbor sync": "Harbor 同步",
  "The same Harbor on every device you sign in on.": "在您登录的每台设备上使用同一个 Harbor。",
  "Sync this device": "同步此设备",
  "Sync sign-ins": "同步登录状态",
  "Sync paid API keys": "同步付费 API 密钥",
  "sync.setupHint": "将你的个人资料、登录状态和 API 密钥同步到此设备。",
  "sync.tmdbNotice": "开启 API 密钥同步后，Harbor 账户会将此密钥共享给你的其他设备。",
  "sync.stremioNotice":
    "开启登录同步后，Harbor 账户会将此次登录状态共享给你的其他设备，无需共享密码。",
  "sync.deviceHint":
    "同步个人资料、列表、阅读进度和设置。密码、个人资料 PIN、Trakt 客户端密钥、Cloudflare 令牌和其他登录信息只保留在此设备上。付费密钥也只保留在此设备上，除非你开启相应的同步。",
  "sync.signInsHint":
    "通过 Harbor 账户与其他设备共享 Stremio、Trakt、AniList、MyAnimeList 和 Simkl 的登录状态，不共享密码。关闭后会从账户中移除这些登录信息，设备仍保持登录。",
  "sync.paidHint":
    "共享 debrid 和 AI 等服务的付费密钥。关闭后会从账户中移除密钥，设备上的密钥仍会保留。",
  "sync.paidWarning":
    "使用这些密钥可能产生费用。登录此 Harbor 账户下任一个人资料的用户都能使用这些密钥。Harbor 服务器会加密保存密钥。",
  "Sync API keys": "同步 API 密钥",
  "Shares your keys for TMDB, ratings, subtitles and similar services with your other devices through your Harbor account. Turning this off removes them from the account, not from your devices.":
    "通过你的 Harbor 账户，与其他设备共享 TMDB、评分、字幕及类似服务的密钥。关闭后，密钥会从账户中移除，但仍保留在你的设备上。",
  "devices.syncPairings": "自动配对我的设备",
  "devices.syncPairingsHint": "登录您 Harbor 账户的设备会相互配对，并在处于同一网络时连接。",
  "Settings on other devices": "其他设备上的设置",
  "Computers, phones and TVs each keep their own theme, layout and player settings.":
    "电脑、手机和电视各自保留自己的主题、布局和播放器设置。",
  "Apply to all devices": "应用到所有设备",
  "Gives your other computers, phones and TVs all settings of this device.":
    "将此设备的所有设置应用到您的其他电脑、手机和电视。",
  "Apply to all devices?": "应用到所有设备？",
  "Your other computers, phones and TVs take over these settings from this device. You can undo this under Account, Sync.":
    "您的其他电脑、手机和电视将采用此设备的这些设置。您可以在“账户”的“同步”中撤销。",
  "Applied to all devices": "已应用到所有设备",
  "Undo apply to all devices": "撤销应用到所有设备",
  "Press again to replace the settings of your other devices": "再按一次以替换其他设备的设置",
  "Use this page on all your devices": "在所有设备上使用此页设置",
  "Covers everything under {page}. Computers, phones and TVs keep these settings separately.":
    "包括“{page}”下的所有内容。电脑、手机和电视分别保存这些设置。",
  "Copy settings to this device": "将设置复制到此设备",
  "Copy settings to this device?": "将设置复制到此设备？",
  "Uses the settings of your other kind of device here.": "在此处使用您另一类设备的设置。",
  "Your Harbor account has settings from another kind of device. Copy its theme, layout and player settings, or keep what this device has.":
    "您的 Harbor 账户中有另一类设备的设置。您可以复制其主题、布局和播放器设置，或保留此设备的设置。",
  "Copy settings from: {device}": "复制设置自：{device}",
  "Settings copied": "设置已复制",
  "Settings restored": "设置已恢复",
  "Earlier settings of this device": "此设备之前的设置",
  "Replaced on {date}.": "已于 {date} 替换。",
  "Restore earlier settings": "恢复之前的设置",
  Computers: "电脑",
  Phones: "手机",
  TVs: "电视",
  "Sync is off on this device.": "此设备的同步已关闭。",
  "Sign in to your Harbor account to sync.": "登录您的 Harbor 账户以进行同步。",
  "Could not reach Harbor. Your changes are kept and sync later.":
    "无法连接 Harbor。您的更改已保留，稍后会同步。",
  "Some lists are too long to sync. They stay on this device.":
    "部分列表过长，无法同步，将保留在此设备上。",
  "Pair my devices automatically": "自动配对我的设备",
  "devices.unpaired": "已取消配对。请先忘记该设备，然后重新配对。",
  "devices.connectionsOff": "连接已关闭",
  "devices.accountPaired": "已通过您的 Harbor 账户配对",
  "devices.accountPairedOn": "已于 {date} 通过您的 Harbor 账户配对",
  "devices.forgetHere": "在此设备上忘记",
  "devices.forgetEverywhere": "在我的所有设备上忘记",
  "devices.forgetEverywhereHint":
    "适用于丢失或出售的设备：在您重新配对之前，您的任何设备都不会连接它。",
};

export default accountSync;
