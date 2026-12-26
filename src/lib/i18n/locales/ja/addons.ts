const addons: Record<string, string> = {
  "Installing…": "インストール中…",
  "Search addons": "アドオンを検索",
  "Turn {name} off": "{name}をオフにする",
  "Turn {name} on": "{name}をオンにする",
  "View details": "詳細を見る",
  "Debrid required": "debridが必要",
  "Click to open {name}'s setup page. Pick your options, then copy the install link it gives you and paste it below to update the addon.":
    "クリックして{name}の設定ページを開きます。オプションを選び、表示されたインストールリンクをコピーして下に貼り付けると、アドオンが更新されます。",
  "Click to open {name}'s setup page in Harbor's built-in browser. Pick your options. When you click Install on their page, Harbor catches the link automatically and updates the addon.":
    "クリックしてHarbor内蔵ブラウザで{name}の設定ページを開きます。オプションを選んでください。ページ上の「インストール」をクリックすると、Harborがリンクを自動取得してアドオンを更新します。",
  'Heads-up: a few addons (like AIOStatus) don\'t pre-fill from the URL. If the form loads blank, paste the existing manifest URL into their "Import from URL" field to restore your settings.':
    "注意: 一部のアドオン（AIOStatusなど）では、URLから設定が自動入力されません。フォームが空の場合は、既存のマニフェストURLを「URLからインポート」欄に貼り付けて設定を復元してください。",
  "Looks like a re-configure of {name}. We'll replace the existing entry so you don't end up with two copies.":
    "{name}の再設定のようです。重複しないよう、既存の項目を置き換えます。",
  "Updating {name}": "{name}を更新中",
  "Installing {name}": "{name}をインストール中",
  "Rate on stremio-addons.net": "stremio-addons.netで評価",
  "Stremio link copied": "Stremioリンクをコピーしました",
  "Manifest URL copied": "マニフェストURLをコピーしました",
  "Stremio addon, packaged into Harbor's catalog.": "StremioアドオンをHarborのカタログに収録。",
  "Catalogs & metadata": "カタログとメタデータ",
  "From stremio-addons.net": "stremio-addons.netより",
  "Show full documentation": "ドキュメントをすべて表示",
  "View more": "もっと見る",
  "Organize addons": "アドオンを並べ替える",
  "Back to addons": "アドオンに戻る",
  "This order drives your catalog rows and the default stream order. A stream priority set in Settings overrides it for streams.":
    "この並び順がカタログの行とデフォルトのストリーム順に反映されます。設定でストリームの優先順位を指定している場合は、そちらが優先されます。",
  "Save order": "並び順を保存",
  "Couldn't load your Stremio collection. Nothing can be reordered safely without it.":
    "Stremioコレクションを読み込めませんでした。安全に並べ替えるにはコレクションが必要です。",
  "Go back": "戻る",
  "Reload list": "リストを再読み込み",
  "Something unexpected went wrong. Nothing may have been written. Retry to re-check.":
    "予期しないエラーが発生しました。変更が書き込まれていない可能性があります。再試行して確認してください。",
  "Backed up. The current account order is saved in the Backups panel.":
    "バックアップしました。現在のアカウントの並び順は「バックアップ」パネルに保存されています。",
  "Backup loaded into the editor. Addons added since stay at the end. Nothing changes until you press Save.":
    "バックアップをエディターに読み込みました。その後追加されたアドオンは末尾に残ります。「保存」を押すまで変更は反映されません。",
  "Your Stremio account": "Stremioアカウント",
  "This order syncs to every Stremio app signed into this account.":
    "この並び順は、このアカウントでログインしているすべてのStremioアプリに同期されます。",
  "No addons are synced to this account yet.":
    "このアカウントにはまだアドオンが同期されていません。",
  "On this device only": "このデバイスのみ",
  "These live in Harbor on this computer and never touch your account.":
    "これらはこのパソコンのHarbor内に保存され、アカウントには一切反映されません。",
  "On this device": "このデバイス上",
  "Sign in to Stremio to organize the addons synced to your account.":
    "アカウントに同期されたアドオンを並べ替えるには、Stremioにログインしてください。",
  "Good to know": "知っておきたいこと",
  "Number 1 answers first when you press Play, unless Settings has a stream priority.":
    "再生を押すと、1番のアドオンが最初にストリームを返します。ただし、設定でストリームの優先順位を指定している場合はそちらが優先されます。",
  "The order also decides which addon's rows win on your Home screen.":
    "この並び順によって、ホーム画面でどのアドオンの行が優先表示されるかも決まります。",
  "Nothing changes until you press Save. Leaving this page discards edits.":
    "「保存」を押すまで変更は反映されません。このページを離れると編集内容は破棄されます。",
  "The Backups button at the top keeps your last five orders. One click restores any of them.":
    "上部の「バックアップ」ボタンには、直近5件の並び順が保存されます。どれでもワンクリックで復元できます。",
  "Harbor double-checks with Stremio after saving, so a half-written order can't slip through.":
    "保存後にHarborがStremioでも再確認するため、並び順が不完全な状態で保存されることはありません。",
  "Drag to reorder": "ドラッグして並べ替え",
  "Couldn't save: the reordered list failed safety validation. Nothing was written.":
    "保存できませんでした。並べ替えたリストが安全性チェックに合格しなかったため、何も書き込まれていません。",
  "Couldn't reach Stremio to confirm your collection. Nothing was written.":
    "コレクションを確認するためStremioに接続できませんでした。何も書き込まれていません。",
  "Your addon collection changed on another device. Nothing was written.":
    "別のデバイスでアドオンコレクションが変更されました。何も書き込まれていません。",
  "Stremio didn't confirm the save. Your collection may be unchanged. Retry will re-check before writing again.":
    "Stremioで保存を確認できませんでした。コレクションは変更されていない可能性があります。再試行すると、もう一度書き込む前に再確認します。",
  "Saved, but Harbor couldn't confirm the new order. Retry to re-check.":
    "保存しましたが、Harborで新しい並び順を確認できませんでした。再試行して確認してください。",
  "Stremio reports a different order than was saved.":
    "Stremioで確認された並び順が、保存した並び順と異なります。",
  "A safety copy of your addon order. One is saved automatically before Harbor writes any change, and you can save one yourself any time. The five most recent are kept.":
    "アドオンの並び順を保護するためのバックアップです。Harborが変更を書き込む前に自動で保存され、いつでも手動で保存できます。直近5件が保持されます。",
  "Back up current order": "現在の並び順をバックアップ",
  "No backups yet. Press the button above to save your first one.":
    "バックアップはまだありません。上のボタンを押して最初のバックアップを保存してください。",
  "{names} +{n} more": "{names}、ほか{n}件",
  "See all ({n})": "すべて表示（{n}）",
  "Untitled addon": "名称未設定のアドオン",
  "Paste manifest URL or stremio:// link": "マニフェストURLまたはstremio://リンクを貼り付け",
  "Install from URL: paste any manifest or stremio:// link":
    "URLからインストール: マニフェストURLまたはstremio://リンクを貼り付け",
  "Click below to open {name}'s setup page. Pick your options, then copy the install link it gives you and paste it below to update the addon.":
    "下をクリックして{name}の設定ページを開きます。オプションを選び、表示されたインストールリンクをコピーして下に貼り付けると、アドオンを更新できます。",
  "Click below to open {name}'s setup page in Harbor's built-in browser. Pick your options. When you click Install on their page, Harbor catches the link automatically and updates the addon.":
    "下をクリックして、Harborの内蔵ブラウザで{name}の設定ページを開きます。オプションを選んでください。そのページで「インストール」をクリックすると、Harborがリンクを自動的に取得してアドオンを更新します。",
  "Essential addons": "必須アドオン",
  "Start here. The ones almost everyone has.":
    "まずはこちら。ほとんどの人が使っているアドオンです。",
  "Best for debrid": "debridに最適",
  "Cached on Real-Debrid, TorBox, AllDebrid. Instant play.":
    "Real-Debrid、TorBox、AllDebridにキャッシュ済み。すぐに再生できます。",
  "Free torrent + usenet": "無料のトレント + Usenet",
  "No subscription needed. Quality varies.":
    "サブスクリプションは不要です。品質にはばらつきがあります。",
  "Anime done right": "アニメを快適に",
  "Kitsu IDs, fansub-friendly, season-aware.":
    "Kitsu ID対応、ファンサブ対応、シーズンも正確に認識。",
  "Proper search across providers, foreign-language coverage.":
    "複数のプロバイダーを横断して高精度に検索。外国語コンテンツにも対応。",
  "Better posters, ratings, episode info.": "より高品質なポスター、評価、エピソード情報。",
  "Sports & live TV": "スポーツとライブTV",
  "Live streams that actually work.": "確実に再生できるライブ配信。",
  "Power tools": "上級者向けツール",
  "Quality-of-life upgrades. Sync, ratings, trailers.": "さらに便利に。同期、評価、予告編に対応。",
  "NSFW. Hidden until enabled.": "NSFW。有効にするまで非表示です。",
};

export default addons;
