const sync: Record<string, string> = {
  "Open invite link panel": "Открыть панель ссылки-приглашения",
  "Close invite link panel": "Закрыть панель ссылки-приглашения",
  "Copy room code": "Копировать код комнаты",
  "Say hi.": "Поздоровайтесь.",
  "Guests pick their own source": "Гости выбирают источник сами",
  "Chat history": "История чата",
  "Keep chat history open": "Не закрывать историю чата",
  "Shows earlier messages over the video": "Показывает предыдущие сообщения поверх видео",
  "Prompts guests to choose instead of auto-matching":
    "Гостям предлагается выбрать вручную вместо автоподбора",
  "It updates automatically; nothing to do.":
    "Он обновляется автоматически; делать ничего не нужно.",
  "Start a room first.": "Сначала создайте комнату.",
  "Invite link": "Ссылка-приглашение",
  "Link copied": "Ссылка скопирована",
  "Copy invite link": "Копировать ссылку-приглашение",
  "Trakt sources": "Источники Trakt",
  "Trakt anticipated": "Ожидаемое на Trakt",
  "Synced to Trakt": "Синхронизировано с Trakt",
  "Reset sync": "Сбросить синхронизацию",
  "Live sync": "Живая синхронизация",
  "Open guided live sync": "Открыть пошаговую живую синхронизацию",
  "Sync subtitles via text": "Синхронизировать субтитры по тексту",
  "Text sync unavailable for embedded tracks":
    "Синхронизация по тексту недоступна для встроенных дорожек",
  "Text-based sync": "Синхронизация по тексту",
  "Sync via text": "Синхронизировать по тексту",
  "Unavailable for embedded tracks": "Недоступно для встроенных дорожек",
  "No subtitle cues available": "Нет реплик субтитров",
  "Could not read the subtitle file": "Не удалось прочитать файл субтитров",
  "Player not ready": "Плеер не готов",
  "Sync unavailable": "Синхронизация недоступна",
  "Pick a line when you hear it (1/2)": "Выберите реплику, когда услышите её (1/2)",
  "Pick another line near the end (2/2)": "Выберите ещё одну реплику ближе к концу (2/2)",
  "Ready to save": "Можно сохранять",
  "First anchor": "Первая опорная точка",
  "Second anchor": "Вторая опорная точка",
  editing: "правка",
  empty: "пусто",
  orig: "ориг.",
  heard: "услышано",
  "Save (single anchor)": "Сохранить (одна точка)",
  "Save with one anchor?": "Сохранить с одной точкой?",
  "You picked only one anchor. This applies a constant shift (no FPS-drift correction). Continue?":
    "Выбрана только одна опорная точка. Будет применён постоянный сдвиг, без коррекции дрейфа FPS. Продолжить?",
  "Discard sync?": "Не сохранять синхронизацию?",
  "You have unsaved anchors. They will be lost.":
    "Есть несохранённые опорные точки. Они будут потеряны.",
  Discard: "Не сохранять",
  "My Trakt watchlist": "Мой список к просмотру на Trakt",
  "Most-anticipated upcoming releases on Trakt": "Самые ожидаемые релизы на Trakt",
  "Saved locally. Connect Trakt in Settings to sync.":
    "Сохранено локально. Подключите Trakt в настройках для синхронизации.",
  "Connect Trakt in settings first": "Сначала подключите Trakt в настройках",
  " Anything you save also syncs to your Trakt account.":
    " Всё сохранённое также синхронизируется с вашим аккаунтом Trakt.",
  " Connect Trakt in Settings to sync this list across devices.":
    " Подключите Trakt в настройках, чтобы синхронизировать этот список между устройствами.",
  " · Syncing Trakt…": " · Синхронизация Trakt…",
  "Trakt has no upcoming releases for your watchlist this month. Past months and dates more than six months out aren't covered by Trakt's calendar feed.":
    "В этом месяце у Trakt нет предстоящих релизов из вашего списка к просмотру. Прошедшие месяцы и даты дальше чем через полгода в календарь Trakt не попадают.",
  "None of Trakt's most-anticipated upcoming releases land in this month. Try a different month.":
    "Ни один из самых ожидаемых релизов Trakt не приходится на этот месяц. Попробуйте другой месяц.",
  "Nothing on Trakt this month": "В этом месяце на Trakt ничего нет",
  "Add to AniList": "Добавить в AniList",
  "Remove from AniList": "Удалить из AniList",
  "Add {title} to AniList": "Добавить {title} в AniList",
  "AniList rows": "Ряды AniList",
  "Top 100 on AniList": "Топ-100 на AniList",
  "Trending on AniList": "Популярное на AniList",
  "Your AniList: {name}": "Ваш AniList: {name}",
  "Your AniList is empty": "Ваш AniList пуст",
  "Loading your AniList…": "Загрузка вашего AniList…",
  "Couldn't reach AniList. Try refreshing.": "Не удалось связаться с AniList. Попробуйте обновить.",
  "Add anime to your AniList and they show up here, grouped by status and ready to edit.":
    "Добавляйте аниме в свой AniList, и они появятся здесь, сгруппированные по статусу и готовые к правке.",
  "Add to Simkl": "Добавить в Simkl",
  "Add {title} to Simkl": "Добавить {title} в Simkl",
  "Couldn't reach Simkl": "Не удалось связаться с Simkl",
  "Simkl error (HTTP {status})": "Ошибка Simkl (HTTP {status})",
  "Simkl sign-in expired, reconnect it": "Сессия Simkl истекла, подключите заново",
  "No Simkl premieres this month": "В этом месяце премьер на Simkl нет",
  "Nothing on Simkl this month": "В этом месяце на Simkl ничего нет",
  "Simkl lists no new shows or anime premiering this month. Try a different month.":
    "У Simkl нет премьер сериалов и аниме в этом месяце. Попробуйте другой месяц.",
  "Your Simkl plan-to-watch list has no episodes airing this month. Switch to All upcoming to browse everything.":
    "В вашем списке Simkl «Запланировано» нет эпизодов, выходящих в этом месяце. Переключитесь на «Все предстоящие», чтобы увидеть всё.",
  "My list": "Мой список",
  "One list": "Один список",
  "Sign in to": "Войдите в",
  "Sign in to filter by your library": "Войдите, чтобы фильтровать по своей библиотеке",
  "Sign in to see your library calendar": "Войдите, чтобы увидеть календарь своей библиотеки",
  "Sign in to Stremio or connect Trakt to see what you've been watching here.":
    "Войдите в Stremio или подключите Trakt, чтобы видеть здесь, что вы смотрели.",
  "Open Stremio registration": "Открыть регистрацию Stremio",
  "to bring in your library.": "чтобы перенести свою библиотеку.",
  "Bring your lists with you": "Перенесите свои списки",
  "Connect your AniList account": "Подключите аккаунт AniList",
  "Show your AniList lists as rails on the Anime page, keep your watch progress in sync as you finish episodes, and use your AniList avatar as your Harbor photo. Free at anilist.co.":
    "Показывайте свои списки AniList рядами на странице «Аниме», синхронизируйте прогресс по мере просмотра эпизодов и используйте аватар AniList как фото в Harbor. Бесплатно на anilist.co.",
  "About AniList": "Об AniList",
  "Harbor shows your AniList lists on the Anime page and keeps your progress in sync.":
    "Harbor показывает ваши списки AniList на странице «Аниме» и синхронизирует прогресс.",
  Authorized: "Авторизовано",
  "Open profile": "Открыть профиль",
  "Sync watch progress": "Синхронизировать прогресс просмотра",
  "Finishing an anime episode updates your AniList progress. Forward only: it never lowers a count you already have.":
    "Досмотренный эпизод аниме обновляет прогресс в AniList. Только вперёд: уже засчитанное количество никогда не уменьшается.",
  "Use my AniList avatar as my Harbor avatar": "Использовать аватар AniList в Harbor",
  "Show your AniList profile picture as your Harbor avatar.":
    "Показывать фото профиля AniList как аватар в Harbor.",
  "Disconnect from AniList": "Отключить AniList",
  "Disconnect AniList? Your lists will stop showing on the Anime page until you reconnect.":
    "Отключить AniList? Ваши списки исчезнут со страницы «Аниме» до повторного подключения.",
  "1 day ago": "1 день назад",
  "{count} days ago": "{count} дн. назад",
  "1 month ago": "1 месяц назад",
  "{count} months ago": "{count} мес. назад",
  "Connect your Simkl account": "Подключите аккаунт Simkl",
  "Sync and track movies, shows, and anime across everything you use. Harbor marks what you finish as watched on Simkl and keeps your plan-to-watch list in step. Free at simkl.com.":
    "Синхронизируйте и отслеживайте фильмы, сериалы и аниме во всех сервисах, которыми пользуетесь. Harbor отмечает досмотренное как просмотренное в Simkl и поддерживает список «Запланировано» в актуальном состоянии. Бесплатно на simkl.com.",
  "Connect Simkl": "Подключить Simkl",
  "About Simkl": "О Simkl",
  "Harbor will mark what you finish as watched on Simkl and sync your plan-to-watch list.":
    "Harbor будет отмечать досмотренное как просмотренное в Simkl и синхронизировать список «Запланировано».",
  "Authorized on this device": "Авторизовано на этом устройстве",
  "Use my Simkl avatar as my Harbor avatar": "Использовать аватар Simkl в Harbor",
  "Wear your Simkl profile picture across Harbor instead of the default.":
    "Показывать фото профиля Simkl по всему Harbor вместо стандартного.",
  "Disconnect from Simkl": "Отключить Simkl",
  "Disconnect Simkl? Syncing will stop until you reconnect.":
    "Отключить Simkl? Синхронизация остановится до повторного подключения.",
};

export default sync;
