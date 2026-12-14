export type WorkerRequest = {
  id: number;
  modelPath: string;
  /** 16 kHz mono float32 PCM. */
  pcm: Float32Array;
};

export type WorkerReply =
  | { id: number; text: string }
  | { id: number; error: string };
