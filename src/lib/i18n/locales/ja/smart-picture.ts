// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "動画サイズの取得を待っています",
  "8K video: nothing to add": "8K動画：追加する処理はありません",
  "Shader files are missing. Open Settings, Shaders.":
    "シェーダーファイルが見つかりません。「設定」の「シェーダー」を開いてください。",
  "Film or series": "映画・シリーズ",
  "Full chain": "フルチェーン",
  "Lighter upscaler": "軽量アップスケーラー",
  "No upscaler": "アップスケーラーなし",
  "Sharpen only": "シャープ化のみ",
  "Smart picture": "スマートピクチャー",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "シェーダーを自分で選ぶには、「設定」の「シェーダー」でスマートピクチャーをオフにしてください。",
  Faithful: "忠実",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "絵をそのまま保ちます：ニューラルアップスケーラー、控えめな復元、細い線。",
  Stylized: "スタイライズ",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "アニメをAnime4Kに任せ、「アニメ用シェーダー」で選んだプリセットを使います。よりシャープで、加工が強めです。",
  "No neural upscaler. For laptops and older graphics cards.":
    "ニューラルアップスケーラーなし。ノートPCや古いグラフィックカード向けです。",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "軽量なニューラルアップスケーラー。ほとんどのグラフィックカードで動作します。",
  "The full chain. Needs a strong graphics card.":
    "フルチェーン。高性能なグラフィックカードが必要です。",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harborが動画ごとにシェーダーを自動で選びます。アニメ用と映画・シリーズ用のセットを、動画の解像度に合わせて使い分けます。",
  "Enable Smart picture": "スマートピクチャーを有効にする",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "必要なシェーダーファイルを一度だけダウンロードします。オンの間は、自分で選んだAnime4Kとシェーダーの設定は休止します。",
  "Downloading the shader files...": "シェーダーファイルをダウンロード中...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "休止中：mpvプロファイルが「低スペックPCでも滑らか」に設定されています。",
  "Resting: videos open in an external player.": "休止中：動画は外部プレーヤーで開きます。",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "休止中：RTX Video Super Resolutionがオンで、動画を自動でアップスケールしています。",
  "Anime4K, fast": "Anime4K（高速）",
  Upscaler: "アップスケーラー",
  "Anime look": "アニメの仕上がり",
  Strength: "強さ",
  "Automatic step-down": "自動で負荷を下げる",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "以前に再生がカクついたため、このコンピューターではその種類の動画に対してスマートピクチャーを軽めに動作させています。",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "動画がカクつくと、スマートピクチャーはその種類の動画で軽めに動作し、その設定を記憶します。",
  Finishing: "仕上げ",
  "Adaptive sharpening, tuned for each resolution.":
    "解像度ごとに調整されたアダプティブシャープ化。",
  "Thinner anime lines": "アニメの線を細くする",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "アップスケール後に線画を細くします。アニメのみ、忠実な仕上がりのときに使われます。",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "選択はChinna95Pのmpv-anime-buildに従い、その調整済みシェーダーファイルを使用します。",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "スマートピクチャーがオンで、シェーダーを自動で選んでいます。オフにするまで、ここでの設定は休止します。",
  "Running lighter": "軽めに動作中",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "mpvプロファイルが「最高画質」のとき、スマートピクチャーは動作中、独自のスケーラーとデバンド設定を使います。",
  "shaders.load.light": "低負荷",
  "shaders.load.quality": "画質",
  "shaders.load.heavy": "高負荷",
  "shaders.strength.light": "軽量",
  "shaders.strength.balanced": "バランス",
  "shaders.strength.max": "最大",
  "shaders.variant.light": "軽量",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "PQ（HDR10）ソース向けの、シェーダーパイプラインによる高品質なHDRからSDRへのトーンマッピングと色域マッピングです。Harbor内蔵のトーンマッピングの代わりに使用してください。先に内蔵のHDRからSDRへの変換をオフにしてください。同時には動作しません。gpu-nextレンダラーが必要なため、Windowsでは安定して動作しますが、macOSでは未検証です。",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "macOSではまだ検証されていません。gpu-nextレンダラーが必要で、Windowsでは安定して動作します。",
  "Shader files": "シェーダーファイル",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "ダウンロード済みで、すぐに使用できます。作者による新しいバージョンを入手するには、再ダウンロードしてください。",
  "Light on the graphics card.": "グラフィックカードへの負荷は軽めです。",
  "Moderate load on the graphics card.": "グラフィックカードへの負荷は中程度です。",
  "Heavy on the graphics card.": "グラフィックカードへの負荷は高めです。",
  "Applies to live action when you play it.": "実写の再生時に適用されます。",
};

export default smartPicture;
