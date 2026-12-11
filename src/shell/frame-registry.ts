/** The window manager cannot touch the DOM, so window components register their iframe here. */
const frames = new Map<number, HTMLIFrameElement>();

export function registerFrame(pid: number, frame: HTMLIFrameElement): () => void {
  frames.set(pid, frame);
  return () => {
    if (frames.get(pid) === frame) frames.delete(pid);
  };
}

/** Hand keyboard focus to a container (spec-ui 5.4 step 4, verified in V9). */
export function focusFrame(pid: number): void {
  frames.get(pid)?.focus();
}
