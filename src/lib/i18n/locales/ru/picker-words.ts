const pickerWords: Record<string, string> = {
  "{n} sources couldn't be reached": "Недоступно источников: {n}",
  "No source played": "Ни один источник не воспроизвёлся",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor попробовал найденные источники для {title}, и ни один не воспроизвёлся.",
  "No source starts by itself": "Ни один источник не запускается сам",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor нашёл источники для {title}, но ни один не запускает без вопроса. Вы можете выбрать источник сами.",
  "No addon has a source for {title}.": "Ни в одном дополнении нет источника для {title}.",
  "Often it is one of these:": "Часто причина одна из этих:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Ключ дебрида (TorBox, Real-Debrid и другие) отсутствует или истёк.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Не установлено ни одного дополнения с потоками (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.":
    "Это слишком новое название, и его ещё нет ни в одном источнике.",
  "Open the source list": "Открыть список источников",
  "Searching streams": "Поиск потоков",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "У Real-Debrid, TorBox, AllDebrid и Premiumize бывают короткие сбои, когда они не отдают ссылки. Подождите несколько минут и попробуйте снова или посмотрите страницу состояния вашего сервиса.",
  "Auto-play peer-to-peer sources from now on":
    "Теперь всегда воспроизводить источники P2P автоматически",
  "Stream via P2P": "Воспроизвести через P2P",
  "Back to sources": "Назад к источникам",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "У дебрида возникла проблема с этим торрентом. Выберите другой источник или попробуйте снова.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Дебрид не смог дать рабочую ссылку на этот файл. Выберите другой источник или попробуйте снова.",
  "blocked by the network policy": "заблокировано политикой сети",
  "timed out": "время ожидания истекло",
  "couldn't be reached": "нет связи",
  "Sources unavailable": "Источники недоступны",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Сервис отклонил запрос, поэтому плагину нечего было вернуть.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Торренты отключены в настройках. Потоки не из кэша воспроизводятся, только если они идут с дебрида или по прямой ссылке.",
  "Switch quality": "Сменить качество",
  "Quality labels come from addons": "Метки качества приходят от дополнений",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "Разрешение указывает дополнение, и некоторые дополнения ошибаются. 1080p или 4K у фильма, который ещё идёт в кино, часто оказывается записью из кинотеатра. Harbor ставит явные несоответствия ниже. Если первый источник выглядит странно, выберите другой из списка.",
  "{name} could not be reached": "Не удалось связаться с {name}",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Поэтому Harbor не знает, есть ли источники для этого названия. Попробуйте снова через минуту.",
  "Still waiting for {names}": "Всё ещё ждём ответа от {names}",
  "wrong title": "не то название",
  "Cam Recording": "Запись в кинотеатре",
  "Standard Def": "Обычное качество",
  "Theater Capture": "Съёмка в кинотеатре",
  "Show {language} only": "Только {language}",
  "{language} only · +{n}": "Только {language} · ещё {n}",
};

export default pickerWords;
