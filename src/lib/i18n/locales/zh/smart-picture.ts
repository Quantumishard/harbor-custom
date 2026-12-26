// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "正在等待视频尺寸",
  "8K video: nothing to add": "8K 视频：无需添加任何处理",
  "Shader files are missing. Open Settings, Shaders.": "缺少着色器文件。请打开“设置”中的“着色器”。",
  "Film or series": "电影或剧集",
  "Full chain": "完整链",
  "Lighter upscaler": "较轻的放大器",
  "No upscaler": "不使用放大器",
  "Sharpen only": "仅锐化",
  "Smart picture": "智能画质",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "如需自行选择着色器，请在“设置”的“着色器”中关闭智能画质。",
  Faithful: "忠实原画",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "保持画面原貌：神经网络放大器、轻度修复和更细的线条。",
  Stylized: "风格化",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "将动漫交给 Anime4K 处理，使用“动画着色器”中选择的预设。更锐利，处理痕迹更明显。",
  "No neural upscaler. For laptops and older graphics cards.":
    "不使用神经网络放大器。适合笔记本电脑和较旧的显卡。",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "较轻的神经网络放大器。可在大多数显卡上运行。",
  "The full chain. Needs a strong graphics card.": "完整链。需要性能强劲的显卡。",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor 会自动为每个视频选择着色器：动漫一套，电影和剧集一套，并与视频分辨率相匹配。",
  "Enable Smart picture": "启用智能画质",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "只需下载一次所需的着色器文件。开启期间，你自己的 Anime4K 和着色器选择会暂停。",
  "Downloading the shader files...": "正在下载着色器文件…",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "已暂停：mpv 配置方案设为“低性能电脑流畅优先”。",
  "Resting: videos open in an external player.": "已暂停：视频在外部播放器中打开。",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "已暂停：RTX Video Super Resolution 已开启，并自行放大视频。",
  "Anime4K, fast": "Anime4K，快速",
  Upscaler: "放大器",
  "Anime look": "动漫风格",
  Strength: "强度",
  "Automatic step-down": "自动降级",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "之前播放出现卡顿，因此智能画质现在会在这台电脑上以较轻的方式处理该类视频。",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "如果视频卡顿，智能画质会以较轻的方式处理该类视频，并记住这一设置。",
  Finishing: "收尾处理",
  "Adaptive sharpening, tuned for each resolution.": "自适应锐化，针对每种分辨率调校。",
  "Thinner anime lines": "更细的动漫线条",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "放大后让线条更纤细。仅限动漫，且使用忠实原画风格时生效。",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "这些选择遵循 Chinna95P 的 mpv-anime-build，并使用其调校过的着色器文件。",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "智能画质已开启并自动选择着色器。在你将其关闭之前，这里的选择会暂停。",
  "Running lighter": "以较轻方式运行",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "mpv 配置方案为“最高画质”时，智能画质在运行期间会使用自己的缩放器和去色带设置。",
  "shaders.load.light": "低负载",
  "shaders.load.quality": "画质",
  "shaders.load.heavy": "高负载",
  "shaders.strength.light": "轻量",
  "shaders.strength.balanced": "均衡",
  "shaders.strength.max": "最高",
  "shaders.variant.light": "轻量",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "以着色器管线实现的高质量 HDR 转 SDR 色调与色域映射，适用于 PQ (HDR10) 片源。请用它代替 Harbor 的内置色调映射。请先关闭内置的 HDR 转 SDR 转换，两者无法同时运行。需要 gpu-next 渲染器，因此在 Windows 上稳定可靠，在 macOS 上尚未验证。",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "尚未在 macOS 上验证。需要 gpu-next 渲染器，该渲染器在 Windows 上稳定可靠。",
  "Shader files": "着色器文件",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "已下载，可以使用。重新下载可获取作者发布的较新版本。",
  "Light on the graphics card.": "对显卡的负载较轻。",
  "Moderate load on the graphics card.": "对显卡的负载中等。",
  "Heavy on the graphics card.": "对显卡的负载较重。",
  "Applies to live action when you play it.": "播放真人版时应用。",
};

export default smartPicture;
