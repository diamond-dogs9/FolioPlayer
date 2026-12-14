// FolioSnL · ImConcert. Live and Space as one effect: each venue is a room (Live) and a way of
// placing the sound around you (Space), tuned together.
//
// The sound work runs on the audio thread in concert.worklet.js, at a fixed cost per sample, so a
// long arena tail at 192 kHz is as safe as a small studio at 44.1 kHz. This file holds the venues
// and builds one venue node at a time; audio.js crossfades between them.
//
// Every venue is level-matched: turning ImConcert on, or moving between venues, does not make the
// music louder or quieter. Each makeup value was measured: stereo pink noise at -20 dBFS through the
// venue in an OfflineAudioContext, RMS after the tail has built up, matched back to the input.

export const VENUES = [
  {
    id: 'studio', name: 'Studio', line: 'Close and dry. The room stays out of the way.', meta: 'Reverb about 0.3 s',
    rt60: 0.3, predelay: 0.002, wet: 0.16, space: 0.35, angle: 30, low: 0, high: 0, damp: [9000, 4000],
    early: [[0.005, 0.5, -0.6], [0.007, 0.45, 0.6], [0.011, 0.3, -0.3], [0.013, 0.28, 0.4]], size: 0.35, width: 1.0, makeup: 1.182,
  },
  {
    id: 'club', name: 'Live Club', line: 'A low room with the band a few metres away.', meta: 'Reverb about 0.8 s',
    rt60: 0.8, predelay: 0.008, wet: 0.3, space: 0.5, angle: 35, low: 1.5, high: -1.5, damp: [7000, 2500],
    early: [[0.009, 0.5, -0.5], [0.012, 0.45, 0.5], [0.017, 0.35, 0.2], [0.023, 0.3, -0.3]], size: 0.6, width: 1.05, makeup: 1.165,
  },
  {
    id: 'hall', name: 'Concert Hall', line: 'A tall wooden hall with a long, warm tail.', meta: 'Reverb about 2.0 s',
    rt60: 2.0, predelay: 0.022, wet: 0.4, space: 0.6, angle: 40, low: 1, high: -1, damp: [8000, 2500],
    early: [[0.017, 0.45, -0.7], [0.021, 0.42, 0.7], [0.031, 0.32, -0.4], [0.038, 0.3, 0.5], [0.047, 0.22, 0]], size: 1.0, width: 1.1, makeup: 1.237,
  },
  {
    id: 'arena', name: 'Arena', line: 'A huge bowl. Echoes come back late from far walls.', meta: 'Reverb about 3.2 s',
    rt60: 3.2, predelay: 0.045, wet: 0.48, space: 0.55, angle: 45, low: 2, high: -3, damp: [6000, 1500],
    early: [[0.055, 0.35, -0.5], [0.07, 0.32, 0.6], [0.095, 0.25, 0], [0.13, 0.2, -0.4]], size: 1.7, width: 1.2, makeup: 1.212,
  },
  {
    id: 'outdoor', name: 'Outdoor Stage', line: 'No walls. The sound spreads into open air.', meta: 'Delay only, no room',
    rt60: 0.35, predelay: 0.004, wet: 0.24, space: 0.6, angle: 50, low: -1, high: -2, damp: [9000, 3000],
    early: [[0.006, 0.4, 0], [0.18, 0.18, -0.3], [0.31, 0.1, 0.4]], size: 0.45, width: 1.15, makeup: 1.354,
  },
];
export const venue = id => VENUES.find(v => v.id === id) || null;


const loaded = new WeakMap();
// the processor has to be on the audio thread before a venue can be built
export function loadConcert(c) {
  if (!loaded.has(c)) loaded.set(c, c.audioWorklet ? c.audioWorklet.addModule(new URL('./concert.worklet.js', import.meta.url)) : Promise.reject(new Error('no AudioWorklet')));
  return loaded.get(c);
}

// One venue: input -> processor -> output (the output fades in and out for crossfades)
export function makeVenue(c, v) {
  const input = c.createGain();
  const output = c.createGain();
  output.gain.value = 0;
  const node = new AudioWorkletNode(c, 'folio-concert', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: {
      low: v.low, high: v.high, space: v.space, angle: v.angle, width: v.width, predelay: v.predelay,
      early: v.early, rt60: v.rt60, damp: v.damp, size: v.size, wet: v.wet, makeup: v.makeup,
    },
  });
  input.connect(node).connect(output);
  return {
    v, input, output,
    dispose() { for (const n of [input, node, output]) { try { n.disconnect(); } catch {} } },
  };
}
