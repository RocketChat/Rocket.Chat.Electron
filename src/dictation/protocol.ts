export type WorkerRequest = {
  id: number;
  modelPath: string;
  /** 16 kHz mono float32 PCM. */
  pcm: Float32Array;
  language?: string;
};

export type WorkerReply =
  | { id: number; text: string; loadMs: number; transcribeMs: number }
  | { id: number; error: string };
