# Content panels

**Content panels** are persistent OBS Browser Source destinations. Each panel has a fixed URL and displays whichever registered content is currently assigned to it. **Twitch presets** can swap that content without changing anything inside OBS.

## Concepts

| Term | Meaning |
| --- | --- |
| **Content library** | Reusable compositions: a 16:9 background image plus independent animated text layers. |
| **Content panel** | A reserved destination in OBS with a name, a stable key, a fixed URL, and an optional default content. |
| **Preset mapping** | A Twitch preset selects one content item per panel. Panels left unset use their own default content. |

Content panels are separate from **Layout areas** (video slot geometry) and **Control panels** (control dashboards).

## OBS setup

1. Open **Content panels** in the app.
2. Create the panel (for example `Fundo já vai começar`) and choose its default content.
3. Copy the visible **OBS Browser Source URL**:

   ```text
   http://localhost:3847/overlay/panel/fundo-ja-vai-comecar
   ```

   Development uses the Vite port (`5173`). The URL is generated from the panel key and never changes when the panel is renamed.

4. In OBS, add a **Browser** source to the desired scene, paste the URL, set **1920×1080**, and keep the background transparent.
5. Repeat for the other panels/scenes. One panel is one Browser Source; a single page does not host multiple panels.

The overlay renders only the current content. When the panel has no content, the page is transparent.

## Applying content

- **Show now** on a panel changes its content locally without touching Twitch.
- In a Twitch preset, the **Content panels** section selects the content for each panel (or leaves it on **Panel default**).
- Applying the preset updates Twitch first. Only after that succeeds does the app resolve every panel, persist the current content and notify connected OBS sources via SSE.
- Every panel is resolved on apply: an explicit preset mapping wins; otherwise the panel's own default content is used (or the panel becomes transparent when it has no default).
- If the Twitch update fails, no panel content changes.

## Content editor

- The canvas is authored at **1920×1080** and scaled uniformly to 16:9. Drag text layers or edit position, anchor, alignment and font size numerically. Position X/Y fields use canvas pixels.
- Keyboard: with a layer selected and focus outside form fields, arrow keys nudge by **1 px**; `Shift` + arrow nudges by **10 px**. Keyboard movement never snaps.
- Guides (editor only): center, thirds and a 96 px safe margin on every side (5% horizontal, 8.8889% vertical); `Guides` and `Snap` toggles. While dragging, layers snap to canvas guides and to other layers' edges/centers, with active guides highlighted. Hold `Alt` while dragging to disable snapping temporarily.
- Background uploads accept JPEG, PNG and WebP up to 10 MB and are stored under the app data `media/content-backgrounds` directory.
- Text layers are single-line. Use separate layers for lines such as `A LIVE` and `JÁ VAI COMEÇAR`.
- Animations: **Static**, **Drop**, **Typewriter**, **Slam**, with loop duration and letter delay.
- Text shadow is configurable per layer: enable/disable, color, opacity, X/Y offset and blur (values in the 1920×1080 scale). This replaces OBS CSS overrides such as `text-shadow: 3px 3px 3px #ffffff`.
- Background uploads accept JPEG, PNG and WebP up to 10 MB and are stored under the app data `media/content-backgrounds` directory.
- Fonts: choose any family from **Google Fonts** by name or suggestion. The first use downloads the family (Latin/Latin-ext WOFF2 files) into `media/content-fonts`; later editor previews and OBS overlays load it locally and work offline. If a new font cannot be downloaded, the editor reports the error and does not save with a silent fallback.

## API summary

| Method | Route | Description |
| --- | --- | --- |
| `GET/POST` | `/api/content-items` | List / create content. |
| `GET/PUT/DELETE` | `/api/content-items/:id` | Read, save or delete content. |
| `POST` | `/api/content-items/:id/duplicate` | Duplicate content with layers and background file. |
| `GET/POST/DELETE` | `/api/content-items/:id/background` | Read, upload or remove the background image. |
| `GET/POST` | `/api/content-panels` | List / create panels. |
| `PUT/DELETE` | `/api/content-panels/:id` | Rename/edit defaults or delete a panel. |
| `POST` | `/api/content-panels/:id/show` | Show content now (`{ content_id }`, or `null`). |
| `POST` | `/api/content-panels/:id/reset-default` | Restore the panel default content. |
| `GET` | `/api/content-panels/by-key/:key` | Overlay snapshot for the panel. |
| `GET` | `/api/content-panels/:key/events` | SSE stream: initial snapshot plus live content updates. |
| `GET/POST` | `/api/content-fonts` | List cached fonts / resolve and download a Google Fonts family. |
| `GET` | `/api/content-fonts/:slug/font.css` and `/:slug/:file` | Locally cached font CSS and WOFF2 files. |

Twitch preset responses include `content_panels: [{ panel_id, content_id }]`. Saving, duplicating and applying presets preserve and use these mappings.
