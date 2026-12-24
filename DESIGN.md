# DESIGN.md — «Բնակավայրերի համաչափ զարգացում» ՀԿ

Based on the Palantir DESIGN.md from VoltAgent/awesome-design-md (analysis by getdesign.md,
getdesign.md License), adapted for an Armenian civic-monitoring site.

## Idea
A white editorial page that describes the work, and near-black "platform" frames that show the
platform's own screens with real data. Facts first, no decoration between the reader and the claim.

## Colours
| Token | Hex | Use |
|---|---|---|
| ink | #1e2124 | text, primary button, dark surfaces |
| canvas | #ffffff | page |
| soft | #f7f7f7 | alternating bands, light half of the closing split |
| graphite | #4a4e53 | secondary text (7:1 on white) |
| hair | #aaaaaa | 1px dividers of indexed lists, outlined button |
| accent | #2b5945 | marker dots only (labels, "Գործում է", logo glyph) |
| accent-on-dark | #5aa383 | the same markers on dark surfaces |
| on-dark-2 / on-dark-3 | #c4c7ca / #a9aeb3 | body / labels on dark |

The accent is never a button, link or background colour. No second accent.

## Type
One family: Noto Sans Armenian (variable, self-hosted in `fonts/`, Armenian + Latin subsets).
h1 34–50px / 500 / -0.03em; h2 30–46px / 500; h3 20px / 500; body 17px (16px on phones).
Nothing below 13px.

## Shape and depth
Radius 4px (2px for small parts). No shadows and no glows: depth comes from the ground
(white / soft / dark) and 1px hairlines.

## Components
- Buttons: one pair. Dark (ink fill) and line (hairline border). 48px tall, 40px in the nav.
- Indexed list: rows with a hairline above and below, title + one line, decimal index `/0.1` right.
- Platform frame (`.app`): dark panel, top bar (name / context), real figures only, source line.
- Settlement tiles: plain tile per settlement; a tile named in a decision gets a green dot and
  opens the decision.
- Closing split: light invitation on the left, dark form on the right.

## Rules
- Every number on the page has a public source and the source is linked on the page.
- Polite address «Ձեր», «Ձեզ» is capitalised.
- No scroll-triggered reveals; the only tilt and parallax are in the home hero picture; reduced motion turns them off.

## Refresh, December 2026: photos, colour, cards
The first version above read as a document, not a site, to residents. The refresh keeps the type,
the data and the rules, and changes the surface:

- **Photos.** Every page opens on a wide photo of a monument of the community (Wikimedia Commons,
  free licences only, fetched by `scripts/fetch_photos.py` from `data/photos-src.json`; entries with
  `"wide": true` get `assets/hero/<key>.jpg` 1920 px and `-960.jpg`). Each photo carries its credit
  line (author, licence, links) on the page where it is shown.
- **Colour from the logo.** `--brand` #025b97 (buttons, links, figures), `--copper` #dc8a4c /
  `--copper-ink` #9e4a0c (action and culture: Ահազանգ, Հուշարձաններ, the head's decisions),
  `--navy` #0c2233 behind photos, `--soft-blue` #f4f7fa bands. The green marker stays for "named in a
  decision" on the map and tiles.
- **Cards.** Radius 14px, 1px `--line` border, a soft shadow on panels and on hover. The former dark
  platform frames (`.app`, `.band-dark`, `.close-dark`) are light cards: their colour variables are
  redefined in place, so the components keep working unchanged.
- **Home** (`build/home.py`): photo hero with the village drop-down, four figures computed from the
  data with their start dates and sources, section cards, the six latest decisions as cards, four
  monument photos, a blue invitation. Long content moved to its own page («Գրեք մեզ» → Մեր մասին).

- **Background video** (home only): the NGO's own footage of Shativank, silent, 14 s, calm: the approach
  (after the cars leave the frame), the view through the old gate, then the slow rise over the gorge, in
  smooth slow motion (frames interpolated, 0.5× and 0.4×), the end flowing into the start. Computers get
  `assets/video/shatin-calm-av1.mp4` (AV1, 1920×1080, ~5 MB) where the browser plays AV1, otherwise
  `shatin-calm-1080.mp4` (H.264, ~7.4 MB); phones get `shatin-calm-540.mp4` (960×540, ~1.2 MB). Files over
  ~3.8 MB are uploaded in parts to `assets/video/parts/` with a `.sha256`; the "Join video parts" workflow
  joins them. script.js adds the video after the page has loaded; no controls, no pause button (the NGO's
  choice). "Reduce motion" keeps the still photo; data saver or 2G keeps the photo with a slow zoom.
- **Depth** (home hero): the picture is a layer that moves slower than the page on scroll and leans up to
  ~1.5° toward the pointer on computers; the heading shifts a few pixels the other way.

Build order after regenerating pages: `build_monuments.py` → `nav_region.py` → `page_banner.py`
→ `home.py`. A second community gets its own entry in `home.py` (name, region, hero photo, four
monuments) and its own data, so its home page has the same shape.
