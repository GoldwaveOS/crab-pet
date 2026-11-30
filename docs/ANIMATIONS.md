# Добавление анимаций и состояний / Adding animations

Всё внешнее — данные, код трогать не нужно.

* Спрайты: `app/sprites/crab.json` — ASCII-сетки + палитра (`.` = прозрачный пиксель). Холст 64×56, краб стоит в точке `crabAt`.
  Заменить краба целиком: положите свой файл в `~/.claude-pet/sprite.json` (та же структура). Перегенерировать встроенного: `node tools/gen-sprites.js`.
* Анимации: `app/animations/*.json`. Свои — в `~/.claude-pet/animations/*.json` (добавляют новые или переопределяют встроенные). Перезапустите питомца.

## Формат анимации

```json
{
  "name": "dance",              // = имя состояния
  "loop": true, "duration": 800, // мс
  "eyes": "open",               // open | wide | happy | x | line | half
  "look": "cursor",             // cursor | input | none  (куда смотрят глаза)
  "blink": true, "sit": false,  // sit: спрятать ножки (сидит за ноутбуком)
  "tracks": {                   // ключевые кадры [мс, значение], плавная интерполяция
    "y": [[0,0],[200,-6],[400,0]],  // подпрыгивание (px, минус = вверх)
    "x": [], "squash": [],          // сдвиг по X / «приседание» тела
    "armL": [], "armR": [],         // руки по Y; armLx/armRx — наружу
    "legL": [], "legR": [],         // подъём пар ножек
    "lookX": [], "lookY": []        // смещение глаз (px, ±2)
  },
  "props": [                    // предметы из sprite.props
    { "sprite": "spark", "at": [3, 12], "show": [[0, 320]], "layer": "front" }
  ]
}
```

## Привязка к событиям Claude Code

* `app/core/brain.js` — таблица `TOOL_STATES` (какой инструмент → какое состояние) и обработка событий хуков.
* Состояние можно вызвать вручную: `node scripts/petctl.js emote dance 5` или MCP-инструментом `pet_emote`
  (Claude сам может включить анимацию).

## Дополнительно

* `"eyesTrack": [[0,"open"],[350,"half"],[600,"line"]]` — смена формы глаз по времени внутри анимации (open, wide, happy, x, line, half).
* `"look": "dir"` — глаза смотрят в сторону движения (для прогулки); остальные режимы: `cursor`, `input`, `none`.
* `"loop": false` — анимация проигрывается один раз и замирает на последнем кадре (зевок, прыжок, сцена с мемом).
* Какие анимации выбираются для безделья/прогулок: список `FIDGETS` в `app/core/roam.js` (`yawn`, `lookAround`, `wave`, `dance`; добавьте свою).
* Встроенные новые: `walk`, `yawn`, `lookAround`, `wave`, `dance`, `hop`, `land`, `pocketOut`/`holdMeme`/`pocketIn` (сцена с мемом).

## Косметика

`app/sprites/cosmetics.json` (генератор: `node tools/gen-cosmetics.js`). Свои предметы — в `~/.claude-pet/cosmetics.json`, та же структура:

```json
{ "hats": { "mycap": { "name": { "ru": "Моя кепка", "en": "My cap" }, "at": [14, -5], "rows": ["..rrrr..", ".rrrrrr."] } },
  "colors": { "lime": { "name": { "ru": "Лайм", "en": "Lime" }, "hex": "#9be15d" } } }
```

`at` — смещение от начала краба (шляпы — с отрицательным `y`), буквы строк — из палитры `crab.json` (`o` — цвет тела, он перекрашивается), `.` — прозрачно.
Группы: `colors`, `hats`, `glasses`, `extras`. Новые пункты появляются в меню «Внешний вид» после перезапуска.
