jQuery(() => {
    const { extensionSettings, getRequestHeaders, saveSettingsDebounced } = SillyTavern.getContext();
    const settings = extensionSettings.silence_player ??= {};
    // STE Voice identifies this player by the same-origin path in its src attribute.
    const audioPath = new URL('./silence.m4a', import.meta.url).pathname;
    const mediaSession = typeof MediaMetadata === 'function' ? navigator.mediaSession : undefined;
    const coverFormats = new Map([['image/jpeg', 'jpg'], ['image/png', 'png']]);
    const maxCoverSize = 5 * 1024 * 1024;
    const container = document.getElementById('silence_container') ?? document.getElementById('extensions_settings');
    const drawer = $(`
    <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>Silence Player</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <div class="silence-player-panel">
                <div class="silence-player-transport">
                    <div class="silence-player-audio"></div>
                    <button type="button" class="silence-player-toggle">
                        <i class="fa-solid fa-play" aria-hidden="true"></i>
                        <span>Play</span>
                    </button>
                    <button type="button" class="silence-player-rebuild">
                        <i class="fa-solid fa-arrow-rotate-right" aria-hidden="true"></i>
                        <span>Rebuild &amp; Play</span>
                    </button>
                </div>
                <label class="silence-player-option">
                    <input type="checkbox" role="switch" class="silence-player-autostart">
                    <span class="silence-player-switch" aria-hidden="true"></span>
                    <span>Start playback automatically</span>
                </label>
                <div class="silence-player-status" role="status" hidden></div>
                <details class="silence-player-track">
                    <summary>Track information</summary>
                    <form class="silence-player-track-form">
                        <fieldset>
                            <div class="silence-player-cover-row">
                                <div class="silence-player-cover">
                                    <i class="fa-solid fa-compact-disc" aria-hidden="true"></i>
                                    <img alt="Cover preview" hidden>
                                </div>
                                <div>
                                    <div class="silence-player-track-actions">
                                        <input type="file" accept="image/jpeg,image/png" aria-label="Cover image" hidden>
                                        <button type="button" class="menu_button silence-player-choose-cover">Choose cover</button>
                                        <button type="button" class="menu_button silence-player-remove-cover" hidden>Remove cover</button>
                                    </div>
                                    <small>JPG or PNG, up to 5 MB</small>
                                </div>
                            </div>
                            <div class="silence-player-track-fields">
                                <label>Track title<input type="text" name="title" class="text_pole" maxlength="120"></label>
                                <label>Album<input type="text" name="album" class="text_pole" maxlength="120"></label>
                                <label>Author / artist<input type="text" name="author" class="text_pole" maxlength="120"></label>
                                <label>Composer<input type="text" name="composer" class="text_pole" maxlength="120"></label>
                            </div>
                            <button type="submit" class="menu_button">Save track information</button>
                        </fieldset>
                        <div class="silence-player-status silence-player-track-status" role="status" hidden></div>
                    </form>
                </details>
            </div>
        </div>
    </div>`).appendTo(container);

    const controls = drawer.find('.inline-drawer-content')[0];
    const toggle = drawer.find('.silence-player-toggle')[0];
    const status = drawer.find('.silence-player-panel > .silence-player-status')[0];
    const form = drawer.find('.silence-player-track-form')[0];
    const fields = form.querySelector('fieldset');
    const coverInput = form.querySelector('input[type="file"]');
    const coverPreview = form.querySelector('.silence-player-cover img');
    const coverPlaceholder = form.querySelector('.silence-player-cover i');
    const removeCover = form.querySelector('.silence-player-remove-cover');
    const trackStatus = form.querySelector('.silence-player-track-status');
    let draftCover = settings.trackInfo?.coverPath ?? '';
    let previewUrl = '';
    let silenceIsCurrent = false;
    let publishedMetadata = null;
    let audio = createAudio();
    drawer.find('.silence-player-audio').append(audio);

    for (const input of form.querySelectorAll('input[type="text"]')) {
        input.value = settings.trackInfo?.[input.name] ?? '';
    }
    showCover(draftCover);

    function showStatus(message) {
        status.textContent = message;
        status.hidden = !message;
    }

    function cancelAutoplayRetry() {
        document.removeEventListener('click', retryAutoplay, true);
    }

    function showTrackStatus(message) {
        trackStatus.textContent = message;
        trackStatus.hidden = !message;
    }

    function showCover(src) {
        if (src) {
            coverPreview.src = src;
        } else {
            coverPreview.removeAttribute('src');
        }
        coverPreview.hidden = !src;
        coverPlaceholder.hidden = Boolean(src);
        removeCover.hidden = !src;
    }

    function setCoverDraft(cover, nextPreviewUrl = '') {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        draftCover = cover;
        previewUrl = nextPreviewUrl;
        showCover(previewUrl || draftCover);
    }

    async function uploadCover(file) {
        const image = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
        const response = await fetch('/api/images/upload', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                image,
                format: coverFormats.get(file.type),
                ch_name: 'silence-player',
                filename: `cover-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`,
            }),
        }).catch(error => {
            throw new Error(`Could not reach the upload endpoint. ${error.message}`, { cause: error });
        });
        const result = await response.json().catch(() => undefined);
        if (!response.ok) {
            const serverMessage = typeof result?.error === 'string' ? result.error.trim().slice(0, 180) : '';
            const hint = response.status === 413 ? ' Choose a smaller image.' : '';
            throw new Error(`HTTP ${response.status}.${serverMessage ? ` ${serverMessage}` : ''}${hint}`);
        }
        if (result === undefined) {
            throw new Error('The upload endpoint returned a response that was not JSON.');
        }
        // TauriTavern returns a relative path; SillyTavern includes the leading slash.
        const path = result?.path;
        if (typeof path !== 'string' || !/^\/?user\/images\/.+/.test(path)) {
            throw new Error('The server did not return a user image path.');
        }
        return path.startsWith('/') ? path : `/${path}`;
    }

    function clearMediaMetadata() {
        if (publishedMetadata && mediaSession.metadata === publishedMetadata) {
            mediaSession.metadata = null;
        }
        publishedMetadata = null;
    }

    function applyMediaMetadata() {
        if (!mediaSession) return;
        const { title, album, author, composer, coverPath } = settings.trackInfo ?? {};
        if (!title && !album && !author && !composer && !coverPath) {
            clearMediaMetadata();
            return;
        }
        publishedMetadata = new MediaMetadata({
            title: title || 'Silence Player',
            artist: author || composer || '',
            album: album || '',
            artwork: coverPath ? [{ src: new URL(coverPath, document.baseURI).href }] : [],
        });
        mediaSession.metadata = publishedMetadata;
    }

    function updatePlaybackButton() {
        toggle.querySelector('i').className = audio.paused ? 'fa-solid fa-play' : 'fa-solid fa-pause';
        toggle.querySelector('span').textContent = audio.paused ? 'Play' : 'Pause';
    }

    function createAudio() {
        const player = document.createElement('audio');
        player.controls = true;
        player.loop = true;
        player.preload = 'none';
        player.src = audioPath;
        player.setAttribute('aria-label', 'Silent audio');
        player.addEventListener('play', updatePlaybackButton);
        player.addEventListener('pause', updatePlaybackButton);
        player.addEventListener('playing', () => {
            if (player === audio) {
                silenceIsCurrent = true;
                cancelAutoplayRetry();
                showStatus('');
                applyMediaMetadata();
            }
        });
        player.addEventListener('pause', () => {
            if (player === audio && player.paused) {
                silenceIsCurrent = false;
                clearMediaMetadata();
            }
        });
        return player;
    }

    function retryAutoplay(event) {
        // Let the player controls handle clicks inside the drawer.
        if (!event.isTrusted || controls.contains(event.target)) {
            return;
        }
        cancelAutoplayRetry();
        void playAudio(audio);
    }

    async function playAudio(player, isStartup = false) {
        try {
            await player.play();
        } catch (error) {
            if (player !== audio || (error.name === 'AbortError' && player.paused)) {
                return;
            }
            if (isStartup && error.name === 'NotAllowedError') {
                if (settings.autoStart !== false) {
                    showStatus('Autoplay was blocked. Playback will retry on your next page click.');
                    document.addEventListener('click', retryAutoplay, true);
                }
                return;
            }
            showStatus('Could not start playback. Try Rebuild & Play.');
            console.warn('[Silence Player] Could not start playback:', error);
        }
    }

    if (mediaSession) {
        // Media Session is shared by all players in this document, including STE Voice.
        document.addEventListener('playing', (event) => {
            if (event.target instanceof HTMLMediaElement && event.target !== audio) {
                silenceIsCurrent = false;
                clearMediaMetadata();
            }
        }, true);
    }

    form.querySelector('.silence-player-choose-cover').addEventListener('click', () => coverInput.click());
    coverInput.addEventListener('change', async () => {
        const file = coverInput.files[0];
        coverInput.value = '';
        if (!file) return;
        if (!coverFormats.has(file.type) || file.size > maxCoverSize) {
            showTrackStatus('Choose a JPG or PNG image up to 5 MB.');
            return;
        }

        fields.disabled = true;
        const url = URL.createObjectURL(file);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            setCoverDraft(file, url);
            showTrackStatus('');
        } catch {
            URL.revokeObjectURL(url);
            showTrackStatus('Could not open this image. Choose another cover.');
        } finally {
            fields.disabled = false;
        }
    });

    removeCover.addEventListener('click', () => {
        setCoverDraft('');
        showTrackStatus('');
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (fields.disabled) return;
        const values = new FormData(form);
        const trackInfo = {
            title: values.get('title').trim(),
            album: values.get('album').trim(),
            author: values.get('author').trim(),
            composer: values.get('composer').trim(),
            coverPath: draftCover,
        };
        if (draftCover instanceof File) {
            fields.disabled = true;
            showTrackStatus('Uploading cover…');
            try {
                trackInfo.coverPath = await uploadCover(draftCover);
            } catch (error) {
                showTrackStatus(`Could not upload the cover. ${error.message}`);
                console.warn('[Silence Player] Could not upload artwork.', error.message, error);
                return;
            } finally {
                fields.disabled = false;
            }
        }

        settings.trackInfo = trackInfo;
        setCoverDraft(trackInfo.coverPath);
        saveSettingsDebounced();
        if (silenceIsCurrent && !audio.paused) applyMediaMetadata();
        showTrackStatus('Track information updated.');
    });

    drawer.find('.silence-player-autostart').prop('checked', settings.autoStart !== false).on('change', function () {
        settings.autoStart = this.checked;
        if (!settings.autoStart) {
            cancelAutoplayRetry();
            showStatus('');
        }
        saveSettingsDebounced();
    });

    toggle.addEventListener('click', () => {
        cancelAutoplayRetry();
        showStatus('');
        if (audio.paused) {
            void playAudio(audio);
        } else {
            audio.pause();
        }
    });

    drawer.find('.silence-player-rebuild').on('click', () => {
        cancelAutoplayRetry();
        showStatus('');
        silenceIsCurrent = false;
        clearMediaMetadata();

        const previousAudio = audio;
        audio = createAudio();
        updatePlaybackButton();
        previousAudio.pause();
        previousAudio.removeAttribute('src');
        previousAudio.load();
        previousAudio.replaceWith(audio);

        // Call play during the click so browsers can use the user gesture.
        void playAudio(audio);
    });

    if (settings.autoStart !== false) {
        void playAudio(audio, true);
    }
});
