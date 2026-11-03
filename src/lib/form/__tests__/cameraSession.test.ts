import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraSession } from "../cameraSession";

function fakeStream(n = 2) {
  const tracks = Array.from({ length: n }, () => {
    const listeners: (() => void)[] = [];
    return {
      stop: vi.fn(),
      listeners,
      addEventListener: (ev: string, cb: () => void) => {
        if (ev === "ended") listeners.push(cb);
      },
    };
  });
  return { tracks, stream: { getTracks: () => tracks } as unknown as MediaStream };
}

let queue: Map<number, () => void>;
let nextId: number;
const flush = () => {
  const entries = [...queue.entries()];
  queue.clear();
  entries.forEach(([, cb]) => cb());
};

beforeEach(() => {
  queue = new Map();
  nextId = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    queue.set(++nextId, cb);
    return nextId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    queue.delete(id);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("CameraSession exit paths", () => {
  it("stops every track and the animation loop on stop()", () => {
    const { tracks, stream } = fakeStream();
    const s = new CameraSession();
    const frame = vi.fn();
    s.attach(stream, () => {});
    s.run(frame);
    flush();
    expect(frame).toHaveBeenCalledTimes(1);

    s.stop();
    tracks.forEach((t) => expect(t.stop).toHaveBeenCalledTimes(1));
    expect(s.isActive).toBe(false);
    expect(queue.size).toBe(0); // pending frame cancelled
    flush();
    expect(frame).toHaveBeenCalledTimes(1); // loop did not run again
  });

  it("is idempotent", () => {
    const { tracks, stream } = fakeStream();
    const s = new CameraSession();
    s.attach(stream, () => {});
    s.stop();
    s.stop();
    tracks.forEach((t) => expect(t.stop).toHaveBeenCalledTimes(1));
  });

  it("does not reschedule when stop() is called from inside the frame callback", () => {
    const s = new CameraSession();
    s.attach(fakeStream().stream, () => {});
    s.run(() => s.stop());
    flush();
    expect(queue.size).toBe(0);
  });

  it("does not run a queued frame after stop()", () => {
    const s = new CameraSession();
    const frame = vi.fn();
    s.attach(fakeStream().stream, () => {});
    s.run(frame);
    const pending = [...queue.values()];
    s.stop();
    pending.forEach((cb) => cb()); // a tick that was already dispatched
    expect(frame).not.toHaveBeenCalled();
  });

  it("releases the previous stream when a new one is attached", () => {
    const a = fakeStream();
    const b = fakeStream();
    const s = new CameraSession();
    s.attach(a.stream, () => {});
    s.attach(b.stream, () => {});
    a.tracks.forEach((t) => expect(t.stop).toHaveBeenCalled());
    b.tracks.forEach((t) => expect(t.stop).not.toHaveBeenCalled());
    expect(s.isActive).toBe(true);
  });

  it("notifies the owner when a track ends on its own (permission revoked, camera taken)", () => {
    const { tracks, stream } = fakeStream(1);
    const onEnded = vi.fn();
    new CameraSession().attach(stream, onEnded);
    tracks[0].listeners.forEach((cb) => cb());
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});
