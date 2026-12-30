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

Download the latest release for macOS (Apple silicon or Intel) or Windows from the
[Releases page](https://github.com/SiebeLeysen/AstroTimeline/releases). The app checks for
updates once per launch and asks before installing them. Updates are signed and refused if
the signature does not match. On Linux, build it from source (see [For developers](#for-developers)).

### First launch

The app is not signed with an Apple or Microsoft developer certificate, so the system warns
you the first time you open it. This is expected and only happens once.

- **macOS:** Gatekeeper blocks the app. Right-click (or Control-click) AstroTimeline in
  Applications and choose **Open**, then **Open** again. On macOS 15 (Sequoia) and later
  that shortcut is gone: open the app once, close the warning, then go to
  **System Settings > Privacy & Security** and click **Open Anyway**.
  If macOS instead says the app "is damaged and can't be opened", it's the download
  quarantine flag, not a broken file. Move the app to Applications and run
  `xattr -cr /Applications/AstroTimeline.app` in Terminal, then open it again.
- **Windows:** if SmartScreen shows "Windows protected your PC", click **More info**, then
  **Run anyway**.

## Getting started

1. **Import your photos.** Use *Import photos* on the Timeline's welcome card or in Library,
   or drop images onto the window. Capture dates, targets and exposure details are read from
   the file (EXIF and file name) where possible, and photos taken on the same night are
   grouped into a session.
   - **Seestar or DWARF?** Choose *Seestar or DWARF* on the welcome card (or *Import > Seestar
     or DWARF* in Library > Sessions) and pick the SD card, USB drive or a copied folder.
     Nights, targets and the scope's gear are made for you.
   - **Own camera?** *Import > Folder of subs* in Library > Sessions reads the headers of your FITS
     or XISF subs, so each night shows its integration per filter and the gear used.
2. **Set your observing location** in Settings (decimal degrees, north and east positive).
   The Planner, rise and set times, weather and local events need it.
3. **Add your telescope and camera** in Equipment (optional). The Planner frames targets in
   your field of view.

Search everything with the Search button in the sidebar, or press <kbd>⌘K</kbd>
(<kbd>Ctrl K</kbd> on Windows and Linux).

### Supported image formats

- **Photos** (the Library and Timeline): JPG, PNG and TIFF. Export your stacked result as a
  16-bit TIFF or a JPG from your stacking or processing software.
- **Subs** (Sessions): FITS and XISF. Only the headers are read, to fill in nights, targets,
  filters, exposure and gear; the subs themselves are not shown as images.
- Camera RAW files are not read.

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

### Smart telescopes (Seestar, DWARF)

In Sessions, **Import > Seestar or DWARF** takes a ZWO Seestar S50/S30 or Dwarflab DWARF II/3 folder: the SD card or USB drive itself, or a copy on your computer. The app recognises the folder, files every sub under its night, and makes the targets and the scope's gear for you. **Import > Sync smart scope again** re-reads the same folder later and adds only new subs.

- Seestar: `MyWorks/<target>_sub/Light_<target>_<exp>s_<filter>_<YYYYMMDD-HHMMSS>.fit`.
- DWARF: `DWARF_RAW_<target>_EXP_<exp>_GAIN_<gain>_<date-time>/`, with `shotsInfo.json` when present.

Header values always win; the file and folder names only fill gaps. Stacked results the scope made (`Stacked_*`, `stacked*`) are left out of the subs. Times in file names are read in this computer's time zone.

### Something not working?

Use *Settings > Report a problem*, or [open an issue](https://github.com/SiebeLeysen/AstroTimeline/issues/new?template=bug_report.yml).

### More detail

[docs/how-it-works.md](docs/how-it-works.md) describes each part in depth: appearance and
the live sky, timeline previews, the photo library, Planner previews and exporting.

## For developers

Built with React, TypeScript, Tauri 2, Rust and SQLite.

Install Node.js (LTS), Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/), then:

```bash
npm install
npm run tauri dev      # run the app
npm test               # frontend tests
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build    # installers in src-tauri/target/release/bundle/
```

To work on the UI without the Rust side, `npm run dev` with the mocked backend in
[scripts/readme-media](scripts/readme-media/README.md) serves made-up sample data in the browser.

To publish a version, see [docs/releasing.md](docs/releasing.md).

The frontend lives in `src/` (pages, components, services, styles); the Rust backend,
database and file reading in `src-tauri/src/`.

## License

AstroTimeline is free software, licensed under the [GNU General Public License v3.0](LICENSE).
