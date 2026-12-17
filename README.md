# Silence Player

Loops a silent audio track to help keep the SillyTavern tab alive in the background.

Open **Extensions → Silence Player** to control playback.

- **Start playback automatically** is enabled by default. Changes are saved and apply when SillyTavern starts. If the browser blocks autoplay, the extension retries once on the next click outside the player controls. Turning the setting off also cancels a pending retry.
- **Play / Pause** controls the current track without rebuilding the player.
- **Rebuild & Play** unloads the current audio, creates a new player, and starts playback from the same click. Use it if tapping Play leaves the system media player paused, for example on iOS.
- **Track information** lets you set an optional track title, album, author or artist, composer, and JPG or PNG cover up to 5 MB. Use **Save track information** to keep these settings and the cover with your SillyTavern account. To clear the custom information, empty the fields, remove the cover, and save again.

While the silent track is playing, browsers with Media Session support can show its title, album, artist, and cover in system media controls. The artist line uses the author when provided and falls back to the composer. Both credits are available in the extension panel.

This fork added the startup and rebuild controls on 2026-12-07.

Silence copyright: henk717
