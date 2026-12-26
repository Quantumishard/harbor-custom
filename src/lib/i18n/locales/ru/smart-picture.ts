// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Ожидание размера видео",
  "8K video: nothing to add": "Видео 8K: добавлять нечего",
  "Shader files are missing. Open Settings, Shaders.":
    "Файлы шейдеров отсутствуют. Откройте Настройки, Шейдеры.",
  "Film or series": "Фильм или сериал",
  "Full chain": "Полная цепочка",
  "Lighter upscaler": "Облегчённый апскейлер",
  "No upscaler": "Без апскейлера",
  "Sharpen only": "Только резкость",
  "Smart picture": "Умное изображение",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Отключите «Умное изображение» в разделе Настройки, Шейдеры, чтобы выбирать шейдеры самостоятельно.",
  Faithful: "Точный",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Сохраняет рисунок как есть: нейросетевой апскейлер, мягкое восстановление и более тонкие линии.",
  Stylized: "Стилизованный",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Передаёт аниме в Anime4K с предустановкой, выбранной в разделе «Шейдеры для аниме». Резче и с более заметной обработкой.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Без нейросетевого апскейлера. Для ноутбуков и старых видеокарт.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Облегчённый нейросетевой апскейлер. Работает на большинстве видеокарт.",
  "The full chain. Needs a strong graphics card.": "Полная цепочка. Нужна мощная видеокарта.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor сам подбирает шейдеры для каждого видео: один набор для аниме, другой для фильмов и сериалов, с учётом разрешения видео.",
  "Enable Smart picture": "Включить «Умное изображение»",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Один раз скачивает нужные файлы шейдеров. Ваши настройки Anime4K и шейдеров не действуют, пока эта функция включена.",
  "Downloading the shader files...": "Скачивание файлов шейдеров...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Приостановлено: для профиля mpv выбрано «Плавно на слабых ПК».",
  "Resting: videos open in an external player.":
    "Приостановлено: видео открываются во внешнем плеере.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Приостановлено: RTX Video Super Resolution включён и сам масштабирует видео.",
  "Anime4K, fast": "Anime4K, быстрый",
  Upscaler: "Апскейлер",
  "Anime look": "Стиль аниме",
  Strength: "Сила",
  "Automatic step-down": "Автоматическое облегчение",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "Раньше воспроизведение шло рывками, поэтому «Умное изображение» теперь работает в облегчённом режиме для такого видео на этом компьютере.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Если видео идёт рывками, «Умное изображение» переходит на облегчённый режим для такого видео и запоминает это.",
  Finishing: "Финальная обработка",
  "Adaptive sharpening, tuned for each resolution.":
    "Адаптивная резкость, настроенная под каждое разрешение.",
  "Thinner anime lines": "Более тонкие линии в аниме",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Делает контуры тоньше после апскейла. Только для аниме, в точном стиле.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Выбор шейдеров следует mpv-anime-build от Chinna95P, используются его настроенные файлы шейдеров.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "«Умное изображение» включено и само выбирает шейдеры. Настройки здесь не действуют, пока вы его не отключите.",
  "Running lighter": "Облегчённый режим",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "При профиле mpv «Максимальное качество» «Умное изображение» во время работы использует собственные фильтры масштабирования и собственный дебандинг.",
  "shaders.load.light": "Лёгкий",
  "shaders.load.quality": "Качество",
  "shaders.load.heavy": "Тяжёлый",
  "shaders.strength.light": "Лёгкая",
  "shaders.strength.balanced": "Сбалансированная",
  "shaders.strength.max": "Максимальная",
  "shaders.variant.light": "Лёгкий",
  "High quality HDR to SDR tone and gamut mapping as a shader pipeline, for PQ (HDR10) sources. Use this instead of Harbor's built-in tone-mapping. Turn off the built-in HDR to SDR conversion first, it cannot run alongside this. Needs the gpu-next renderer, so it is reliable on Windows and unverified on macOS.":
    "Качественный тонмаппинг и преобразование цветового охвата из HDR в SDR в виде цепочки шейдеров, для источников PQ (HDR10). Используйте его вместо встроенного тонмаппинга Harbor. Сначала отключите встроенное преобразование HDR в SDR: вместе они работать не могут. Требуется рендерер gpu-next, поэтому в Windows работает надёжно, а в macOS не проверено.",
  "Not verified on macOS yet. It needs the gpu-next renderer, which is reliable on Windows.":
    "В macOS пока не проверено. Требуется рендерер gpu-next, который надёжно работает в Windows.",
  "Shader files": "Файлы шейдера",
  "Downloaded and ready to use. Re-download to pick up a newer version from the author.":
    "Скачано и готово к использованию. Скачайте заново, чтобы получить более новую версию от автора.",
  "Light on the graphics card.": "Небольшая нагрузка на видеокарту.",
  "Moderate load on the graphics card.": "Умеренная нагрузка на видеокарту.",
  "Heavy on the graphics card.": "Высокая нагрузка на видеокарту.",
  "Applies to live action when you play it.": "Применяется к игровому кино при воспроизведении.",
};

export default smartPicture;
