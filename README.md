Markdown
# AstroTimeline
 
AstroTimeline is a native desktop application for astrophotographers that combines historical observations, astrophotography images, and future celestial events into a single timeline experience.
 
Built with React, TypeScript, Tauri, Rust, and SQLite.
 
## Features
 
- Import and manage astrophotography images
- Edit image metadata (target, capture date, description)
- Interactive observation timeline
- Local SQLite storage
- Native desktop application for macOS, Windows, and Linux
 
## Technology Stack
 
- React
- TypeScript
- Tauri
- Rust
- SQLite
 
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
