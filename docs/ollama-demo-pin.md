# Ollama demo pin: 0.40.13

Handoff's demo now runs an isolated **Ollama 0.40.13** CLI server. This version was explicitly authorized for a new method; the preserved Stage 6f R2 baseline remains on 0.40.12. Model files, model digests and thresholds were retained.

The installed executable and all 983 runtime-library files were copied and hash-verified under `%LOCALAPPDATA%\Handoff\ollama-pins\0.40.13`. This copy contains no tray app or updater. The original installation remains in place.

The supported SQLite `auto_update_enabled` setting was changed to false, the original tray startup shortcut was preserved outside Startup, and the already-staged installer was moved intact into a private quarantine. Merely disabling downloads would not prevent an existing installer from running at tray-app startup. No installer was run or deleted. See the official [update setting](https://github.com/ollama/ollama/blob/v0.40.13/app/updater/updater.go) and [staged Windows update behavior](https://github.com/ollama/ollama/blob/v0.40.13/app/updater/updater_windows.go).

A replacement login shortcut starts the pinned `ollama serve` headlessly, verifies the executable hash, retains the existing model directory, binds to `127.0.0.1:11434`, and sets `OLLAMA_NO_CLOUD=1`. API-key environment variables are removed from that server process; the project `.env` and user/machine environment values were not changed. The existing local Ollama identity was retained. The [official Windows documentation](https://github.com/ollama/ollama/blob/v0.40.13/docs/windows.mdx) documents the standalone CLI distribution.

The running server returned 0.40.13, all eight installed model digests matched before/after, the tray process was absent, and headless login startup was present. [The public receipt](../config/ollama-demo-pin.json) contains only version, hashes, counts and control states. Setup sent no model prompts and made no cloud calls.

Private rollback records are under `%LOCALAPPDATA%\Handoff\ollama-pins\demo-pin-state`: the previous update-setting boolean, original shortcut, quarantined updater and startup script. Nothing there is committed. Do not relaunch the tray app or restore the staged updater before the demo. Releasing the pin is a separate explicit operation; no automatic rollback or update is scheduled. The S4 runtime guard also rejects an unexpected server version.
