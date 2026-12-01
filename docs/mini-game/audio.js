(() => {
  // Eight bars at 84 BPM. MIDI pitches keep the tune easy to edit.
  const melody = [
    [64, null, 67, 69, null, 67, 64, null],
    [62, null, 64, 67, 69, null, 67, null],
    [65, null, 69, 72, null, 69, 67, null],
    [67, null, 71, 74, null, 71, 67, null],
    [72, null, 71, 67, 64, null, 67, null],
    [69, null, 72, 76, null, 72, 69, null],
    [65, null, 67, 69, 72, null, 69, null],
    [67, null, 71, 69, 67, 62, null, null],
  ];
  const chords = [
    [48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 55, 59],
    [48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 55, 59],
  ];
  const motorPitches = [68, 96, 78];
  const stepLength = 60 / 84 / 2;
  let context;
  let master;
  let music;
  let effects;
  let enabled = false;
  let timer = null;
  let nextNote = 0;
  let step = 0;
  let lastTraffic = -Infinity;

  function setup() {
    context = new AudioContext();
    master = context.createGain();
    music = context.createGain();
    effects = context.createGain();
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 980;
    master.gain.value = 0;
    music.gain.value = 0.25;
    effects.gain.value = 0.24;
    music.connect(filter).connect(master);
    effects.connect(master);
    master.connect(context.destination);
  }

  function tone({ source, type, from, to = from, at, length, volume, attack = 0.023 }) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(volume, at + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(envelope).connect(source);
    oscillator.start(at);
    oscillator.stop(at + length + 0.012);
    oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
  }

  function note(pitch, at, length, volume, type = 'triangle') {
    tone({ source: music, type, from: 440 * 2 ** ((pitch - 69) / 12), at, length, volume });
  }

  function playing() {
    return enabled && !document.hidden && context?.state === 'running';
  }

  function schedule() {
    if (!playing()) return;
    const now = context.currentTime;
    if (nextNote < now) nextNote = now + 0.035;
    while (nextNote < now + 0.19) {
      const bar = Math.floor(step / 8);
      const beat = step % 8;
      const chord = chords[bar];
      const lead = melody[bar][beat];
      if (lead !== null) note(lead, nextNote, stepLength * 1.18, 0.12);
      if (beat % 2 === 0) note(chord[1 + (beat / 2) % 3], nextNote + 0.035, stepLength * 1.48, 0.051, 'square');
      if (beat === 0 || beat === 4) note(chord[0] + (beat === 4 ? 7 : 0), nextNote, stepLength * 1.85, 0.11);
      nextNote += stepLength;
      step = (step + 1) % (melody.length * 8);
    }
  }

  function sync() {
    if (!context) return;
    const active = playing();
    master.gain.setTargetAtTime(active ? 0.65 : 0, context.currentTime, 0.035);
    if (active && timer === null) {
      nextNote = context.currentTime + 0.035;
      schedule();
      timer = window.setInterval(schedule, 90);
    } else if (!active && timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  }

  async function setEnabled(value) {
    if (value) {
      if (!context) setup();
      await context.resume();
      if (context.state !== 'running') throw Error('Audio unavailable');
    }
    enabled = value;
    sync();
  }

  function traffic(kind, leaving) {
    if (!playing()) return;
    const at = context.currentTime;
    if (at - lastTraffic < 0.14) return;
    lastTraffic = at;
    const pitch = motorPitches[kind] ?? motorPitches[0];
    const from = leaving ? pitch * 0.85 : pitch * 1.36;
    const to = leaving ? pitch * 1.6 : pitch * 0.8;
    tone({ source: effects, type: 'triangle', from, to, at, length: 0.34, volume: 0.095, attack: 0.11 });
    tone({ source: effects, type: 'sine', from: from * 2.45, to: to * 2.45, at, length: 0.31, volume: 0.034, attack: 0.075 });
  }

  function boarding(success) {
    if (!playing()) return;
    const at = context.currentTime;
    tone({ source: effects, type: 'triangle', from: success ? 523 : 185, to: success ? 660 : 155, at, length: 0.13, volume: 0.085 });
  }

  document.addEventListener('visibilitychange', sync);
  window.transitAudio = { setEnabled, traffic, boarding };
})();
