const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "1件のソースに接続できませんでした",
  "{n} sources couldn't be reached": "{n}件のソースに接続できませんでした",
  "No source played": "再生できるソースがありませんでした",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harborは{title}で見つかったソースを試しましたが、どれも再生できませんでした。",
  "No source starts by itself": "自動で始まるソースがありません",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harborは{title}のソースを見つけましたが、確認なしで再生するものはありません。ご自身で選べます。",
  "No addon has a source for {title}.": "{title}のソースがあるアドオンはありません。",
  "Often it is one of these:": "よくある原因：",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "デブリッドのキー（TorBox、Real-Debridなど）がないか、期限が切れています。",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "ストリームアドオン（Torrentio、Comet、MediaFusion）がインストールされていません。",
  "The title is too new, and no source has it yet.":
    "作品が新しすぎて、まだどのソースにもありません。",
  "Open the source list": "ソース一覧を開く",
  "Searching streams": "ストリームを検索中",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid、TorBox、AllDebrid、Premiumizeでは、リンクを返さない短い障害が時々起こります。数分待ってからもう一度試すか、お使いのサービスのステータスページを確認してください。",
  "Auto-play peer-to-peer sources from now on": "今後はピアツーピアのソースを自動再生する",
  "Stream via P2P": "P2Pで再生",
  "Back to sources": "ソース一覧に戻る",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "デブリッドでこのトレントに問題が発生しました。別のソースを選ぶか、もう一度お試しください。",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "デブリッドがこのファイルの再生可能なリンクを作成できませんでした。別のソースを選ぶか、もう一度お試しください。",
  "blocked by the network policy": "ネットワークポリシーによりブロック",
  "timed out": "タイムアウト",
  "returned an error": "エラーを返しました",
  "couldn't be reached": "接続できません",
  "Sources unavailable": "ソースを利用できません",
  "The service refused the request, so there was nothing for the plugin to return.":
    "サービスがリクエストを拒否したため、プラグインが返せるものがありませんでした。",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "設定でトレントが無効になっています。キャッシュされていないストリームは、デブリッドサービスか直接リンクのものだけ再生できます。",
  "Switch quality": "画質を切り替える",
  "Quality labels come from addons": "画質の表示はアドオンによるものです",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "解像度はアドオンが示した値で、間違っているものもあります。まだ劇場公開中の映画で1080pや4Kとあるものは、劇場で録画されたものであることがよくあります。Harborは明らかに合わないものを下位にします。最初のソースがおかしいと思ったら、一覧から別のものを選んでください。",
  "{name} could not be reached": "{name}に接続できませんでした",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "そのため、この作品のソースがあるかどうかを確認できません。しばらくしてからもう一度お試しください。",
  "Still waiting for {names}": "{names}の応答を待っています",
  "wrong title": "別の作品",
  "Cam Recording": "劇場での録画",
  "Standard Def": "標準画質",
  "Theater Capture": "劇場撮影",
  "Show {language} only": "{language}のみ表示",
  "{language} only · +{n}": "{language}のみ · +{n}",
};

export default pickerWords;
