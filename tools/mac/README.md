# Apple Silicon launcher

Build from the game project after the runtime assets finish updating.

```sh
npm run build
sh tools/mac/build.sh package
```

Use Go 1.24 or later with its standard library. Set `GO_BIN` to the full path of a local Go compiler if needed. The script checks `work/mac/toolchain/go/bin/go` before using the Go compiler on PATH. It disables module and toolchain downloads. Exclude the generated `work/mac` directory from any separate source release.

* `sh tools/mac/build.sh test` cross-compiles the launcher for macOS arm64, runs a headless native server on a temporary loopback port, verifies a small fixture ZIP and runs Go vet. It needs no game build and opens no browser.
* `sh tools/mac/build.sh check` also checks production inputs, including the 12 full and lightweight lighting fields with their scattering data, the matched suit model, visibility map and detail tables, credits and entry points.
* `sh tools/mac/build.sh package` runs all checks, then streams the game directly into `work/mac/Highwire-Mac.zip`. It writes a SHA-256 digest in `work/mac/Highwire-Mac.zip.sha256`.

* `sh tools/mac/build.sh serve` prepares the same archive in memory, prints local ZIP and checksum URLs and serves only those files on an automatically selected loopback port. It supports byte ranges for resuming downloads. Allow about 1.5 GB of spare memory for the game archive. The endpoint lasts until you stop the command. It is accessible only on the machine running it.

The packaged app serves the game at `http://127.0.0.1:49271/` and opens Chrome if installed, otherwise Safari. Keeping the original address and browser profile preserves saves. An occupied port shows a message without opening or stopping the other app. The launcher stops five seconds after the last game tab closes or two minutes after an unsuccessful startup.

Read [Start Here](internal/packageapp/Start-Here.txt) for save transfer and Node fallback instructions. The Go linker creates an ad-hoc signature for the executable. The bundle has no Developer ID signature or Apple notarization. Finder behavior and graphics performance still need testing on a Mac.

For a headless smoke test on a Mac, use `Highwire.app/Contents/MacOS/Highwire --no-open` in the extracted Highwire folder. The [older C launcher](legacy/highwire.c) is preserved for reference and excluded from the app.
