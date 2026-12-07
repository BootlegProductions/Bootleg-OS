// BOOTLEG OS // Shared Pirate Radio player
(function () {
  const stations = window.BOOTLEG_RADIO_STATIONS || [];
  if (!stations.length) return;

  const state = {
    stationIndex: Number(localStorage.getItem("bootlegRadioStation") ?? stations.findIndex(station => station.id === "oldies")),
    trackIndex: Number(localStorage.getItem("bootlegRadioTrack") || 0),
    playing: false,
    starting: false,
    needsGesture: false,
    statusMessage: "",
    soundEffects: localStorage.getItem("bootlegRadioEffects") !== "0",
    wantsPlayback: sessionStorage.getItem("bootlegRadioWanted") === "1",
    volume: Number(localStorage.getItem("bootlegRadioVolume") || 0.7),

    // Mini-radio dial animation state
    tuningRotation: 0,
    powerRotation: 0
  };

  state.volume = Number.isFinite(state.volume) ? Math.min(1, Math.max(0, state.volume)) : 0.7;
  state.stationIndex = clampIndex(state.stationIndex, stations.length);
  state.trackIndex = clampIndex(
    state.trackIndex,
    stations[state.stationIndex].tracks.length
  );

  const audio = new Audio();
  audio.preload = "metadata";
  // Archive audio does not need CORS. Requiring it makes playable files fail.
  audio.volume = state.volume;
  audio.muted = state.volume === 0;
  document.body.appendChild(audio);

  function clampIndex(index, length) {
    if (!length || !Number.isInteger(index)) return 0;
    return ((index % length) + length) % length;
  }

  function currentStation() {
    return stations[state.stationIndex];
  }

  function currentTrack() {
    const station = currentStation();
    return station.tracks[state.trackIndex] || station.tracks[0];
  }

  let loadTimer;
  let loadingId = 0;
  let pendingRestore = null;
  let playRequest = 0;
  let effectContext;
  let noiseBuffer;
  let activeEffect;
  let effectRequest = 0;
  let pageSuspended = false;
  let attempted = new Set();
  let lastProgress = 0;
  const LOAD_TIMEOUT = 18000;

  // Local receiver sounds only. Do not route streamed music through Web Audio.
  function stopEffect() {
    effectRequest++;
    if (!activeEffect) return;
    activeEffect.disconnect();
    activeEffect = null;
  }

  function receiverEffect(kind) {
    stopEffect();
    if (!state.soundEffects || state.volume <= 0 || audio.muted) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const request = effectRequest;

    function burst() {
      if (request !== effectRequest || pageSuspended || !state.soundEffects || state.volume <= 0 || audio.muted) return;
      const now = effectContext.currentTime;
      const tuning = kind === "tune";
      const length = tuning ? 0.16 : 0.085;
      const output = effectContext.createGain();
      output.gain.setValueAtTime(0, now);
      output.gain.linearRampToValueAtTime(state.volume * (tuning ? 0.07 : 0.05), now + 0.012);
      output.gain.linearRampToValueAtTime(0, now + length);
      output.connect(effectContext.destination);
      activeEffect = output;

      const tone = effectContext.createOscillator();
      tone.type = tuning ? "sine" : "triangle";
      tone.frequency.setValueAtTime(tuning ? 610 : kind === "on" ? 145 : 205, now);
      tone.frequency.exponentialRampToValueAtTime(tuning ? 205 : kind === "on" ? 240 : 90, now + length);
      tone.connect(output);
      tone.start(now);
      tone.stop(now + length);
      tone.onended = () => {
        if (activeEffect === output) {
          output.disconnect();
          activeEffect = null;
        }
      };

      if (tuning) {
        if (!noiseBuffer) {
          noiseBuffer = effectContext.createBuffer(1, Math.ceil(effectContext.sampleRate * 0.18), effectContext.sampleRate);
          const samples = noiseBuffer.getChannelData(0);
          for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        }
        const hiss = effectContext.createBufferSource();
        const filter = effectContext.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = 1250;
        hiss.buffer = noiseBuffer;
        hiss.connect(filter);
        filter.connect(output);
        hiss.start(now);
        hiss.stop(now + length);
      }
    }

    try {
      effectContext ||= new Context();
      if (effectContext.state === "running") burst();
      else effectContext.resume().then(burst).catch(() => {});
    } catch {
      // A browser can disallow effects without affecting the actual radio.
    }
  }
  function stopWatchdog() { clearTimeout(loadTimer); }
  function watchPlayback(id = loadingId) {
    stopWatchdog();
    if (pageSuspended || !state.wantsPlayback) return;
    lastProgress = audio.currentTime || 0;
    loadTimer = setTimeout(() => {
      if (id !== loadingId || pageSuspended || !state.wantsPlayback) return;
      if (audio.currentTime > lastProgress + 0.5) { watchPlayback(id); return; }
      skipUnavailable(id, "Archive audio stalled");
    }, LOAD_TIMEOUT);
  }
  function skipUnavailable(id, reason) {
    if (id !== loadingId || pageSuspended || !state.wantsPlayback) return;
    const station = currentStation();
    attempted.add(state.trackIndex);
    // Do not churn through an entire station if the Archive is offline.
    if (attempted.size >= Math.min(6, station.tracks.length)) {
      stopWatchdog();
      state.wantsPlayback = false;
      sessionStorage.setItem("bootlegRadioWanted", "0");
      audio.pause();
      state.playing = false;
      state.starting = false;
      updateDisplays("Several tracks failed · try another station");
      return;
    }
    state.trackIndex = clampIndex(state.trackIndex + 1, station.tracks.length);
    updateDisplays(reason + " · trying next track");
    loadTrack(true);
  }
  function savePosition() {
    // Navigation can happen while the new audio element still reports zero.
    // Keep the saved time until metadata lets us restore it.
    if (pageSuspended || pendingRestore) return;
    localStorage.setItem("bootlegRadioStation", state.stationIndex);
    localStorage.setItem("bootlegRadioTrack", state.trackIndex);
    if (Number.isFinite(audio.currentTime)) localStorage.setItem("bootlegRadioTime", String(audio.currentTime));
  }

  function loadTrack(autoplay = false, restore = false) {
    const track = currentTrack();
    if (!track) return;
    stopWatchdog();
    loadingId++;
    playRequest++;
    state.starting = false;
    state.needsGesture = false;
    if (!restore) localStorage.setItem("bootlegRadioTime", "0");
    const savedTime = restore ? Number(localStorage.getItem("bootlegRadioTime") || 0) : 0;
    pendingRestore = Number.isFinite(savedTime) && savedTime > 0
      ? { id: loadingId, time: savedTime }
      : null;
    audio.pause();
    state.playing = false;
    audio.src = track.url;
    audio.load();

    localStorage.setItem(
      "bootlegRadioStation",
      state.stationIndex
    );

    localStorage.setItem(
      "bootlegRadioTrack",
      state.trackIndex
    );

    updateDisplays("");

    if (autoplay) play();
  }

  function play() {
    if (!currentTrack()) return;
    if (!audio.src) loadTrack(false);

    state.wantsPlayback = true;
    state.starting = true;
    state.needsGesture = false;
    sessionStorage.setItem("bootlegRadioWanted", "1");
    updateDisplays("ACQUIRING SIGNAL");
    watchPlayback();
    const id = loadingId;
    const request = ++playRequest;
    const cancelled = () => request !== playRequest || id !== loadingId || pageSuspended || !state.wantsPlayback;

    audio.play().then(() => {
      if (cancelled()) return;
      state.starting = false;
      state.playing = true;
      updateDisplays("");
    }).catch(error => {
      if (cancelled()) return;
      state.starting = false;
      state.playing = false;
      if (error.name === "NotAllowedError" || error.name === "AbortError") {
        state.needsGesture = true;
        stopWatchdog();
        updateDisplays("Tap to resume audio");
      } else {
        skipUnavailable(id, "Archive file failed");
      }
    });
  }

  function pause() {
    state.wantsPlayback = false;
    state.starting = false;
    state.needsGesture = false;
    playRequest++;
    sessionStorage.setItem("bootlegRadioWanted", "0");
    audio.pause();
    stopWatchdog();
    savePosition();
    state.playing = false;
    updateDisplays("");
  }

  function togglePlay() {
    const switchingOff = state.playing || state.starting;
    receiverEffect(switchingOff ? "off" : "on");
    if (switchingOff) pause();
    else {
      attempted.clear();
      if (audio.error) loadTrack(false, true);
      play();
    }
  }

  function nextTrack() {
    const station = currentStation();
    attempted.clear();

    state.trackIndex = clampIndex(
      state.trackIndex + 1,
      station.tracks.length
    );

    loadTrack(state.wantsPlayback);
  }

  function prevTrack() {
    const station = currentStation();
    attempted.clear();

    state.trackIndex = clampIndex(
      state.trackIndex - 1,
      station.tracks.length
    );

    loadTrack(state.wantsPlayback);
  }

  function spinTuningDial(direction = 1) {
    state.tuningRotation += 90 * direction;
    document.querySelectorAll(".mini-radio .tuning-dial .dial-rotator").forEach(el => {
      el.style.transform = `translate(-50%, -50%) rotate(${state.tuningRotation}deg)`;
    });
  }

  function tuneStation(index, direction = 1) {
    const next = clampIndex(index, stations.length);
    if (next === state.stationIndex) return;
    if (state.wantsPlayback && !state.needsGesture) receiverEffect("tune");
    attempted.clear();
    state.stationIndex = next;
    state.trackIndex = 0;
    spinTuningDial(direction);
    loadTrack(state.wantsPlayback);
    refreshActiveCards();
  }

  function setPowerDial(isOn) {
    /*
      Power/volume knob simply flicks between:

      OFF = 0 degrees
      ON  = 60 degrees

      Change 60 to -60 if you want it
      to flick in the opposite direction.
    */
    state.powerRotation = isOn ? 60 : 0;

    document
      .querySelectorAll(".mini-radio .volume-dial .dial-rotator")
      .forEach(knob => {
        knob.style.transform =
          `translate(-50%, -50%) rotate(${state.powerRotation}deg)`;
      });
  }

  function changeVolume(delta) {
    state.volume = Math.min(
      1,
      Math.max(0, state.volume + delta)
    );

    audio.volume = state.volume;
    // Some mobile browsers ignore volume but still honour the mute property.
    audio.muted = state.volume === 0;
    if (state.volume === 0) stopEffect();

    localStorage.setItem(
      "bootlegRadioVolume",
      state.volume.toFixed(2)
    );

    updateDisplays();
  }

  function updateDisplays(message) {
    if (message !== undefined) state.statusMessage = message;
    const statusMessage = state.statusMessage;
    const station = currentStation();
    const track = currentTrack();

    const stationText = station.name.toUpperCase();
    const trackText = track
      ? track.title
      : "No track loaded";

    document
      .querySelectorAll(
        ".mini-radio .frequency, [data-radio-frequency]"
      )
      .forEach(el => {
        el.textContent = station.frequency;
      });

    document
      .querySelectorAll(
        ".mini-radio .station, [data-radio-station]"
      )
      .forEach(el => {
        el.textContent = stationText;
      });

    document
      .querySelectorAll("[data-radio-track]")
      .forEach(el => {
        el.textContent = trackText;
      });

    document.querySelectorAll("[data-radio-artist]").forEach(el => {
      const artist = track?.artist;
      el.textContent = artist && artist.toLowerCase() !== "internet archive" ? artist : "Internet Archive recording";
    });
    document.querySelectorAll("[data-receiver]").forEach(el => {
      el.dataset.receiver = state.playing ? "on" : state.starting ? "tuning" : "standby";
    });

    document
      .querySelectorAll("[data-radio-status]")
      .forEach(el => {
        el.textContent =
          statusMessage ||
          (state.playing ? "ON AIR" : "STANDBY");
      });
    document.querySelectorAll("[data-radio-status-short]").forEach(el => {
      el.textContent = statusMessage || (state.playing ? "ON AIR" : state.wantsPlayback ? "READY · tap Play" : "STANDBY");
    });

    document
      .querySelectorAll("[data-radio-volume]")
      .forEach(el => {
        el.textContent =
          `${Math.round(state.volume * 100)}%`;
      });

    const powerActive = state.playing || state.starting;
    document.querySelectorAll("[data-radio-play]").forEach(el => {
      el.textContent = state.starting ? "Cancel" : state.playing ? "Pause" : "Play";
      el.setAttribute("aria-label", state.starting ? "Cancel radio connection" : state.playing ? "Pause radio" : "Play radio");
    });
    document.querySelectorAll("[data-radio-power-label]").forEach(el => {
      el.textContent = state.starting ? "Cancel tuning" : state.playing ? "Power off" : state.needsGesture ? "Resume audio" : "Power on";
    });
    document.querySelectorAll("[data-radio-effects]").forEach(el => {
      el.setAttribute("aria-pressed", String(state.soundEffects));
      el.textContent = state.soundEffects ? "Effects on" : "Effects off";
    });
    document.querySelectorAll(".mini-radio .volume-dial").forEach(el => {
      el.title = powerActive ? "Turn radio off" : "Turn radio on";
      el.setAttribute("aria-label", el.title);
    });
    document.querySelectorAll(".mobile-radio-stations [data-select-station], .radio-stations [data-select-station]").forEach(el => {
      el.setAttribute("aria-pressed", String(Number(el.dataset.selectStation) === state.stationIndex));
    });
    document.querySelectorAll("[data-radio-volume-input], .mobile-radio-volume").forEach(el => {
      el.value = String(Math.round(state.volume * 100));
    });
    setPowerDial(powerActive);

  }

  function renderStations() {
    const list = document.querySelector(
      "[data-station-list]"
    );

    if (!list) return;

    list.innerHTML = stations
      .map(
        (station, index) => `
          <article
            class="card radio-station-card ${
              index === state.stationIndex
                ? "is-active"
                : ""
            }"
            data-station-card="${index}"
          >
            <div class="card-content">
              <span class="eyebrow">
                ${station.frequency}
              </span>

              <h3>${station.name}</h3>

              <p>${station.tagline}</p>

              <p>
                <strong>${station.tracks.length}</strong>
                archive tracks
              </p>

              <button
                class="btn"
                data-select-station="${index}"
              >
                Tune station
              </button>
            </div>
          </article>
        `
      )
      .join("");
  }

  function refreshActiveCards() {
    document
      .querySelectorAll("[data-station-card]")
      .forEach(card => {
        card.classList.toggle(
          "is-active",
          Number(card.dataset.stationCard) ===
            state.stationIndex
        );
      });
  }

  function bindControls() {
    document.addEventListener("click", event => {
      const target = event.target;
      if (target.closest("[data-play-radio]") || target.closest(".mini-radio .volume-dial")) {
        togglePlay();
        return;
      }
      if (target.closest("[data-next-track]")) { nextTrack(); return; }
      if (target.closest("[data-prev-track]")) { prevTrack(); return; }
      const selection = target.closest("[data-select-station]");
      if (selection) { tuneStation(Number(selection.dataset.selectStation)); return; }
      if (target.closest("[data-tune-prev]")) { tuneStation(state.stationIndex - 1, -1); return; }
      if (target.closest("[data-tune-next], .tuning-dial")) { tuneStation(state.stationIndex + 1); return; }
      if (target.closest("[data-volume-up]")) { changeVolume(0.1); return; }
      if (target.closest("[data-volume-down]")) { changeVolume(-0.1); return; }
      if (target.closest("[data-radio-effects]")) {
        state.soundEffects = !state.soundEffects;
        localStorage.setItem("bootlegRadioEffects", state.soundEffects ? "1" : "0");
        if (!state.soundEffects) stopEffect();
        updateDisplays();
      }
    });
    document.querySelectorAll("[data-radio-volume-input]").forEach(input => {
      input.addEventListener("input", () => changeVolume(Number(input.value) / 100 - state.volume));
    });

    audio.addEventListener("ended", () => {
      if (pageSuspended || !state.wantsPlayback) return;
      attempted.clear();
      const station = currentStation();

      state.trackIndex = clampIndex(
        state.trackIndex + 1,
        station.tracks.length
      );

      localStorage.setItem(
        "bootlegRadioTrack",
        state.trackIndex
      );

      loadTrack(true);
    });

    audio.addEventListener("loadedmetadata", () => {
      if (pageSuspended || pendingRestore?.id !== loadingId) return;
      if (pendingRestore.time < audio.duration - 1) {
        audio.currentTime = pendingRestore.time;
      }
      pendingRestore = null;
    });

    audio.addEventListener("timeupdate", () => {
      if (pageSuspended) return;
      if (audio.currentTime > lastProgress + 0.5) {
        attempted.clear();
        if (state.wantsPlayback) watchPlayback();
      }
      if (Math.floor(audio.currentTime) % 3 === 0) savePosition();
    });
    audio.addEventListener("error", () => {
      skipUnavailable(loadingId, "Archive file failed");
    });
    audio.addEventListener("stalled", () => { if (state.wantsPlayback) watchPlayback(); });
    audio.addEventListener("waiting", () => { if (state.wantsPlayback) watchPlayback(); });
    audio.addEventListener("playing", () => {
      if (pageSuspended || !state.wantsPlayback || audio.paused) return;
      state.starting = false;
      state.playing = true;
      updateDisplays("");
      watchPlayback();
    });

    audio.addEventListener("pause", () => {
      if (pageSuspended || state.starting || audio.paused === false) return;
      state.playing = false;
      updateDisplays();
    });
  }

  // A history entry can be frozen and later restored without rerunning this
  // script. Never resume its stale watchdog, station or track on Back/Forward.
  window.addEventListener("pagehide", () => {
    savePosition();
    pageSuspended = true;
    stopWatchdog();
    loadingId++;
    playRequest++;
    stopEffect();
    audio.pause();
  });
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    pageSuspended = false;
    state.stationIndex = clampIndex(Number(localStorage.getItem("bootlegRadioStation") || 0), stations.length);
    state.trackIndex = clampIndex(Number(localStorage.getItem("bootlegRadioTrack") || 0), currentStation().tracks.length);
    state.wantsPlayback = sessionStorage.getItem("bootlegRadioWanted") === "1";
    attempted.clear();
    loadTrack(state.wantsPlayback, true);
    refreshActiveCards();
  });

  // A shared mobile drawer uses this same Audio instance and existing controls.
  const dock=document.createElement('section');dock.className='mobile-radio';dock.setAttribute('aria-label','Pirate Radio player');
  dock.innerHTML=`<button class="mobile-radio-handle" type="button" aria-expanded="false" aria-controls="mobile-radio-details" aria-label="Expand radio player"><span aria-hidden="true">━━</span><span class="mobile-radio-hint">Radio · swipe up</span></button>
  <div class="mobile-radio-bar"><div class="mobile-radio-copy"><strong data-radio-station></strong><span data-radio-track></span><small data-radio-status-short role="status"></small></div><button type="button" data-play-radio data-radio-play>Play</button><button type="button" data-next-track aria-label="Next track">Next</button><button type="button" class="mobile-radio-switch" aria-label="Show station controls">Stations</button></div>
  <div id="mobile-radio-details" class="mobile-radio-details" hidden><p data-radio-status role="status"></p><div class="mobile-radio-stations"></div><label>Volume <input class="mobile-radio-volume" type="range" min="0" max="100" value="${Math.round(state.volume*100)}"><span data-radio-volume></span></label></div>`;
  document.body.append(dock);
  const stationButtons=dock.querySelector('.mobile-radio-stations');stations.forEach((station,index)=>{const button=document.createElement('button');button.type='button';button.dataset.selectStation=String(index);button.textContent=station.name;stationButtons.append(button)});
  const handle=dock.querySelector('.mobile-radio-handle'),details=dock.querySelector('.mobile-radio-details');
  function expandRadio(expanded){details.hidden=!expanded;handle.setAttribute('aria-expanded',String(expanded));handle.setAttribute('aria-label',expanded?'Collapse radio player':'Expand radio player');dock.classList.toggle('expanded',expanded);document.body.classList.toggle('mobile-radio-expanded',expanded);dock.querySelector('.mobile-radio-hint').textContent=expanded?'Radio · swipe down':'Radio · swipe up';}
  handle.addEventListener('click',()=>{if(!skipClick)expandRadio(details.hidden);skipClick=false});
  dock.querySelector('.mobile-radio-switch').addEventListener('click',()=>expandRadio(details.hidden));
  let startY=0,skipClick=false;
  handle.addEventListener('pointerdown',e=>{startY=e.clientY;skipClick=false;handle.setPointerCapture(e.pointerId)});
  handle.addEventListener('pointerup',e=>{const delta=e.clientY-startY;if(Math.abs(delta)>25){skipClick=true;expandRadio(delta<0)}});
  handle.addEventListener('pointercancel',()=>{skipClick=false});
  dock.querySelector('.mobile-radio-volume').addEventListener('input',e=>changeVolume(Number(e.target.value)/100-state.volume));

  renderStations();
  bindControls();

  loadTrack(state.wantsPlayback, true);

  updateDisplays();
})();

