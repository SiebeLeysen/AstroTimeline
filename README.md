# AstroTimeline

**Your astrophotography journal on one timeline.** AstroTimeline is a desktop app for
astrophotographers. It puts your photos, observing sessions and the sky's events on one
timeline, and keeps an overview of your targets, nights and gear. Everything stays on your
computer.

![AstroTimeline timeline in dark mode](docs/screenshots/timeline-dark.jpg)

<p align="center">
  <img src="docs/screenshots/demo.gif" alt="Short tour: timeline zoom levels, the Planner, sessions and targets" width="800">
</p>

## What it does

| | |
| --- | --- |
| ![Timeline zoomed out to years](docs/screenshots/timeline-years.jpg) | ![Timeline zoomed to single nights](docs/screenshots/timeline-nights.jpg) |
| **Timeline.** Zoom from years to months to single nights. Each night gets a tile with its best photo; eclipses, meteor showers and planet events sit alongside. | **Nights.** Every imaging night, with targets, integration time and the moon phase. |
| ![Planner with tonight's sky quality and the week ahead](docs/screenshots/planner-dark.jpg) | ![Sessions calendar and integration totals](docs/screenshots/library-sessions.jpg) |
| **Planner.** Tonight's sky quality from clouds, moon, humidity, wind and dew risk, the best window, and a seven-night outlook. | **Sessions.** A calendar of imaged and planned nights, total integration, and integration per target and filter. |
| ![Targets with goals and a sky coverage map](docs/screenshots/library-targets.jpg) | ![Photo library grouped by target](docs/screenshots/library-photos.jpg) |
| **Targets.** Progress towards an integration goal per target, and a sky map of what you have photographed. | **Library.** Photos grouped by target, with raw, stacked and processed versions kept together. |
| ![Equipment inventory](docs/screenshots/equipment.jpg) | ![Export dialog with a poster preview](docs/screenshots/export-preview.jpg) |
| **Equipment.** Telescopes, cameras, mounts and filters, with how often each was used. | **Export.** A PNG poster with one card per night, plus sessions as CSV or the full library as JSON. |

Light mode follows the time of day and the weather at your observing location:

![Timeline in light mode](docs/screenshots/timeline-light.jpg)

_Screenshots use made-up sample data. See [scripts/readme-media](scripts/readme-media/README.md)
to regenerate them._

## Install

Download the latest release for macOS or Windows from the
[Releases page](https://github.com/SiebeLeysen/AstroTimeline/releases). The app checks for
updates once per launch and asks before installing them. Updates are signed and refused if
the signature does not match.

## Getting started

1. **Import your photos.** Use *Import photos* on the Timeline's welcome card or in Library,
   or drop images onto the window. Capture dates, targets and exposure details are read from
   the file (EXIF and file name) where possible, and photos taken on the same night are
   grouped into a session.
2. **Set your observing location** in Settings (decimal degrees, north and east positive).
   The Planner, rise and set times, weather and local events need it.
3. **Add your telescope and camera** in Equipment (optional). The Planner frames targets in
   your field of view.

Search everything with the Search button in the sidebar, or press <kbd>⌘K</kbd>
(<kbd>Ctrl K</kbd> on Windows and Linux).

### Supported image formats

JPG, PNG and TIFF. FITS, XISF and camera RAW files are not read yet: export your stacked
result as a 16-bit TIFF (or a JPG) from your stacking or processing software first.

### Where your data lives

The library is a single SQLite file in your user data folder:

- macOS: `~/Library/Application Support/AstroTimeline/`
- Windows: `%APPDATA%\AstroTimeline\`
- Linux: `~/.local/share/AstroTimeline/`

Your image files are referenced in place, never copied or changed. Use *Settings > Backup*
to save the library to one file. Backups leave out your ASTAP program path, and restoring a
backup keeps the one on this computer. If you move your image
folders, *Locate folder* on the Library's missing-files banner relinks photos by file name.

### Privacy

Images are never uploaded. Eclipses, planets and moon times are computed on your computer.
To show the sky, the app contacts:

| Service | Used for | Receives |
| --- | --- | --- |
| Open-Meteo | Weather forecast and past night weather | Your location |
| US Naval Observatory | Seasons | Nothing personal |
| Wikipedia, Wikimedia Commons | Reference pictures | Target names |
| CDS (Strasbourg), NASA SkyView | Survey previews | Sky coordinates |
| GitHub | Object catalogue, app updates | Nothing personal |

### Optional: plate solving

Install [ASTAP](https://www.hnsky.org/astap.htm) with a star database, then choose the
program in *Settings > Advanced: plate solving*. *Identify target* then appears on photos.

## Features

- Import and manage astrophotography images, grouped by target and by night
- Edit image metadata (target, capture date, exposure, equipment, notes)
- Interactive observation timeline with sky events, moon phase and weather
- Planner for tonight's best targets, framed for your setup
- High-resolution PNG timeline export with target names and individual photo selection
- Local SQLite storage with backup and restore
- Native desktop application for macOS, Windows and Linux

## Smart telescopes (Seestar, DWARF)

In Sessions, **Import smart scope...** takes a ZWO Seestar S50/S30 or Dwarflab DWARF II/3 folder: the SD card or USB drive itself, or a copy on your computer. The app recognises the folder, files every sub under its night, and makes the targets and the scope's gear for you. **Sync scope again** re-reads the same folder later and adds only new subs.

- Seestar: `MyWorks/<target>_sub/Light_<target>_<exp>s_<filter>_<YYYYMMDD-HHMMSS>.fit`.
- DWARF: `DWARF_RAW_<target>_EXP_<exp>_GAIN_<gain>_<date-time>/`, with `shotsInfo.json` when present.

Header values always win; the file and folder names only fill gaps. Stacked results the scope made (`Stacked_*`, `stacked*`) are left out of the subs. Times in file names are read in this computer's time zone.

## Technology Stack

- React
- TypeScript
- Tauri
- Rust
- SQLite

## Appearance and live sky

The sidebar offers **Light**, **Dark**, and **Auto**, remembered on this device.
Auto switches at sunrise and sunset at the observer location saved in Settings;
without a location it uses device time (daylight from 07:00 to 19:00).
Accents follow daylight, twilight, cloud cover, and rain probability in all modes.
Light (and Auto during daylight) uses a warm, weather-tinted palette and a
decorative celestial chart with orbits, constellations, and a drifting comet.
Dark keeps its animated stars, galaxies, and meteors. The artwork is decorative,
not a depiction of the current weather; the selected forecast day remains
highlighted in the Planner.
Weather uses the existing forecast service, refreshes every 30 minutes while the
app is visible, and is checked again on return. Unavailable or stale forecasts
leave time-based colors active. Precipitation probability is not presented as an
observation or a rain-specific probability. Saving a location updates the appearance.
The sky panel also illustrates the nearest hourly forecast (sun, clouds, fog,
drizzle, rain, freezing rain, snow, or thunderstorms) and shows available cloud
cover, wind speed, and precipitation probability. Conditions are forecasts, not
live sensor observations; snow and storm icons use Open-Meteo's hourly WMO code.

The compact sky strip above the Timeline shows the current astronomical moon phase and illuminated
percentage, updating every minute, independently of the Planner's selected night.
The moon is drawn north-up (not oriented to the local horizon). The Timeline
keeps most of the window for photos and events, with a fixed, non-scrolling sidebar.
The sidebar search button is removed; global search remains available with Cmd/Ctrl+K.
The timeline opens around the latest photo (or today when there are no photos),
and includes Overview / First / Today / Latest navigation, keyboard scrolling, and
a zoom slider alongside Shift + scroll zooming. Overview fits the full date range;
zooming and resizing preserve the date under the viewport center. Future event
cards include their dates. Reduced-motion preferences are respected.

## Timeline photo previews

Photo cards show the entire image over a soft, image-colored backdrop. Portrait
photos (such as Seestar captures) sit beside the title at their own proportions
instead of in a wide frame. Opening a portrait card also places the photo beside
its details without cropping it or adding a wide image border. Same-day bundles
show uncropped thumbnails. The original photos are not modified.

When available, target names from the [OpenNGC catalogue](https://github.com/mattiaverga/OpenNGC)
(Mattia Verga, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/))
replace catalogue numbers on the timeline and in exports. The original designation
remains visible in the details and the saved target is unchanged. The catalogue
downloads in the background if needed; without a connection, saved names still
appear and any previously cached names remain usable. If names arrive while an
export preview is open, create a new preview to include them.

Verified supplemental names cover the Wizard Nebula ([NGC 7380 / Sh2-142](https://en.wikipedia.org/wiki/NGC_7380))
and Eastern Veil Nebula (NGC 6992 / NGC 6995 / Caldwell 33, identified by OpenNGC).
These work even when the catalogue is unavailable or its cached common name is
blank. Other catalogue names take precedence when available; ambiguous
designations and custom titles are not guessed or renamed.

## Loading and browsing photos

The timeline shows skeleton cards and a loading message while photos, previews
and events are fetched. An unsuccessful load shows an error with a **Retry**
button rather than an empty timeline. Previously loaded items stay visible while
refreshing.

**Library > Photos** defaults to a target-grouped gallery. Each section shows a
target name, photo/capture counts and total integration; raw, stacked and processed
versions still share one capture tile and are not double-counted in integration.
Unassigned photos appear last. **All photos** restores a flat gallery, and the
view choice is remembered. Grouping is presentation-only and does not merge or
edit saved targets or photo versions.

Catalogue common names are shown in gallery headings, cards, target filters and
the lightbox when available, alongside saved designations. Searches match both.
Filters and sorting still apply before grouping, and lightbox navigation follows
the displayed gallery order. Photos and target labels appear before thumbnails
finish loading; preview placeholders identify images still being fetched.
Gallery cards use a compact thumbnail beside their details. Photos keep their
natural aspect ratio within a maximum of 96px wide by 150px high, including when
the metadata editor is open. There is no added image padding, blurred filler or
cropping; titles and notes are abbreviated in the card, with full details in the
editor.

## Planner target previews

The best-target list shows a matching Library photo when available, labelled
**Your photo**, reusing existing thumbnails where possible. If a local thumbnail
is slow, a reference image or survey preview can load while it is being prepared.
For other targets, the Planner looks for colour astrophotos on Wikimedia Commons
that match the target's catalogue designation or an unambiguous common name.
Each reference photo shows its creator, source and license, and is labelled
when cropped to fit the preview. These photographs are representative; their
processing and framing can differ from your setup. A failed reference lookup
can be retried without leaving the Planner. Reference matches are cached for
the current session; their photos may need a connection after restarting.

If no suitable reference photo is available, previews fall back to optical
survey cut-outs centred on the catalogue coordinates. CDS DSS2 colour and
NASA SkyView DSS2 red load in parallel; the latter is monochrome, and can be
replaced by the colour survey when available. Previews load near the visible
list, survey requests time out after eight seconds, and unavailable previews
offer **Retry**. Successful survey images are cached in the app's data directory
for later visits, including offline use. Older false-colour infrared caches are
no longer displayed. Opening a target can initially show its cached small
survey image while the larger preview loads; the detail view identifies the
survey and retains the setup's field-of-view overlay.

Reference lookups send target names to Wikimedia Commons; survey requests send
sky coordinates and field of view to the survey providers. Local photo paths
are not sent to these services.
Matching unambiguous catalogue aliases also counts those photos towards captured
status and integration time; versions of the same capture still count only once.

Solar-system targets use existing reference photos or immediately available
labelled illustrations, not a survey of the background sky. Loading and
unavailable states do not block rankings or planning actions.

## Exporting a timeline

Open **Timeline > Export** to select photos directly on the timeline. Nothing is
selected initially. Click photo cards (or individual rows in a same-day bundle)
to toggle inclusion; keyboard users can focus a card and press Space or Enter.
Use **Select all / Deselect all** to change all photos, including collapsed bundle
rows. Export mode shows all photos independently of normal timeline filters.
Events, planned sessions, moon markers, and other non-photo objects are never
exported. Cancel returns to the normal timeline without changing its filters.

Use the layout and resolution option cards to choose **Horizontal** (the default)
or **Vertical**, select **High (2x)** or **Standard (1x)** resolution, and optionally include dates and notes/descriptions
after clicking **Preview export**. Target names are always
included. **Create preview** renders the actual PNG; **Save PNG** opens the native
save dialog. **Back to selection** lets you adjust the photos on the timeline.

Exports read original JPEG, PNG, and TIFF files, resampling directly to lossless
PNG rather than using the timeline's compressed thumbnails. Images retain their
aspect ratio without cropping. Cards fit each image's dimensions instead of
reserving a fixed landscape-shaped image slot. Photos alternate above and below
a horizontal axis, or left and right of a vertical axis, with connectors, date
markers, and full target names. Follow the line left to right (horizontal) or top
to bottom (vertical) in chronological order; spacing is not proportional to
elapsed time. PNG dimensions adapt to the selected photos and text; high
resolution doubles both dimensions. Vertical output is 1920 px wide at 1x
(3840 px at 2x); horizontal output grows in width to fit the photos.
Output resolution does not add detail to small source images.

Missing or unreadable originals stop the export with an error; deselect the
affected image or restore its file before trying again. Very large posters are
rejected before allocating the canvas (maximum 16,000 px on either axis and
60 megapixels); select fewer items, omit descriptions, or choose Standard (1x).
MP4 is not included.

Export regression checks can be run with `npm test` (renderer and save flow,
using canvas/IPC test doubles) and
`cargo test --manifest-path src-tauri/Cargo.toml image_service::tests`
(original-file TIFF decoding and lossless resizing).
 
## Installation
 
### Prerequisites
 
Install the following:
 
- Node.js (LTS)
- Rust
 
Install Rust:
 
```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```
 
Install Tauri prerequisites:
 
https://tauri.app/start/prerequisites/
 
### Clone the Repository
 
```bash
git clone https://github.com/<username>/AstroTimeline.git
cd AstroTimeline
```
 
### Install Dependencies
 
```bash
npm install
```
 
### Run in Development Mode
 
```bash
npm run tauri dev
```
 
## Build
 
Create a production build:
 
```bash
npm run tauri build
```
 
Build artifacts can be found in:
 
```text
src-tauri/target/release/bundle/
```
 
Typical outputs:
 
```text
macOS -> AstroTimeline.app
Windows -> AstroTimeline.msi
Linux -> AstroTimeline.AppImage
```
 
## Project Structure
 
```text
src/
├── components/
├── pages/
├── services/
├── types/
└── App.tsx
 
src-tauri/
├── src/
├── Cargo.toml
└── tauri.conf.json
```
 
## Roadmap
 
- EXIF metadata extraction
- Automatic target recognition
- Equipment management
- Location management
- Observation sessions
- Celestial event planning
- Visibility calculations
 
## License
 
Private project. All rights reserved.
