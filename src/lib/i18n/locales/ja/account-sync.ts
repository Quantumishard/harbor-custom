const accountSync: Record<string, string> = {
  "Bring your profiles, sign-ins and API keys to this TV.":
    "プロフィール、ログイン情報、API キーをこのテレビに引き継ぎます。",
  "Bringing your things over": "データを引き継いでいます",
  "Harbor sync": "Harbor の同期",
  "The same Harbor on every device you sign in on.":
    "サインインしたすべてのデバイスで同じ Harbor を使えます。",
  "Sync this device": "このデバイスを同期",
  "Sync sign-ins": "ログインを同期",
  "Sync paid API keys": "有料 API キーを同期",
  "sync.setupHint": "このデバイスにプロフィール、サインイン情報、API キーを引き継ぎます。",
  "sync.tmdbNotice":
    "API キーの同期がオンの場合、Harbor アカウントを通じて他のデバイスでもこのキーを利用できます。",
  "sync.stremioNotice":
    "サインインの同期がオンの場合、Harbor アカウントを通じてパスワードを共有せずに他のデバイスでもこのサインインを利用できます。",
  "sync.deviceHint":
    "プロフィール、リスト、読書の進捗、設定を同期します。パスワード、プロフィールの PIN、Trakt のクライアントシークレット、Cloudflare トークン、その他のログイン情報はこの端末に残ります。有料キーも同期を有効にするまでこの端末だけに保存されます。",
  "sync.signInsHint":
    "Harbor アカウントを通じて Stremio、Trakt、AniList、MyAnimeList、Simkl のログイン状態を他の端末と共有します。パスワードは共有しません。オフにするとアカウントから削除され、端末ではログイン状態が続きます。",
  "sync.paidHint":
    "Debrid や AI などの有料キーを共有します。オフにするとキーはアカウントから削除され、端末には残ります。",
  "sync.paidWarning":
    "キーを使うと料金が発生する場合があります。この Harbor アカウントのどのプロフィールにログインした人でも使用できます。Harbor サーバーはキーを暗号化して保存します。",
  "Sync API keys": "API キーを同期",
  "Shares your keys for TMDB, ratings, subtitles and similar services with your other devices through your Harbor account. Turning this off removes them from the account, not from your devices.":
    "TMDB、評価、字幕などのサービスのキーを、Harbor アカウント経由で他のデバイスと共有します。オフにするとアカウントから削除されますが、デバイスには残ります。",
  "devices.syncPairings": "自分のデバイスを自動でペアリング",
  "devices.syncPairingsHint":
    "Harbor アカウントにサインインしたデバイス同士がペアリングされます。同じネットワークにあるときに接続します。",
  "Settings on other devices": "他のデバイスの設定",
  "Computers, phones and TVs each keep their own theme, layout and player settings.":
    "パソコン、スマートフォン、テレビは、テーマ、レイアウト、プレーヤーの設定をそれぞれ別に保存します。",
  "Apply to all devices": "すべてのデバイスに適用",
  "Gives your other computers, phones and TVs all settings of this device.":
    "このデバイスのすべての設定を、他のパソコン、スマートフォン、テレビに反映します。",
  "Apply to all devices?": "すべてのデバイスに適用しますか？",
  "Your other computers, phones and TVs take over these settings from this device. You can undo this under Account, Sync.":
    "他のパソコン、スマートフォン、テレビがこのデバイスの設定を引き継ぎます。「アカウント」の「同期」で元に戻せます。",
  "Applied to all devices": "すべてのデバイスに適用しました",
  "Undo apply to all devices": "すべてのデバイスへの適用を元に戻す",
  "Press again to replace the settings of your other devices":
    "もう一度押すと他のデバイスの設定を置き換えます",
  "Use this page on all your devices": "このページをすべてのデバイスで使う",
  "Covers everything under {page}. Computers, phones and TVs keep these settings separately.":
    "「{page}」のすべてが対象です。パソコン、スマートフォン、テレビはこれらの設定を別々に保存します。",
  "Copy settings to this device": "このデバイスに設定をコピー",
  "Copy settings to this device?": "このデバイスに設定をコピーしますか？",
  "Uses the settings of your other kind of device here.":
    "別の種類のデバイスの設定をここで使います。",
  "Your Harbor account has settings from another kind of device. Copy its theme, layout and player settings, or keep what this device has.":
    "Harbor アカウントに別の種類のデバイスの設定があります。そのテーマ、レイアウト、プレーヤーの設定をコピーするか、このデバイスの設定をそのまま使えます。",
  "Copy settings from: {device}": "設定のコピー元: {device}",
  "Settings copied": "設定をコピーしました",
  "Settings restored": "設定を復元しました",
  "Earlier settings of this device": "このデバイスの以前の設定",
  "Replaced on {date}.": "{date} に置き換えられました。",
  "Restore earlier settings": "以前の設定を復元",
  Computers: "パソコン",
  Phones: "スマートフォン",
  TVs: "テレビ",
  "Sync is off on this device.": "このデバイスでは同期がオフです。",
  "Sign in to your Harbor account to sync.":
    "同期するには Harbor アカウントにサインインしてください。",
  "Could not reach Harbor. Your changes are kept and sync later.":
    "Harbor に接続できませんでした。変更は保存され、後で同期されます。",
  "Some lists are too long to sync. They stay on this device.":
    "長すぎて同期できないリストがあります。それらはこのデバイスに残ります。",
  "Pair my devices automatically": "自分のデバイスを自動でペアリング",
  "devices.unpaired":
    "ペアリングが解除されています。削除してから、もう一度ペアリングしてください。",
  "devices.connectionsOff": "接続はオフです",
  "devices.accountPaired": "Harbor アカウントでペアリングしました",
  "devices.accountPairedOn": "{date} に Harbor アカウントでペアリング",
  "devices.forgetHere": "このデバイスで削除",
  "devices.forgetEverywhere": "すべての自分のデバイスで削除",
  "devices.forgetEverywhereHint":
    "紛失または売却したデバイス用です。もう一度ペアリングするまで、どのデバイスも接続しません。",
};

export default accountSync;
