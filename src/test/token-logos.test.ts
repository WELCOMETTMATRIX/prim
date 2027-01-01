import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class TestImage {
  static created: TestImage[] = [];
  onload: (()=>void)|null = null;
  onerror: (()=>void)|null = null;
  crossOrigin = "";
  naturalWidth = 64;
  naturalHeight = 64;
  src = "";
  constructor(){ TestImage.created.push(this); }
}

beforeEach(()=>{ vi.resetModules(); vi.useFakeTimers(); TestImage.created=[]; vi.stubGlobal("Image",TestImage); });
afterEach(()=>{ vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("persistent small token logos",()=>{
  it("keeps a completed logo available after subsequent requests",async()=>{
    const {loadTokenLogo,peekTokenLogo}=await import("@/lib/token-logos");
    const first=loadTokenLogo("btc-bitcoin");
    const image=TestImage.created[0]!;image.onload?.();
    expect(await first).toBe(image);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await loadTokenLogo("btc-bitcoin")).toBe(image);
    expect(peekTokenLogo("btc-bitcoin")).toBe(image);
    expect(TestImage.created).toHaveLength(1);
  });
  it("shows a fast logo without waiting for a slow neighbour",async()=>{
    const {loadTokenLogo,peekTokenLogo}=await import("@/lib/token-logos");
    const slow=loadTokenLogo("slow-token");
    const fast=loadTokenLogo("fast-token");
    TestImage.created[1]!.onload?.();
    expect(await fast).toBe(TestImage.created[1]);
    expect(peekTokenLogo("fast-token")).toBe(TestImage.created[1]);
    expect(peekTokenLogo("slow-token")).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);expect(await slow).toBeNull();
  });
  it("retries temporary failures rather than caching an absent logo forever",async()=>{
    const {loadTokenLogo}=await import("@/lib/token-logos");
    const first=loadTokenLogo("eth-ethereum");TestImage.created[0]!.onerror?.();
    expect(await first).toBeNull();
    await vi.advanceTimersByTimeAsync(15_001);
    const retry=loadTokenLogo("eth-ethereum");TestImage.created[1]!.onload?.();
    expect(await retry).toBe(TestImage.created[1]);
  });
  it("limits parallel logo requests and releases a slot on completion",async()=>{
    const {loadTokenLogo}=await import("@/lib/token-logos");
    const tasks=Array.from({length:8},(_,i)=>loadTokenLogo(`token-${i}`));
    expect(TestImage.created).toHaveLength(6);
    TestImage.created[0]!.onload?.();expect(TestImage.created).toHaveLength(7);
    TestImage.created[1]!.onload?.();expect(TestImage.created).toHaveLength(8);
    for(const image of TestImage.created.slice(2))image.onload?.();
    expect((await Promise.all(tasks)).filter(Boolean)).toHaveLength(8);
  });
});
