const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "소스 하나에 연결할 수 없습니다",
  "{n} sources couldn't be reached": "소스 {n}개에 연결할 수 없습니다",
  "No source played": "재생된 소스가 없습니다",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor가 {title}에 대해 찾은 소스를 시도했지만 재생된 것이 없습니다.",
  "No source starts by itself": "저절로 시작되는 소스가 없습니다",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor가 {title}의 소스를 찾았지만 묻지 않고 시작하는 소스는 없습니다. 직접 하나를 고를 수 있습니다.",
  "No addon has a source for {title}.": "{title}의 소스가 있는 애드온이 없습니다.",
  "Often it is one of these:": "흔한 이유는 다음과 같습니다:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "debrid 키(TorBox, Real-Debrid 등)가 없거나 만료되었습니다.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "설치된 스트림 애드온이 없습니다(Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.": "너무 새로운 작품이라 아직 소스가 없습니다.",
  "Open the source list": "소스 목록 열기",
  "Searching streams": "스트림 검색 중",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid, Premiumize에는 링크를 보내지 않는 짧은 장애가 가끔 있습니다. 몇 분 기다렸다가 다시 시도하거나 사용 중인 서비스의 상태 페이지를 확인하세요.",
  "Auto-play peer-to-peer sources from now on": "앞으로 P2P 소스를 자동 재생",
  "Stream via P2P": "P2P로 재생",
  "Back to sources": "소스로 돌아가기",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "debrid에서 이 토렌트에 문제가 발생했습니다. 다른 소스를 고르거나 다시 시도하세요.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "debrid가 이 파일의 재생 가능한 링크를 만들지 못했습니다. 다른 소스를 고르거나 다시 시도하세요.",
  "blocked by the network policy": "네트워크 정책에 의해 차단됨",
  "timed out": "시간 초과",
  "returned an error": "오류를 반환함",
  "couldn't be reached": "연결할 수 없음",
  "Sources unavailable": "소스를 사용할 수 없음",
  "The service refused the request, so there was nothing for the plugin to return.":
    "서비스가 요청을 거부하여 플러그인이 반환할 내용이 없었습니다.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "설정에서 토렌트가 꺼져 있습니다. 캐시되지 않은 스트림은 debrid 서비스나 직접 링크에서 온 경우에만 재생됩니다.",
  "Switch quality": "화질 바꾸기",
  "Quality labels come from addons": "화질 표시는 애드온이 제공합니다",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "해상도는 애드온이 알려 준 값이며 틀린 애드온도 있습니다. 아직 극장에서 상영 중인 영화의 1080p나 4K는 극장에서 촬영한 영상인 경우가 많습니다. Harbor는 분명히 맞지 않는 것을 아래로 내립니다. 첫 번째 소스가 이상해 보이면 목록에서 다른 것을 고르세요.",
  "{name} could not be reached": "{name}에 연결할 수 없습니다",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "그래서 Harbor는 이 작품에 소스가 있는지 알 수 없습니다. 잠시 후 다시 시도하세요.",
  "Still waiting for {names}": "아직 응답을 기다리는 중: {names}",
  "wrong title": "다른 작품",
  "Cam Recording": "극장 녹화본",
  "Standard Def": "표준 화질",
  "Theater Capture": "극장 촬영본",
  "Show {language} only": "{language}만 보기",
  "{language} only · +{n}": "{language}만 · +{n}",
};

export default pickerWords;
