const accountSync: Record<string, string> = {
  "Bring your profiles, sign-ins and API keys to this TV.":
    "프로필, 로그인 정보, API 키를 이 TV로 가져오세요.",
  "Bringing your things over": "데이터를 가져오는 중",
  "Harbor sync": "Harbor 동기화",
  "The same Harbor on every device you sign in on.":
    "로그인한 모든 기기에서 같은 Harbor를 사용하세요.",
  "Sync this device": "이 기기 동기화",
  "Sync sign-ins": "로그인 동기화",
  "Sync paid API keys": "유료 API 키 동기화",
  "sync.setupHint": "이 기기로 프로필, 로그인 정보, API 키를 가져옵니다.",
  "sync.tmdbNotice": "API 키 동기화를 켜면 Harbor 계정이 다른 기기와 이 키를 공유합니다.",
  "sync.stremioNotice":
    "로그인 동기화를 켜면 Harbor 계정이 비밀번호를 공유하지 않고 다른 기기와 이 로그인 세션을 공유합니다.",
  "sync.deviceHint":
    "프로필, 목록, 읽기 진행 상황 및 설정을 동기화합니다. 비밀번호, 프로필 PIN, Trakt 클라이언트 보안 비밀, Cloudflare 토큰, 기타 로그인 정보는 이 기기에만 남습니다. 유료 키도 동기화를 켜야 공유됩니다.",
  "sync.signInsHint":
    "Harbor 계정을 통해 Stremio, Trakt, AniList, MyAnimeList, Simkl 로그인 상태를 다른 기기와 공유합니다. 비밀번호는 공유하지 않습니다. 끄면 계정에서 삭제되며 기기에서는 로그인이 유지됩니다.",
  "sync.paidHint":
    "Debrid와 AI 등의 유료 키를 공유합니다. 끄면 계정에서 삭제되고 기기에는 남습니다.",
  "sync.paidWarning":
    "이 키를 사용하면 요금이 발생할 수 있습니다. 이 Harbor 계정의 어느 프로필에든 로그인한 사람은 모두 사용할 수 있습니다. Harbor 서버는 키를 암호화하여 저장합니다.",
  "Sync API keys": "API 키 동기화",
  "Shares your keys for TMDB, ratings, subtitles and similar services with your other devices through your Harbor account. Turning this off removes them from the account, not from your devices.":
    "TMDB, 평점, 자막 및 비슷한 서비스의 키를 Harbor 계정을 통해 다른 기기와 공유합니다. 끄면 계정에서만 삭제되고 기기에는 그대로 남습니다.",
  "devices.syncPairings": "내 기기 자동 페어링",
  "devices.syncPairingsHint":
    "Harbor 계정에 로그인한 기기끼리 페어링됩니다. 같은 네트워크에 있을 때 연결됩니다.",
  "Settings on other devices": "다른 기기의 설정",
  "Computers, phones and TVs each keep their own theme, layout and player settings.":
    "컴퓨터, 휴대전화, TV는 테마, 레이아웃, 플레이어 설정을 각각 따로 유지합니다.",
  "Apply to all devices": "모든 기기에 적용",
  "Gives your other computers, phones and TVs all settings of this device.":
    "이 기기의 모든 설정을 다른 컴퓨터, 휴대전화, TV에 적용합니다.",
  "Apply to all devices?": "모든 기기에 적용할까요?",
  "Your other computers, phones and TVs take over these settings from this device. You can undo this under Account, Sync.":
    "다른 컴퓨터, 휴대전화, TV가 이 기기의 설정을 따릅니다. 계정의 동기화에서 실행 취소할 수 있습니다.",
  "Applied to all devices": "모든 기기에 적용됨",
  "Undo apply to all devices": "모든 기기에 적용 실행 취소",
  "Press again to replace the settings of your other devices":
    "다시 누르면 다른 기기의 설정이 교체됩니다",
  "Use this page on all your devices": "이 페이지를 모든 기기에서 사용",
  "Covers everything under {page}. Computers, phones and TVs keep these settings separately.":
    "“{page}”의 모든 항목이 포함됩니다. 컴퓨터, 휴대전화, TV는 이 설정을 따로 저장합니다.",
  "Copy settings to this device": "이 기기로 설정 복사",
  "Copy settings to this device?": "이 기기로 설정을 복사할까요?",
  "Uses the settings of your other kind of device here.":
    "다른 종류의 기기 설정을 여기에서 사용합니다.",
  "Your Harbor account has settings from another kind of device. Copy its theme, layout and player settings, or keep what this device has.":
    "Harbor 계정에 다른 종류의 기기 설정이 있습니다. 그 테마, 레이아웃, 플레이어 설정을 복사하거나 이 기기의 설정을 유지하세요.",
  "Copy settings from: {device}": "설정 복사 원본: {device}",
  "Settings copied": "설정 복사됨",
  "Settings restored": "설정 복원됨",
  "Earlier settings of this device": "이 기기의 이전 설정",
  "Replaced on {date}.": "{date}에 교체됨.",
  "Restore earlier settings": "이전 설정 복원",
  Computers: "컴퓨터",
  Phones: "휴대전화",
  TVs: "TV",
  "Sync is off on this device.": "이 기기에서 동기화가 꺼져 있습니다.",
  "Sign in to your Harbor account to sync.": "동기화하려면 Harbor 계정에 로그인하세요.",
  "Could not reach Harbor. Your changes are kept and sync later.":
    "Harbor에 연결할 수 없습니다. 변경 사항은 보관되며 나중에 동기화됩니다.",
  "Some lists are too long to sync. They stay on this device.":
    "일부 목록이 너무 길어 동기화할 수 없습니다. 이 기기에 남아 있습니다.",
  "Pair my devices automatically": "내 기기 자동 페어링",
  "devices.unpaired": "더 이상 페어링되어 있지 않습니다. 삭제한 후 다시 페어링하세요.",
  "devices.connectionsOff": "연결이 꺼져 있음",
  "devices.accountPaired": "Harbor 계정을 통해 페어링됨",
  "devices.accountPairedOn": "{date}에 Harbor 계정을 통해 페어링됨",
  "devices.forgetHere": "이 기기에서 삭제",
  "devices.forgetEverywhere": "내 모든 기기에서 삭제",
  "devices.forgetEverywhereHint":
    "분실했거나 판매한 기기용입니다. 다시 페어링하기 전까지 어떤 기기도 연결하지 않습니다.",
};

export default accountSync;
