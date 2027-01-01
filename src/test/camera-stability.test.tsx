import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { buildWorldLayout } from "@/lib/world-layout";
import type { TouchMotion } from "@/lib/scene-quality";

const fiber = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@react-three/fiber", () => ({ useThree: () => fiber.current, useFrame: () => {} }));
import { CameraRig } from "@/components/prism/CameraRig";

describe("Camera exploration stability", () => {
  it("preserves free exploration through resize and roster refresh, but honors deliberate navigation", () => {
    const camera = new THREE.PerspectiveCamera(48, 1, 0.2, 620);
    const size = { width: 1280, height: 1800 };
    fiber.current = { camera, size, invalidate: vi.fn(), gl: { domElement: document.createElement("canvas") } };
    const props = { assets: [], layout: buildWorldLayout(["meme"]), view: { kind: "home" as const },
      selectedId: null, resetKey: 0, mode: "orbit" as const, tourPlaying: false,
      touchKeys: { current: new Set<string>() }, inputLocked: false,
      motion: { current: { forward: 0, strafe: 0, lookX: 0, lookY: 0 } as TouchMotion } };
    const app = render(<CameraRig {...props} />);
    camera.position.set(40, 8, 32);
    size.width = 942; size.height = 666;
    app.rerender(<CameraRig {...props} layout={buildWorldLayout(["meme", "meme"])} />);
    expect(camera.position.toArray()).toEqual([40, 8, 32]);
    app.rerender(<CameraRig {...props} resetKey={1} />);
    expect(camera.position.toArray()).not.toEqual([40, 8, 32]);
    app.unmount();
  });
});
