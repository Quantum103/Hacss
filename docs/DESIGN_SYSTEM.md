# Дизайн CampusFlow

Главная `/` показывает ближайшие активности в полноэкранном барабане. Постеры CampusFlow образуют дугу на фоне `#07070e`, ближе к краям меняются высота карточек и преломление света. Для заголовков и компактной верхней навигации используется локальный JetBrains Mono Variable с кириллицей. Верхняя навигация открывает сетку, каталог, список по датам и вход или кабинет. [Лицензия JetBrains Mono](https://github.com/JetBrains/JetBrainsMono/blob/master/OFL.txt)

Каталог `/afisha` содержит поиск, фильтры, карточки и список по датам. Крупный постер ближайшего события сопровождают дата, место и главное действие. На внутренних страницах тёмные поверхности, мягкие цветовые края и мелкое зерно продолжают палитру главной. Фактура лежит на фоне страницы, а формы и таблицы остаются на сплошных поверхностях. В шапке используется присланный знак «Афиша колледжа».

## Референсы

В «The Reflect» крупный предмет переходит между композициями, а контрастная типографика остаётся частью постера. Из этого берём масштаб предмета и слои фото, заголовка и информации. Из публичных материалов DICE берём роль изображения при выборе события и короткий путь от афиши к деталям. Пропорция 70/30 служит направлением арт-дирекшена. [The Reflect](references/the-reflect.mp4) · [Публичные материалы DICE](https://apps.apple.com/us/app/dice-live-shows/id898358948)

## Токены и композиция

| Токен | Значение | Назначение |
|---|---|---|
| `canvas` | `#07070e` | Основа главной и внутренних страниц |
| `surface` | `#141424` | Формы, таблицы и информационные карточки |
| `surface-raised` | `#1e1b31` | Выделенные панели и заголовки таблиц |
| `ink` | `#f1eef9` | Заголовки и основной текст |
| `muted` | `#c3bfd4` | Подписи и второстепенный текст |
| `brand` | `#cec3ff` | Ссылки и выбранные элементы |
| `accent` | `#c1eedd` | Основное действие и клавиатурный фокус |
| `tint` | `#28233e` | Выбранное состояние и выделенные данные |

JetBrains Mono Variable с кириллицей используется на всех страницах, включая формы, таблицы и кабинеты. Равная ширина цифр упрощает сравнение показателей. Крупный заголовок имеет ограниченную длину строки. Значения и статусы подписаны. Цвет категории помогает сканировать список и сопровождается текстом.

- **Афиша.** Заголовок и поиск на одной линии при достаточной ширине. Киноафиша занимает широкую часть первого экрана. Ниже крупные изображения различаются палитрой и предметом. В режиме «По датам» важнее последовательность, время и место.
- **Карточка события.** Сначала название, категория, время и место. Постер и описание соседствуют с блоком участия. На узком экране действие доступно в обычном потоке страницы.
- **Кабинеты.** На первом плане текущий раздел, период и значения. Для графиков доступны таблицы. Узкие административные таблицы прокручиваются внутри подписанной области. Ширина основного содержимого ограничена для больших экранов, а физические пиксели и CSS-ширина проверяются отдельно.
- **Состояния.** Клавиатурный фокус, ошибки полей, ожидание, пустой период и отказ в доступе имеют видимые текстовые состояния. У публикации, записи и ручной отметки свои подтверждения.

## Постеры

Постеры используют семь иллюстраций владельца. Они экспортированы в локальные WebP шириной 640 и 1280 пикселей. В подробностях и превью рисунок виден целиком, в ленте и карточках используется кадрирование по размеру. Заголовок поверх кинопостера выводится текстом интерфейса.

| Ключ обложки | Иллюстрация |
|---|---|
| `cinema` | Неоновый билет с календарём |
| `lab` | Макетная плата с фиолетовой подсветкой |
| `court` | Зелёный баскетбольный мяч |
| `career` | Ноутбук и блокнот |
| `photo` | Чёрно-белый портрет скульптуры |
| `sensor` | Радужная хромированная форма |
| `portfolio` | Книги и академическая шапочка |

<details>
<summary>Промпты ImageGen для первого набора постеров</summary>

```text
cinema
Use case: stylized-concept. A wide 3:2 opaque background photograph for a contemporary college short-film screening poster. A recognizably real, beautifully sculpted vintage 16 mm film projector in black cast metal, glass lens and two round metallic film reels, at a confident three-quarter angle. Large prominent projector centered near 68% x, on right half. A restrained sharp beam runs toward dark navy space at left, luminous indigo blue fog only in background, rare silvery glints. Edge-to-edge platinum-grain editorial photography, close focus, strong composition, cool saturated cobalt #2639ac and ink #10152a, faceted real light, subtle dust. Moody high-energy design, designed to crop toward center on mobile. No other objects, no people, no text, no numbers, no lettering, no logos, no watermark, no frame, no collage. Beautiful detail at right, blue left-side negative space for separate live HTML design.

lab
Use case: photorealistic-natural. A wide 3:2 landscape event poster photo for a hands-on college electronics lab. Close-up seafoam green breadboard and illuminated tactile electronic components on a very clean work surface, instantly legible copper jump wires with one saturated yellow-green loop, crisp macro textures, center-weighted interesting detail. Controlled colored lighting, vivid chartreuse and near-black dark green, commercial editorial photo with slightly tactile print grain, diagonal composition. No logos, words, hands, screens, letters, badges, watermark or frame.

court
Use case: photorealistic-natural. Wide 3:2 high-energy college 3-on-3 basketball event poster asset. One huge textured orange basketball, sharply rendered photographed from slightly below against a dramatic cobalt painted outdoor court and graphic bent white markings, an energetic diagonal sun shadow. Art directed lighting, bold crop with recognizable silhouette, tactile orange pebble rubber, rich ultramarine blue and punchy burnt orange. Modern sports photography poster, no branding, no players, no text or lettering, no logos, no watermark, no frame.

career
Use case: photorealistic-natural. A wide 3:2 conceptual college career workshop image. Tight macro still life of a transparent violet acrylic paperweight laying on a stack of ivory blank sheets and a charcoal pencil, a second sheet bent into a crisp sculptural fold. Bold directional studio lighting and subtle violet refractions on stationary paper, gloss and real tactile paper fibers, tone-on-tone deep violet through pale lavender and soft cream. Editorial design magazine photography, readable foreground centered, no marks, text, computer, logos, watermark or frame.

photo
Use case: photorealistic-natural. Opaque landscape 3:2 editorial photograph for a college photo walk. A small classic compact silver film camera sits on a concrete architectural ledge, beside a large reflective puddle in a campus courtyard. Clean geometric late-afternoon shadow and sharp pale blue reflections, deep indigo and silver gray with a subtle flash of pale yellow facade, well-focused camera around center. Bold composition and tactile magazine print grain, a distinct visual from a projector. No words, type, logo, markings, watermark or frame.

sensor
Use case: photorealistic-natural. Landscape 3:2 editorial poster photograph for a workshop on urban sensing. Close-up of a single small white cuboid environmental sensor against a modern translucent glass facade, with a circular dark sensor aperture, late-afternoon light catching geometric reflections. Sage and cool aquamarine with a matte yellow accent stripe in background, clean diagonals and real physical texture. No people, no readable words, no logo, no watermark or frame.

portfolio
Use case: photorealistic-natural. Landscape 3:2 editorial publicity photograph for a student portfolio workshop. A small stack of beautifully bound cobalt and pale lilac blank paper folios posed upright on an aubergine purple modular studio plinth, a vivid silver wire binder clip, hard geometric cast shadows, tactile recycled paper edges. Distinct from a stack of loose sheets and a dome paperweight. High-level contemporary graphic-design magazine still life, legible at thumbnail crop. No text, letters, logos, watermark or frame.
```

</details>
