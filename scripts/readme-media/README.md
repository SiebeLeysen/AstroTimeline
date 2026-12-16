# README media

Screenshots and the demo GIF in `docs/screenshots/` come from the app's web UI running
in a browser with a mocked Tauri backend (`mock.js`). The mock serves seeded, made-up
sample data (about 220 photos over 2024 to 2026, sessions, gear, events) and draws
synthetic nebula thumbnails, so no real library is needed or exposed.

```sh
npm run dev                      # in the repo root, serves http://localhost:5173
node scripts/readme-media/shoot.js   # screenshots into scripts/readme-media/out/
node scripts/readme-media/demo.js    # WebM into scripts/readme-media/vid/
```

Convert the video to a GIF with ffmpeg:

```sh
ffmpeg -ss 2.5 -i vid/<file>.webm -vf "fps=8,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" demo.gif
```

The clock is fixed to 16 December 2026, 20:30 Brussels time, so the Planner shows a night.
Requires Playwright (`npm i -D playwright` or a global install).
