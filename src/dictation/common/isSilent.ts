// shortcut: peak-level check only; Silero VAD (as in t3code) replaces it if quiet speech gets dropped.
const SILENCE_PEAK = 0.02;

/** Whisper invents text ("Thank you.") for silent clips, so those never reach the engine. */
export const isSilent = (pcm: Float32Array): boolean => {
  for (const sample of pcm) {
    if (Math.abs(sample) >= SILENCE_PEAK) return false;
  }
  return true;
};
