// The story's soundtrack: an original upbeat loop synthesised in the browser
// with an OfflineAudioContext, so there is no audio file to license or ship
// and the track always runs exactly as long as the story. The same buffer
// plays under the preview and is mixed into the exported video.

const SAMPLE_RATE = 44_100;
const BPM = 108;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const FADE_IN = 0.4;
const FADE_OUT = 2.4;

// I–V–vi–IV in D major, as MIDI notes: root, then the chord tones above it.
const PROGRESSION = [
  { root: 38, tones: [62, 66, 69, 74] }, // D
  { root: 45, tones: [61, 64, 69, 73] }, // A
  { root: 47, tones: [62, 66, 71, 74] }, // Bm
  { root: 43, tones: [62, 67, 71, 74] }, // G
];
// Which chord tone each eighth note of a bar plays in the arpeggio.
const ARPEGGIO = [0, 2, 1, 3, 2, 1, 3, 2];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** A small seeded generator, so the hi-hat noise is the same every render. */
function noise(length: number) {
  let seed = 0x2f6b;
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
    data[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return data;
}

function envelope(param: AudioParam, at: number, peak: number, attack: number, decay: number) {
  param.setValueAtTime(0, at);
  param.linearRampToValueAtTime(peak, at + attack);
  param.exponentialRampToValueAtTime(0.0001, at + attack + decay);
}

const cache = new Map<number, Promise<AudioBuffer>>();

/** The soundtrack for a story `seconds` long, rendered once per length. */
export function renderMusic(seconds: number): Promise<AudioBuffer> {
  const length = Math.ceil(seconds * 10) / 10;
  let pending = cache.get(length);
  if (!pending) {
    pending = synthesise(length);
    cache.set(length, pending);
    pending.catch(() => cache.delete(length));
  }
  return pending;
}

// Only an intro bar and one turn of the four-bar loop are synthesised; the
// rest of the track repeats the loop, which keeps rendering well under a second.
const RENDERED_BARS = 1 + PROGRESSION.length;

async function synthesise(seconds: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(
    2,
    Math.ceil((RENDERED_BARS * BAR + 0.5) * SAMPLE_RATE),
    SAMPLE_RATE,
  );

  const master = ctx.createGain();
  master.gain.value = 0.55;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.ratio.value = 3;
  master.connect(compressor).connect(ctx.destination);

  // A short echo under the arpeggio gives it some room.
  const echo = ctx.createDelay(1);
  echo.delayTime.value = BEAT * 0.75;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.28;
  const echoLevel = ctx.createGain();
  echoLevel.gain.value = 0.35;
  echo.connect(feedback).connect(echo);
  echo.connect(echoLevel).connect(master);

  const hatNoise = ctx.createBuffer(1, Math.ceil(SAMPLE_RATE * 0.1), SAMPLE_RATE);
  hatNoise.copyToChannel(noise(hatNoise.length), 0);

  const bars = RENDERED_BARS;
  for (let bar = 0; bar < bars; bar++) {
    const start = bar * BAR;
    const chord = PROGRESSION[bar % PROGRESSION.length]!;

    // Pad: the chord held through the bar, two detuned saws through a soft filter.
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 1400;
    const pad = ctx.createGain();
    pad.gain.setValueAtTime(0, start);
    pad.gain.linearRampToValueAtTime(0.045, start + 0.25);
    pad.gain.setValueAtTime(0.045, start + BAR - 0.2);
    pad.gain.linearRampToValueAtTime(0, start + BAR + 0.1);
    padFilter.connect(pad).connect(master);
    for (const tone of chord.tones.slice(0, 3)) {
      for (const detune of [-8, 8]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = hz(tone);
        osc.detune.value = detune;
        osc.connect(padFilter);
        osc.start(start);
        osc.stop(start + BAR + 0.15);
      }
    }

    // Bass: root on the one, the and-of-two and the three.
    for (const beat of [0, 1.5, 2, 3.5]) {
      const at = start + beat * BEAT;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = hz(chord.root);
      const gain = ctx.createGain();
      envelope(gain.gain, at, 0.32, 0.01, BEAT * 0.9);
      osc.connect(gain).connect(master);
      osc.start(at);
      osc.stop(at + BEAT);
    }

    // Arpeggio: plucked eighth notes an octave up.
    ARPEGGIO.forEach((step, i) => {
      const at = start + i * (BEAT / 2);
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.value = hz(chord.tones[step]! + 12);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 2600;
      const gain = ctx.createGain();
      envelope(gain.gain, at, 0.05, 0.004, 0.22);
      osc.connect(filter).connect(gain);
      gain.connect(master);
      gain.connect(echo);
      osc.start(at);
      osc.stop(at + 0.3);
    });

    // Drums come in on the second bar: four-on-the-floor kick, off-beat hats.
    if (bar === 0) continue;
    for (let beat = 0; beat < 4; beat++) {
      const at = start + beat * BEAT;
      const kick = ctx.createOscillator();
      kick.frequency.setValueAtTime(140, at);
      kick.frequency.exponentialRampToValueAtTime(42, at + 0.16);
      const kickGain = ctx.createGain();
      envelope(kickGain.gain, at, 0.7, 0.003, 0.3);
      kick.connect(kickGain).connect(master);
      kick.start(at);
      kick.stop(at + 0.35);

      const hatAt = at + BEAT / 2;
      const hat = ctx.createBufferSource();
      hat.buffer = hatNoise;
      const hatFilter = ctx.createBiquadFilter();
      hatFilter.type = "highpass";
      hatFilter.frequency.value = 7500;
      const hatGain = ctx.createGain();
      envelope(hatGain.gain, hatAt, 0.09, 0.002, 0.06);
      hat.connect(hatFilter).connect(hatGain).connect(master);
      hat.start(hatAt);
    }
    // A clap on two and four.
    for (const beat of [1, 3]) {
      const at = start + beat * BEAT;
      const clap = ctx.createBufferSource();
      clap.buffer = hatNoise;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1500;
      filter.Q.value = 0.8;
      const gain = ctx.createGain();
      envelope(gain.gain, at, 0.22, 0.003, 0.09);
      clap.connect(filter).connect(gain).connect(master);
      clap.start(at);
    }
  }

  const rendered = await ctx.startRendering();
  return assemble(rendered, seconds);
}

/** Lays the intro bar, then the loop bars round and round, under the fades. */
function assemble(rendered: AudioBuffer, seconds: number) {
  const length = Math.ceil(seconds * SAMPLE_RATE);
  const out = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
  const barLength = BAR * SAMPLE_RATE;
  const loopLength = barLength * PROGRESSION.length;
  const fadeIn = FADE_IN * SAMPLE_RATE;
  const fadeOutStart = length - FADE_OUT * SAMPLE_RATE;
  for (let channel = 0; channel < 2; channel++) {
    const source = rendered.getChannelData(channel);
    const target = out.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const from = i < barLength ? i : barLength + ((i - barLength) % loopLength);
      const gain = Math.min(1, i / fadeIn, Math.max(0, (length - i) / (length - fadeOutStart)));
      target[i] = (source[Math.floor(from)] ?? 0) * gain;
    }
  }
  return out;
}

/**
 * Plays the soundtrack in step with the preview: `play(offset)` starts it
 * from a point in the story, `stop()` silences it. The audio context is made
 * on first use and resumed on the viewer's next gesture if the browser
 * started it suspended.
 */
export function createMusicPlayer(onResume?: () => void) {
  let ctx: AudioContext | null = null;
  let source: AudioBufferSourceNode | null = null;
  let gain: GainNode | null = null;

  const context = () => {
    if (!ctx) {
      ctx = new AudioContext();
      if (ctx.state === "suspended") {
        // Whatever was scheduled while suspended has fallen behind the
        // picture, so the caller restarts it from the playhead.
        const resume = () => {
          document.removeEventListener("pointerdown", resume, true);
          document.removeEventListener("keydown", resume, true);
          void ctx?.resume().then(() => onResume?.());
        };
        document.addEventListener("pointerdown", resume, { once: true, capture: true });
        document.addEventListener("keydown", resume, { once: true, capture: true });
      }
    }
    return ctx;
  };

  const stop = () => {
    if (!source || !gain || !ctx) return;
    const old = source;
    source = null;
    // A few milliseconds of fade so a seek doesn't click.
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
    old.stop(ctx.currentTime + 0.06);
  };

  return {
    play(buffer: AudioBuffer, offset: number) {
      const audio = context();
      stop();
      if (offset >= buffer.duration) return;
      void audio.resume().catch(() => {});
      const next = audio.createBufferSource();
      next.buffer = buffer;
      const level = audio.createGain();
      next.connect(level).connect(audio.destination);
      gain = level;
      source = next;
      next.start(audio.currentTime + 0.01, Math.max(0, offset));
    },
    stop,
    close() {
      stop();
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
