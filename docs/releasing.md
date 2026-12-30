# Releasing

1. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and merge.
2. Tag the merge commit and push the tag: `git tag v1.2.3 && git push origin v1.2.3`.

The [Release workflow](../.github/workflows/release.yml) builds for Apple silicon, Intel Macs and Windows,
uploads everything to a draft, and publishes it once every build succeeds.

## Notarising the Mac app

Without an Apple certificate the Mac app is ad-hoc signed, and macOS warns people on first launch. To
remove the warning you need a paid [Apple Developer Program](https://developer.apple.com/programs/) membership.

1. Create a **Developer ID Application** certificate and export it from Keychain Access as a `.p12` with a password.
2. Create an app-specific password at [account.apple.com](https://account.apple.com).
3. Add these six repository secrets under Settings > Secrets and variables > Actions. Add all of them or
   none: the workflow stops if only some are set.

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | The `.p12` as base64: `base64 -i certificate.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | The password you gave the `.p12` |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID` | Your Apple account email |
| `APPLE_PASSWORD` | The app-specific password |
| `APPLE_TEAM_ID` | The ten-character team ID |

The next release is then signed and notarised, with no change to the code. Afterwards, shorten the
macOS part of "First launch" in the README. Reference:
[Tauri: macOS code signing](https://v2.tauri.app/distribute/sign/macos/).
