jQuery(() => {
    const { extensionSettings, saveSettingsDebounced } = SillyTavern.getContext();
    const settings = extensionSettings.silence_player ??= {};
    const audioUrl = new URL('./silence.m4a', import.meta.url).href;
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
                    <button type="button" class="silence-player-rebuild">
                        <i class="fa-solid fa-arrow-rotate-right" aria-hidden="true"></i>
                        Rebuild Audio &amp; Play
                    </button>
                </div>
                <label class="silence-player-option">
                    <input type="checkbox" role="switch" class="silence-player-autostart">
                    <span class="silence-player-switch" aria-hidden="true"></span>
                    <span>Start playback automatically</span>
                </label>
                <div class="silence-player-status" role="status" hidden></div>
            </div>
        </div>
    </div>`).appendTo(container);

    const controls = drawer.find('.inline-drawer-content')[0];
    const status = drawer.find('.silence-player-status')[0];
    let audio = createAudio();
    drawer.find('.silence-player-audio').append(audio);

    function showStatus(message) {
        status.textContent = message;
        status.hidden = !message;
    }

    function cancelAutoplayRetry() {
        document.removeEventListener('click', retryAutoplay, true);
    }

    function createAudio() {
        const player = document.createElement('audio');
        player.controls = true;
        player.loop = true;
        player.preload = 'none';
        player.src = audioUrl;
        player.setAttribute('aria-label', 'Silent audio');
        player.addEventListener('playing', () => {
            if (player === audio) {
                cancelAutoplayRetry();
                showStatus('');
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
            if (player !== audio) {
                return;
            }
            if (isStartup && error.name === 'NotAllowedError') {
                if (settings.autoStart !== false) {
                    showStatus('Autoplay was blocked. Playback will retry on your next page click.');
                    document.addEventListener('click', retryAutoplay, true);
                }
                return;
            }
            showStatus('Could not start playback. Try Rebuild Audio & Play.');
            console.warn('[Silence Player] Could not start playback:', error);
        }
    }

    drawer.find('.silence-player-autostart').prop('checked', settings.autoStart !== false).on('change', function () {
        settings.autoStart = this.checked;
        if (!settings.autoStart) {
            cancelAutoplayRetry();
            showStatus('');
        }
        saveSettingsDebounced();
    });

    drawer.find('.silence-player-rebuild').on('click', () => {
        cancelAutoplayRetry();
        showStatus('');

        const previousAudio = audio;
        audio = createAudio();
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
