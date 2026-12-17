# 👾 ASCII Studio: Telegram Mini App

Turn **any animation** (video, GIF, Telegram sticker, Lottie, photo) into ASCII art and export it
to **any format**. Everything renders and encodes **in the browser** (WebCodecs), so files never
leave the device until you send them to the chat. Runs on **Telegram Serverless** (tgcloud).

* Mini App: `https://app8868543012.tgcloud.ai/` (bot menu button **Studio** / `/start`)
* The bot only does two things: `/start` opens the studio, and it **delivers** finished files to the chat.
  Users can also **send the bot a sticker / GIF / video**, and it replies with *Open in studio*.

## Edit for the format you will export
The chip at the top of the editor is the **target format** (TGS, video sticker, MP4, GIF...). Pick it first and
the editor shows what that format will really give you:

* **TGS / video sticker:** the preview stays the normal, live ASCII preview. About two seconds after you stop
  editing, the real file is checked quietly in the background (never while you scrub, never interrupting
  playback). The pill then says `Fits 64 KB · 56x16 · tap to see it`; tap it to play the real sticker in its
  square, transparent frame, tap again to go back to editing. Tapping **Export** reuses that exact file.
* **3 s window:** for clips longer than 3 s, a highlighted window on the timeline marks what a sticker will
  contain; drag the timeline to move it, and playback loops inside it.
* **Other formats:** the preview already applies what the export does (no transparency in MP4 means black,
  GIF's 15 fps cap), and the pill shows size / fps / length.
* Sound toggle appears on the picture for formats that carry sound.

Export is one tap; the sheet only shows progress and the result.

**Telegram formats are squeezed, everything else is made as good as it can be.** TGS and video stickers are
fitted to Telegram's limits. MP4 / MOV / WebM exports have no size budget: they are rendered at about 1920 px
wide with sharp glyphs and encoded at very high quality.

## The editor, in four questions
The editor has four tabs, each answering one question, and a fixed-height panel so nothing needs scrolling:

| Tab | Question | What is in it |
|---|---|---|
| **Look** | How should it look? | Presets, your saved looks, *Surprise me*, *Save this look* (two-row swipe strip) |
| **Draw** | What is it drawn with? | Smart / Tone / Outline / Braille / Blocks / Lines, then only the options of that kind (letter sets, symbol sets, outline sensitivity, dither) |
| **Color** | Which colours? | Colour mode, ink swatches (From / To for Duo), paper, *Hide dark* |
| **Tune** | How much? | Tap a control (Detail, Contrast, Light, Glow, Smooth, Speed, Length, Life...), get one slider with - / + and reset. Only controls that apply to the file are listed |

On the picture itself: **swipe** to flip through looks, **hold** to compare with the original, **double-tap** to
play / pause, and a **Life** chip on photos.

## Formats
**In:** MP4 · MOV · MKV · WEBM (incl. VP9 alpha / video stickers) · GIF · WebP · APNG · PNG/JPG ·
**TGS** · **Lottie JSON** · **dotLottie**

| Group | Out | Notes |
|---|---|---|
| Video | MP4 · WebM · MOV · MKV · M4V | Keep the original **sound** (toggle). WebM keeps **transparency** |
| Telegram | **TGS** animated sticker · **Video sticker** (.webm) | Both auto-fit Telegram's sticker limits; sent as a sticker; *Add to sticker pack* creates real packs (see below) |
| Image | GIF · animated WebP · APNG · PNG · JPG · PNG frames (.zip) | GIF / WebP / APNG / PNG keep transparency |
| Vector | **Lottie JSON** · dotLottie | Each character is its real glyph outline |
| Code | HTML player · TXT | |
| Audio | M4A | The clip's soundtrack |

### TGS
`.tgs` is gzipped Lottie: 512×512, 60 fps, ≤ 3 s, ≤ 64 KB, and no text layers, masks, images, effects,
expressions… So each character is drawn as its **glyph outline** (bezier paths from the bundled DejaVu
Sans Mono via opentype.js) with only shape layers, groups, fills and transforms. Each cell is run-length
encoded over time, and runs that share a time span share one layer. Braille isn't in the font, so its dots
are drawn as small circles.

### Telegram's hidden TGS limit
Besides ≤ 64 KB, Telegram's validator rejects stickers with too many shape objects (it answers
"wrong file type", and the bot then falls back to sending a file). Measured with real uploads: ~8.9k shape
items passed, 14k failed; keyframe count and raw JSON size don't matter. The TGS fitter budgets bytes
*and* shape items, so exports are always accepted as stickers. If Telegram still refuses one, the bot says
why in the caption and the reason is logged in the `errors` table.

### How the TGS fitter spends 64 KB (measured)
Stress-tested on 7 sources (dark sparse video, busy waterfall, cartoon, fractal zoom, photo, Lottie, WebP)
× 7 looks; `load` = share of the tightest Telegram limit.
* **What costs is change, not pictures.** A cell whose letter or colour changes needs a new shape group.
  A dark jellyfish clip has only ~340 visible letters a frame, yet 13k groups at 72 columns, because
  letters flickered every other frame.
* **Debounce first.** Merging blinks shorter than a few frames roughly halves the load per frame of
  debounce (1 / 3 / 4 / 5 frames → 4.6 / 1.45 / 0.83 / 0.58 at 48 columns). At the same time window,
  30 fps + debounce beats lowering the frame rate (0.83 vs 1.14), and still areas stay exact. The fitter
  tries 0.10 → 0.14 → 0.20 s, then 15 and 10 fps only as a last resort.
* **Detail next.** Size grows like columns^2–4 (fitted from each export's own renders), so the fitter
  predicts the column count that lands at ~90 % and needs 2–4 renders, not a long ladder. Under 28
  columns a picture stops reading, so a calmer frame rate is tried there instead.
* **Invisible letters are dropped.** A .tgs has no background: letters coloured like the look's background
  were invisible in the design and are left out.
* **Tried and rejected:** drawing outlines in place without a group per letter halves the objects but
  doubles the gzip size (identical glyph outlines compress very well). It is only used when the object
  count, not the size, is what doesn't fit.
* **Busy footage is the format's ceiling.** A waterfall changes every cell for real, so debounce saves only
  10–20 % and the result stays around 20–26 columns. A video sticker suits it far better.
* Each export decodes the 3 s window once (at ≤ 480 px) and every try reuses it.
* Results: dark jellyfish 72×37 at 30 fps (was 28–32 columns at 20–24 fps), glyph field 52 columns (was 20),
  inked colour 42 (was 24), Braille works (was an empty file).

### Video sticker
VP9 WebM, longest side 512 px, ≤ 3 s, ≤ 30 fps, no audio, ≤ 256 KB. The exporter searches bitrate first; when
the encoder can't go lower (busy text hits VP9's floor) it calms the content instead: steadier glyphs, then
lower fps, then slightly fewer columns, so it always fits.
* **Letters need ~6.4 px at 512 px.** Finer than that, VP9 smears them into noise and spends its bits on the
  noise: 120 columns look mushy where 72 are crisp at the same 225 KB. Video stickers use at most ~80
  columns (fewer for portrait clips). That also let busy transparent clips keep 30 fps instead of 20, and
  one that used to fail fit.
* **Tried and rejected:** more keyframes vs. one (mediabunny's interval is in seconds; a 3 s sticker already
  has a single keyframe). Bleeding colour under transparent pixels made files 0–21 % bigger; black under
  transparency is already the cheapest.

### Stickers from long clips
Telegram stickers are at most 3 s. For a longer clip the export uses **the 3 s starting at the timeline
position**, and the export sheet says so ("3 s from 0:04") before you render.

### Preview → Send
**Preview** renders the exact file and plays it (TGS/Lottie through lottie-web) with its real size, grid and
fps. **Send to chat** renders, uploads and delivers in one go with live progress. Delivery is idempotent,
rate-limited per user, and errors are reported to the `errors` table.

### TGS fills the square
A TGS canvas is 512×512, so a wide clip used to leave most of it empty. For TGS the source is now cropped to a
square (`src/io/crop.js`); the **Focus** knob slides the crop, and the **Fill / Fit** chip turns it off.
The preview and the export use the same crop.

### Sticker packs
After exporting a TGS or video sticker, **Add to sticker pack** puts it in one of your packs or starts a new one.
Packs are real Telegram sets named `ascii_<id>_<kind><rand>_by_<bot>` and titled `<your name> · @<bot>`, so the
studio is credited. A set holds one sticker type, so animated and video stickers get separate packs.
**My sticker packs** on the home screen lists every pack with thumbnails, count, *Open in Telegram*, *Share*,
*Copy link* and *Delete*. Server: `packAdd`, `packList`, `packThumbs`, `packDelete` and the `packs` table; the
*Add to my pack* button under a sent sticker uses the same code.

### Field, Halftone, Stripes, Inked colour
Four looks studied from hand-made ASCII videos:
* **Field** (*Glyph field*): every cell holds a random letter from the band that matches its brightness, heavy
  letters where it's bright, and re-rolls over time (**Shimmer**). It is seeded per cell and frame, so preview and
  export match. Stickers keep the letters still to fit Telegram's limits.
* **Halftone** / **Stripes**: ordered dither across cells with `·•●` dots or `-=≡` lines.
* **Colour grade** (picture's own colours): colours are made richer (saturation), brightness follows the glyph's
  tone so dark areas stay dark, and **local contrast** (`pop`) pushes each cell away from its neighbourhood, so
  bright, flat footage (sky, sea, white water) shows its structure instead of a wall of same-weight letters.
  Flat highlights also get lighter letters (the colour stays bright), so a sky reads as light texture, not a
  solid block of `@`.
* **Inked colour**: Outline mode with letter fill; with the picture's own colours, edges are found on each colour
  channel, so shapes get outlined where colours meet, not only where brightness changes.

### Line symbols (Grider-compatible)
Mode **Lines** draws each cell as a stroked vector symbol (a few line points in a −1…1 box, with a
`weight` = how much ink it reads as). Built-in sets: Lines, Line letters, Shapes, Arrows. Import your own
**library.json** (Grider format) or an **SVG** (one symbol per top-level `<g>`, else per shape; curves are
flattened, weights measured from ink), and export the current set as `library.json`.
In TGS each cell is one group for the whole clip whose path switches symbol with hold keyframes, so
line symbols fit about 2–3× more cells in 64 KB than font glyphs, and TGS can go up to **60 fps**

### Flow strokes
The **Flow strokes** symbol set (presets *Engraving* and *Flow colour*) draws each cell as a stroke that
**follows the image's own direction**: a structure tensor, pooled over neighbouring cells, gives the local
angle; 8 angles x 4 weights, and every weight lights about the same amount of ink at every angle, so
tone stays even while the lines flow along grass, hair, water and edges. Cells with no clear direction fall
back to a density dot. Idea from [yusen-dev/living-ascii](https://github.com/yusen-dev/living-ascii) (MIT).

### Life (stills that move)
Open a photo and tap **Life** (quick bar, or Tune > Life) to turn it into a seamless loop: Sway, Ripple, Breathe
or Drift. The picture is warped by smooth fields whose every term repeats a whole number of times per loop,
so the last frame equals the first (checked: pixel difference 0). It becomes a normal animated source, so
every export (TGS, GIF, MP4, Lottie...) works unchanged. Idea from living-ascii (MIT).

### Looks
**Surprise me** rolls a random but readable combination (dark ink on paper, neon on dark, true colour...).
**Save look** keeps the current style (not size or timing) on the device (`localStorage`, up to 24) and
re-applies it to any file. Inspired by ascii-magic's favourites / recipes.
(set fps in Tune).

### Exact colours from Lottie / TGS
For Lottie and TGS input the solid fill/stroke colours are read from the file, and in *Real* colour mode
each cell snaps to its part's exact colour (skipped when the file uses gradients or images).

## Engine (`src/engine`)
* **Smart**: 6-D shape-vector glyph matching · **Tone**: brightness ramp sorted by ink coverage
* **Outline**: Sobel edges drawn as `| / _ \` with an adaptive threshold
* **Braille** 2×4 dots with ordered dither · **Blocks** 2×2 quadrants
* Colour: one colour, shaded, original, two-tone, rainbow. Also glow, CRT lines, invert, contrast,
  brightness, fps, length, and custom characters in any script.

## Telegram integration
* Full screen on phones (`requestFullscreen`), so Telegram's header is hidden and the layout follows the
  safe area and content safe area insets. Vertical swipes are disabled, and the theme, header, background
  and bottom-bar colours follow Telegram.
* BackButton, HapticFeedback, and a closing confirmation while an export runs.
* **Auth**: endpoints get the platform-verified `initData` (`ctx.initData.user`). The look you pick
  follows your account across devices (`me`, `saveSettings`).
* **To chat**: the file is uploaded in about 384 KB base64 chunks (`putChunk`), then `deliver`
  assembles it and sends it as a sticker, video or document.

## Develop & deploy
```bash
npm install
npm run dev          # local UI (Telegram features need the real Mini App)
npm run deploy       # vite build + tgcloud push (needs TGCLOUD_TOKEN or `npx tgcloud login`)
npx tgcloud migrate  # after changing tgcloud/schema.js
```
Bot settings in @BotFather: *Bot Settings → Configure Mini App* → enable it and set the URL above
(this also enables the "Open" button in the profile). Set *Launch mode* to **Fullscreen** if you want it
everywhere.

## Liquid glass, sounds
The interface follows Apple's iOS 26 *Liquid Glass* idea: controls that float over the picture are clear
glass, not grey boxes.
* **Material** (every browser): a light blur with strong saturation, a dark tint over the picture so white labels
  stay readable, and a soft specular rim plus a lift shadow. The rim is made of blurred inset shadows (no
  gradients, no hairline rings, which alias into rough edges on 1× or zoomed screens).
  The toolbar, tab bar, menu, sheets and toasts use the same rim, so the chrome reads as one family.
* **Motion**: glass buttons grow and brighten under the finger instead of sinking. The tab highlight stretches
  like gel while it slides.
* **Sounds** (`src/ui/sound.js`): quiet glassy ticks, a soft pop when a menu opens, a two-note chime when an
  export is ready and a low thud on errors. They are synthesised with Web Audio (no files, no licences) and
  played together with the matching haptic. On iPhone they follow the silent switch.
* **Accessibility**: with *Reduce transparency* or forced colours the surfaces turn solid. With *Reduce motion*
  nothing stretches.

## Layout
```
src/engine/   render.js (glyph atlas, shape vectors, edges, braille, colour, glow) · settings.js
src/io/       decode.js (mediabunny, ImageDecoder, gifuct, lottie-web) · encode.js (all exports) · vector.js (Lottie/TGS)
src/main.js   UI · src/tg.js Telegram glue · src/ui/ CSS, Lucide icons, sound.js (UI sounds)
tgcloud/      schema.js · handlers/ (message, callback_query) · endpoints/ (me, saveSettings, putChunk, deliver, getSource, askFile, logError)
```
Fonts: DejaVu Sans Mono (`public/fonts/DejaVu-LICENSE.txt`). Icons: Lucide (ISC). Libraries:
mediabunny (MPL-2.0), lottie-web (MIT), fflate, opentype.js, gifenc, gifuct-js (MIT).
