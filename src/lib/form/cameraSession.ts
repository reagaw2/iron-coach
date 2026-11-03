/**
 * Owns a camera stream and its animation loop so every exit path can release both
 * through one idempotent call.
 */
export class CameraSession {
  stream: MediaStream | null = null;
  private raf = 0;
  private active = false;

  get isActive() {
    return this.active;
  }

  /** Takes ownership of a stream. Any previous stream is stopped first. */
  attach(stream: MediaStream, onEnded: () => void) {
    this.stop();
    this.stream = stream;
    this.active = true;
    stream.getTracks().forEach((t) => t.addEventListener("ended", onEnded));
  }

  /** Runs `frame` on every animation frame until stop() is called. */
  run(frame: () => void) {
    const tick = () => {
      if (!this.active) return;
      this.raf = requestAnimationFrame(tick);
      frame();
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.active = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
