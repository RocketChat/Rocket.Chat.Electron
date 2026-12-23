import { invoke } from '../ipc/renderer';
import { eventToAccelerator } from '../telephony/acceleratorDisplay';
import { isSameAccelerator } from '../telephony/shortcuts';
import { DEFAULT_DICTATION_SHORTCUT } from './actions';
import { isSilent } from './common/isSilent';
import { joinAtCursor } from './common/joinAtCursor';
import { placePill } from './common/placePill';

const SAMPLE_RATE = 16_000;
// One second under the 10 minutes the main process accepts, so stopping late never overshoots it.
const MAX_RECORDING_MS = (10 * 60 - 1) * 1000;

type EditableTarget = HTMLTextAreaElement | HTMLInputElement | HTMLElement;

type Labels = {
  listening: string;
  transcribing: string;
  failed: string;
  micBlocked: string;
  copied: string;
};

type Phase = keyof Labels;

// How long a pill that reports an outcome stays on screen.
const OUTCOME_MS = 4000;

type Recording = {
  target: EditableTarget;
  // The room the user dictated for, from the page URL.
  room: string;
  labels: Labels;
  selection: { start: number; end: number; value: string } | undefined;
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  limit: ReturnType<typeof setTimeout> | undefined;
};

// The room part of the URL (/channel/general), also when the workspace is served from a subpath; a panel such as /channel/general/members-list keeps the room.
const roomOf = (pathname: string): string =>
  /\/(?:channel|group|direct|live)\/[^/]+/.exec(pathname)?.[0] ?? pathname;

const isEditable = (element: Element | null): element is EditableTarget =>
  element instanceof HTMLTextAreaElement ||
  (element instanceof HTMLInputElement &&
    ['text', 'search', ''].includes(element.type)) ||
  (element instanceof HTMLElement && element.isContentEditable);

// Last known shortcut from the main process; the default until the first answer.
let shortcut = DEFAULT_DICTATION_SHORTCUT;

export const isDictationShortcut = (event: KeyboardEvent): boolean => {
  const pressed = eventToAccelerator(event);
  if (!pressed) return false;
  // Name the key held, so Ctrl on macOS and the Windows key never pass for the CommandOrControl shortcut.
  const held = pressed.replace(
    /^CommandOrControl\+/,
    event.metaKey ? 'Command+' : 'Control+'
  );
  // A shortcut from overridden-settings.json can use another spelling or order.
  return isSameAccelerator(held, shortcut);
};

const decodeToMono16k = async (blob: Blob): Promise<Float32Array> => {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    const mono = new Float32Array(audio.length);
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const samples = audio.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) {
        mono[i] += samples[i] / audio.numberOfChannels;
      }
    }
    return mono;
  } finally {
    void context.close();
  }
};

const indicator = (() => {
  let element: HTMLDivElement | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const show = (
    state: { phase: Phase; labels: Labels; anchor: Element } | undefined
  ): void => {
    clearTimeout(hideTimer);
    if (!state) {
      element?.remove();
      element = undefined;
      return;
    }
    if (!element?.isConnected) {
      element = document.createElement('div');
      element.setAttribute('role', 'status');
      element.setAttribute('aria-live', 'polite');
      Object.assign(element.style, {
        position: 'fixed',
        zIndex: '2147483647',
        padding: '6px 12px',
        borderRadius: '16px',
        font: '500 13px/18px system-ui, sans-serif',
        color: '#fff',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
      });
      document.body.append(element);
    }
    element.textContent = state.labels[state.phase];
    const { top, left } = placePill(
      state.anchor.getBoundingClientRect(),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }
    );
    element.style.top = `${top}px`;
    element.style.left = `${left}px`;
    element.style.background =
      state.phase === 'listening' ||
      state.phase === 'failed' ||
      state.phase === 'micBlocked'
        ? '#d40c26'
        : '#2f343d';
    if (state.phase !== 'listening' && state.phase !== 'transcribing') {
      hideTimer = setTimeout(() => show(undefined), OUTCOME_MS);
    }
  };
  return show;
})();

/** Puts the text where the user dictated; false when that field or room is gone. */
const insertTranscript = (recording: Recording, text: string): boolean => {
  const { target, selection, room } = recording;
  // After a room change the words could reach the wrong people, even in a reused composer.
  if (!target.isConnected || roomOf(location.pathname) !== room) return false;
  target.focus();
  if (
    selection &&
    (target instanceof HTMLTextAreaElement ||
      target instanceof HTMLInputElement)
  ) {
    // Put the cursor back only when the user did not edit during the recording.
    if (target.value === selection.value) {
      target.setSelectionRange(selection.start, selection.end);
    }
    const before = target.value.slice(0, target.selectionStart ?? 0);
    // execCommand keeps the insert on the native undo stack and fires the input events the web client listens to.
    document.execCommand('insertText', false, joinAtCursor(before, text));
    return true;
  }
  document.execCommand('insertText', false, text);
  return true;
};

let recording: Recording | undefined;
let busy = false;
// Last known answer, so the shortcut reaches the web client while dictation cannot act.
let available = false;

const refreshAvailability = async (): Promise<void> => {
  try {
    ({ available, shortcut } = await invoke('dictation/is-available'));
  } catch {
    available = false;
  }
};

export const start = async (): Promise<void> => {
  const target = document.activeElement;
  if (!isEditable(target)) return;
  busy = true;
  let stream: MediaStream | undefined;
  let labels: Labels | undefined;
  try {
    const reply = await invoke('dictation/is-available');
    ({ available, shortcut, labels } = reply);
    if (!reply.available) return;
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.addEventListener('dataavailable', (event) =>
      chunks.push(event.data)
    );
    recorder.start();
    const current: Recording = {
      target,
      room: roomOf(location.pathname),
      labels: reply.labels,
      selection:
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLInputElement
          ? {
              start: target.selectionStart ?? target.value.length,
              end: target.selectionEnd ?? target.value.length,
              value: target.value,
            }
          : undefined,
      recorder,
      stream,
      chunks,
      limit: undefined,
    };
    indicator({ phase: 'listening', labels: reply.labels, anchor: target });
    current.limit = setTimeout(() => {
      if (recording === current) void stop();
    }, MAX_RECORDING_MS);
    recording = current;
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    // A blocked microphone fails the same way on every try, so say what to change.
    const phase =
      error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'micBlocked'
        : 'failed';
    indicator(labels && { phase, labels, anchor: target });
    console.error('[Rocket.Chat Desktop] dictation could not start', error);
  } finally {
    busy = false;
  }
};

const anchorOf = ({ target }: Recording): Element =>
  target.isConnected ? target : document.body;

export const stop = async (): Promise<void> => {
  const current = recording;
  if (!current) return;
  recording = undefined;
  clearTimeout(current.limit);
  busy = true;
  indicator({
    phase: 'transcribing',
    labels: current.labels,
    anchor: current.target,
  });
  try {
    // A recorder whose microphone went away has already stopped by itself.
    if (current.recorder.state !== 'inactive') {
      const stopped = new Promise((resolve) =>
        current.recorder.addEventListener('stop', resolve, { once: true })
      );
      current.recorder.stop();
      await stopped;
    }
    current.stream.getTracks().forEach((track) => track.stop());
    const pcm = await decodeToMono16k(new Blob(current.chunks));
    if (isSilent(pcm)) {
      indicator(undefined);
      return;
    }
    const text = await invoke('dictation/transcribe', pcm);
    if (!text || insertTranscript(current, text)) {
      indicator(undefined);
      return;
    }
    await invoke('dictation/copy', text);
    indicator({
      phase: 'copied',
      labels: current.labels,
      anchor: anchorOf(current),
    });
  } catch (error) {
    indicator({
      phase: 'failed',
      labels: current.labels,
      anchor: anchorOf(current),
    });
    console.error('[Rocket.Chat Desktop] dictation failed', error);
  } finally {
    busy = false;
  }
};

export const listenToDictationShortcut = (): void => {
  void refreshAvailability();
  document.addEventListener(
    'focusin',
    (event) => {
      if (event.target instanceof Element && isEditable(event.target)) {
        void refreshAvailability();
      }
    },
    { capture: true }
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || !isDictationShortcut(event)) return;
      if (!recording && !(available && isEditable(document.activeElement))) {
        // The cache misses a Developer Mode change until the next answer, so ask again for the next press.
        void refreshAvailability();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || busy) return;
      void (recording ? stop() : start());
    },
    { capture: true }
  );
};
