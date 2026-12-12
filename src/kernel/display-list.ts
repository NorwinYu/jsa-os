export interface LayerInput {
  pid: number;
  appId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  state: string;
  z: number;
}

export interface Layer extends LayerInput {
  /** Number of times geometry/state changed since it was created. */
  dirty: number;
  /** Layers covering this one (higher z and overlapping). */
  covered: number;
}

/**
 * The window compositor's display list. Window pixels stay in the DOM, but the
 * kernel keeps the authoritative layer table: geometry, stacking order, damaged
 * regions and occlusion, which is what a compositor needs to repaint.
 */
export class DisplayCompositor {
  private layers = new Map<number, Layer>();

  sync(inputs: LayerInput[]): Layer[] {
    const seen = new Set<number>();
    for (const input of inputs) {
      seen.add(input.pid);
      const previous = this.layers.get(input.pid);
      if (!previous) {
        this.layers.set(input.pid, { ...input, dirty: 1, covered: 0 });
        continue;
      }
      const changed =
        previous.x !== input.x ||
        previous.y !== input.y ||
        previous.width !== input.width ||
        previous.height !== input.height ||
        previous.state !== input.state ||
        previous.z !== input.z;
      this.layers.set(input.pid, { ...input, dirty: previous.dirty + (changed ? 1 : 0), covered: 0 });
    }
    for (const pid of this.layers.keys()) if (!seen.has(pid)) this.layers.delete(pid);
    this.computeOcclusion();
    return this.list();
  }

  private computeOcclusion(): void {
    const layers = [...this.layers.values()].sort((a, b) => b.z - a.z);
    for (const layer of layers) {
      layer.covered = 0;
      for (const above of layers) {
        if (above.z <= layer.z) continue;
        if (
          above.x < layer.x + layer.width &&
          above.x + above.width > layer.x &&
          above.y < layer.y + layer.height &&
          above.y + above.height > layer.y
        ) {
          layer.covered += 1;
        }
      }
    }
  }

  list(): Layer[] {
    return [...this.layers.values()].sort((a, b) => b.z - a.z);
  }

  get pixels(): number {
    let total = 0;
    for (const layer of this.layers.values()) total += layer.width * layer.height;
    return total;
  }

  get dirty(): number {
    let total = 0;
    for (const layer of this.layers.values()) total += layer.dirty;
    return total;
  }
}
