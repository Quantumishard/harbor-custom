// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "동영상 크기를 기다리는 중",
  "8K video: nothing to add": "8K 동영상: 추가할 것이 없습니다",
  "Shader files are missing. Open Settings, Shaders.":
    "셰이더 파일이 없습니다. 설정, 셰이더를 여세요.",
  "Film or series": "영화 또는 시리즈",
  "Full chain": "전체 체인",
  "Lighter upscaler": "가벼운 업스케일러",
  "No upscaler": "업스케일러 없음",
  "Sharpen only": "선명화만",
  "Smart picture": "스마트 화질",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "셰이더를 직접 선택하려면 설정, 셰이더에서 스마트 화질을 끄세요.",
  Faithful: "원본 충실",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "그림을 있는 그대로 유지합니다: 신경망 업스케일러, 부드러운 복원, 더 가는 선.",
  Stylized: "스타일화",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "애니메이션을 Anime4K에 맡기고, 애니메이션 셰이더에서 선택한 프리셋을 사용합니다. 더 선명하고 더 많이 가공됩니다.",
  "No neural upscaler. For laptops and older graphics cards.":
    "신경망 업스케일러 없음. 노트북과 구형 그래픽 카드용입니다.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "더 가벼운 신경망 업스케일러. 대부분의 그래픽 카드에서 작동합니다.",
  "The full chain. Needs a strong graphics card.": "전체 체인. 고성능 그래픽 카드가 필요합니다.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor가 동영상마다 셰이더를 알아서 고릅니다. 애니메이션용 한 세트, 영화와 시리즈용 한 세트를 동영상 해상도에 맞춰 사용합니다.",
  "Enable Smart picture": "스마트 화질 사용",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "필요한 셰이더 파일을 한 번만 다운로드합니다. 켜져 있는 동안 직접 고른 Anime4K 및 셰이더 설정은 쉬게 됩니다.",
  "Downloading the shader files...": "셰이더 파일 다운로드 중...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "쉬는 중: mpv 프로필이 저사양 PC에서 부드럽게로 설정되어 있습니다.",
  "Resting: videos open in an external player.": "쉬는 중: 동영상이 외부 플레이어에서 열립니다.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "쉬는 중: RTX Video Super Resolution이 켜져 있어 동영상을 직접 업스케일합니다.",
  "Anime4K, fast": "Anime4K, 빠름",
  Upscaler: "업스케일러",
  "Anime look": "애니메이션 스타일",
  Strength: "강도",
  "Automatic step-down": "자동 단계 낮춤",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "이전에 재생이 끊겨서, 이 컴퓨터에서는 해당 종류의 동영상에 스마트 화질이 더 가볍게 작동합니다.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "동영상이 끊기면 스마트 화질이 해당 종류의 동영상에서 더 가볍게 작동하고 이를 기억합니다.",
  Finishing: "마무리",
  "Adaptive sharpening, tuned for each resolution.": "해상도별로 조정된 적응형 선명화.",
  "Thinner anime lines": "더 가는 애니메이션 선",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "업스케일 후 선화를 더 가늘게 만듭니다. 애니메이션 전용이며, 원본 충실 스타일에서만 적용됩니다.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "선택 기준은 Chinna95P의 mpv-anime-build를 따르며, 그 빌드의 조정된 셰이더 파일을 사용합니다.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "스마트 화질이 켜져 있어 셰이더를 알아서 고릅니다. 끄기 전까지 여기의 선택은 쉬게 됩니다.",
  "Running lighter": "가볍게 작동 중",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "mpv 프로필이 최고 화질일 때, 스마트 화질은 작동하는 동안 자체 스케일러와 디밴딩 설정을 사용합니다.",
  "shaders.load.light": "저부하",
  "shaders.load.quality": "화질",
  "shaders.load.heavy": "고부하",
  "shaders.strength.light": "경량",
  "shaders.strength.balanced": "균형",
  "shaders.strength.max": "최대",
  "shaders.variant.light": "경량",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "PQ(HDR10) 소스를 위한 셰이더 파이프라인 방식의 고품질 HDR-SDR 톤 및 색 영역 매핑입니다. Harbor의 내장 톤 매핑 대신 사용하세요. 먼저 내장 HDR-SDR 변환을 끄세요. 함께 실행할 수 없습니다. gpu-next 렌더러가 필요하므로 Windows에서는 안정적이며 macOS에서는 검증되지 않았습니다.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "macOS에서는 아직 검증되지 않았습니다. gpu-next 렌더러가 필요하며, 이 렌더러는 Windows에서 안정적입니다.",
  "Shader files": "셰이더 파일",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "다운로드되어 바로 사용할 수 있습니다. 제작자의 최신 버전을 받으려면 다시 다운로드하세요.",
  "Light on the graphics card.": "그래픽 카드 부하가 낮습니다.",
  "Moderate load on the graphics card.": "그래픽 카드 부하가 보통입니다.",
  "Heavy on the graphics card.": "그래픽 카드 부하가 높습니다.",
  "Applies to live action when you play it.": "실사를 재생할 때 적용됩니다.",
};

export default smartPicture;
