# Overlay stage categories

Stage categories split the stage overlay into independent playback surfaces. This allows one
OBS Browser Source to receive only Chroma Key clips while the default stage keeps its normal
clips and transitions.

## Model

- **Stage category**: `key` (stable, used in the URL), editable name/color, fade in/out, and
  orientation defaults. The built-in default category cannot be deleted.
- **Layout areas**: owned by one stage category. Area names are unique per category, so every
  category can have its own `Center` or `Fullscreen` with different margins and maxima.
- **Video clips**: belong to exactly one stage category. New clips start in the default
  category. Changing category clears the clip's per-clip default area if no area is supplied.
- **Audio clips**: remain on the default stage.
- **Legacy modes** (`universal`, `landscape`, `portrait`, `audio`): never receive clips from a
  non-default stage category.

## OBS URLs

```text
Default:  http://localhost:3847/overlay/browser?mode=stage
Category: http://localhost:3847/overlay/browser?mode=stage&category=green-screen
```

`mode=stage` is still the renderer. `category` is the destination. Without `category`, the
default category is used. An unknown category key shows an error in the overlay page and never
falls back to the default stage.

A category key is generated from its name at creation and never changes when the category is
renamed.

## Routing and playback

- The backend only sends a video event to stage clients of its category.
- Pressing Play uses the clip's category, then resolves the area as: explicit Play in area →
  clip default area → category orientation mapping → category fullscreen/first area.
- An explicit area from another category is rejected by the backend.
- Playing or stopping a clip affects only its category. The global Stop all endpoint still
  stops every surface.
- If no client is connected for the clip's category, the play is not redirected. The API
  returns `connected_clients: 0` together with `stage_category_key` and `stage_category_name`.
- Todo list overlay events remain on the default stage only.

## Mirror

Video clips have a playback-only `mirror` flag. When enabled, the overlay mirrors the rendered
slot horizontally (`scaleX(-1)`), after layout and display crop are applied. The MP4 is never
modified. Capturing a thumbnail with **Use current video frame** bakes the mirror into the
generated JPEG when the option is enabled, so the card thumbnail matches playback; the source
MP4 stays untouched. The clip editor shows the mirror live in the trimmer preview (crop mode
stays in source coordinates so handles remain aligned).

## Fade

Each stage category stores `fade_in_ms` and `fade_out_ms` (0–5000 ms). `0` means a hard cut:

- no opacity animation on entry;
- no early fade-out lead before the clip ends;
- immediate removal when stopped or replaced.

This is required for sources where OBS applies Chroma Key, because partial opacity changes the
green color and hurts keying. The default category keeps 400/400 ms. New categories start at
0/0 ms (layout areas and mappings are copied, effects are not).

The overlay URL can override either value for that browser source:

```text
?mode=stage&category=green-screen&fade_in_ms=0&fade_out_ms=0
```

Precedence: URL override → value sent with the play event (snapshot of the category at play
start) → fetched category → 400 ms legacy fallback. Invalid or out-of-range URL values are
ignored.

## API summary

- `GET /api/stage-categories` — categories with `area_count`, `clip_count`,
  `connected_clients`.
- `GET /api/stage-categories/by-key/:key` — public lookup used by the overlay page.
- `POST /api/stage-categories` — `{ name, copy_from_id? }`; copies areas/mappings, fade 0/0.
- `PATCH /api/stage-categories/:id` — name, color, fade, orientation defaults. `key` and
  `is_default` are immutable.
- `DELETE /api/stage-categories/:id` — moves clips to default (clears default area) and deletes
  the category's areas. Default category returns 409.
- `GET /api/layout-areas?stage_category_id=:id` — optional category filter; omitted lists all.
- `PATCH /api/clips/:id/metadata` — accepts `stage_category_id` and validates that
  `default_layout_area_id` belongs to the target category.
- Clip create/update forms accept `stage_category_id` and `mirror` (`0`/`1`) for videos.
  Play events carry `mirror: boolean`; layout areas are validated against the target category.

## Migration

Existing installations create a default stage category, assign all existing layout areas and
video clips to it, copy legacy orientation mapping settings, and rebuild `layout_areas` to
remove the global unique area name. Existing `?mode=stage` URLs keep working unchanged.
