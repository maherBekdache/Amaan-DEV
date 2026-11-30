/**
 * Live microphone -> spoken phrases (WAV blobs), cut at pauses.
 *
 * Energy-based voice detection, the same idea as the ASR live-test site: the speech
 * threshold follows the room's noise floor (10th percentile of the last ~10 s of frame
 * loudness), a phrase ends after 0.8 s of quiet or at 20 s, and a short lead-in is kept
 * so first syllables aren't cut. Audio stays in memory and is only sent to this
 * computer's backend.
 */

const SILENCE_S = 0.8;
const MAX_PHRASE_S = 20;
const MIN_VOICED_S = 0.4;
const LEAD_IN_S = 0.3;
const CLONE_WINDOW_S = 64600 / 16000;

export interface LiveMic {
  stop: (flushAudio?: boolean) => number; // releases the mic and returns the recording duration
}

export async function startLiveMic(
  onPhrase: (wav: Blob, seconds: number) => void,
  onLevel: (level: number) => void,
  onCloneWindow: (wav: Blob, end: number) => void,
): Promise<LiveMic> {
  // Browser DSP reshapes the audio features used by the clone detector.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = new AudioContext();
  const rate = ctx.sampleRate;
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessor is deprecated but needs no extra module file (CSP: scripts from 'self' only).
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const frameS = 4096 / rate;

  let chunks: Float32Array[] = [];
  let voicedS = 0;
  let quietS = 0;
  let inPhrase = false;
  const history: number[] = [];
  const cloneLimit = Math.round(CLONE_WINDOW_S * rate);
  const cloneFrames: Float32Array[] = [];
  let cloneSamples = 0;
  let recordedSamples = 0;
  let lastCloneSample = 0;
  let nextCloneSample = cloneLimit;

  const emitCloneWindow = () => {
    const trim = Math.max(0, cloneSamples - cloneLimit);
    onCloneWindow(toWav([cloneFrames[0].subarray(trim), ...cloneFrames.slice(1)], rate), recordedSamples / rate);
    lastCloneSample = recordedSamples;
  };

  const flush = () => {
    const seconds = chunks.reduce((n, c) => n + c.length, 0) / rate;
    if (inPhrase && voicedS >= MIN_VOICED_S) onPhrase(toWav(chunks, rate), seconds);
    chunks = [];
    voicedS = 0;
    quietS = 0;
    inPhrase = false;
  };

  node.onaudioprocess = (e) => {
    const frame = new Float32Array(e.inputBuffer.getChannelData(0));
    recordedSamples += frame.length;
    cloneFrames.push(frame);
    cloneSamples += frame.length;
    while (cloneSamples - cloneFrames[0].length >= cloneLimit) cloneSamples -= cloneFrames.shift()!.length;
    if (recordedSamples >= nextCloneSample) {
      emitCloneWindow();
      nextCloneSample = recordedSamples + rate;
    }
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const rms = Math.sqrt(sum / frame.length);
    history.push(rms);
    if (history.length > Math.round(10 / frameS)) history.shift();
    const floor = [...history].sort((a, b) => a - b)[Math.floor(history.length * 0.1)] ?? 0;
    const threshold = Math.min(0.02, Math.max(0.004, 3 * floor));
    onLevel(Math.min(1, rms / 0.1));

    chunks.push(frame);
    if (rms >= threshold) {
      inPhrase = true;
      voicedS += frameS;
      quietS = 0;
    } else if (inPhrase) {
      quietS += frameS;
    }
    const lengthS = chunks.length * frameS;
    if (inPhrase && (quietS >= SILENCE_S || lengthS >= MAX_PHRASE_S)) flush();
    else if (!inPhrase) chunks = chunks.slice(-Math.ceil(LEAD_IN_S / frameS)); // keep only a short lead-in
  };

  source.connect(node);
  node.connect(ctx.destination); // the processor only runs when connected; it outputs silence

  return {
    stop: (flushAudio = true) => {
      if (flushAudio) {
        flush();
        if (recordedSamples >= rate && recordedSamples - lastCloneSample >= 0.5 * rate) emitCloneWindow();
      }
      node.onaudioprocess = null;
      node.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      return recordedSamples / rate;
    },
  };
}

/** 16-bit PCM mono WAV. */
function toWav(chunks: Float32Array[], rate: number): Blob {
  const n = chunks.reduce((s, c) => s + c.length, 0);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  let o = 44;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}
