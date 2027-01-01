import * as THREE from "three";

export function microRoughness() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#888888";
  c.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y++) {
    const v = 112 + ((y * 41) % 45);
    c.fillStyle = `rgb(${v},${v},${v})`;
    c.fillRect(0, y, 512, 1);
  }
  return new THREE.CanvasTexture(canvas);
}
// Brushed silver from the uploaded microchip reference, shared by every package.
export function brushedMetalSurface() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#899397";
  c.fillRect(0, 0, 1024, 1024);
  let seed = 73;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 16000; i++) {
    c.fillStyle = `rgba(170,190,185,${random() * 0.045})`;
    c.fillRect(random() * 1024, random() * 1024, random() * 100, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}


type Region = { x: number; z: number; w: number; h: number; kind: "core" | "cache" | "io" };
// The exposed-die floorplan from the uploaded microchip study: four cores, two caches, two I/O strips.
const REGIONS: Region[] = [
  ...[-2.34, 2.34].flatMap((x) => [-1.36, 1.36].map((z) => ({ x, z, w: 2.65, h: 2.31, kind: "core" as const }))),
  { x: 0, z: -1.38, w: 1.52, h: 2.32, kind: "cache" },
  { x: 0, z: 1.38, w: 1.52, h: 2.32, kind: "cache" },
  { x: 0, z: -2.94, w: 7.5, h: 0.48, kind: "io" },
  { x: 0, z: 2.94, w: 7.5, h: 0.48, kind: "io" },
];
const DIE_W = 7.99, DIE_H = 6.76;

/** One texture for the whole exposed die, so every chip in the world shares it. */
export function dieLithography(anisotropy = 8) {
  const W = 2048, H = Math.round((2048 * DIE_H) / DIE_W);
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext("2d")!;
  const sx = W / DIE_W, sz = H / DIE_H;
  const px = (x: number) => (x + DIE_W / 2) * sx, pz = (z: number) => (z + DIE_H / 2) * sz;
  c.fillStyle = "#4a545d"; c.fillRect(0, 0, W, H);
  let seed = 71;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const region of REGIONS) {
    const x0 = px(region.x - region.w / 2), y0 = pz(region.z - region.h / 2), w = region.w * sx, h = region.h * sz;
    c.fillStyle = "#59636b"; c.fillRect(x0 - 5, y0 - 5, w + 10, h + 10);
    c.fillStyle = region.kind === "cache" ? "#3d3a34" : "#232e3a"; c.fillRect(x0, y0, w, h);
    const cols = region.kind === "core" ? 4 : region.kind === "cache" ? 3 : 20, rows = region.kind === "core" ? 5 : region.kind === "cache" ? 12 : 1;
    const bw = (w - 16) / cols, bh = (h - 16) / rows;
    const tones = region.kind === "cache" ? ["#8f7d62", "#a08a6a", "#7d7462", "#6b6455"] : ["#4d5f70", "#627682", "#727365", "#33485c"];
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const x = x0 + 8 + col * bw, y = y0 + 8 + row * bh;
      c.fillStyle = tones[Math.floor(random() * 4)] ?? tones[0]!;
      c.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      for (let line = 0; line < (bh - 8) / 5; line++) {
        c.fillStyle = line % 5 === 0 ? "#b9ac8c" : line % 3 === 0 ? "#8a999c" : "#465763";
        c.fillRect(x + 5, y + 5 + line * 5, bw - 10, 1.5);
        for (let gate = 0; gate < (bw - 12) / 9; gate++) {
          c.fillStyle = (gate + line) % 3 === 0 ? "#c6b48e" : "#2f4251";
          c.fillRect(x + 6 + gate * 9, y + 6 + line * 5, 3, 2);
        }
      }
      c.strokeStyle = "#c7b592"; c.lineWidth = 1; c.strokeRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
    }
    if (region.kind === "core") {
      for (let n = 0; n < 3; n++) {
        c.fillStyle = n === 1 ? "#a8947a" : "#5f7684";
        c.fillRect(x0 + w * (0.06 + n * 0.31), y0 + h * 0.74, w * 0.27, h * 0.2);
        c.strokeStyle = "#d4c39a"; c.lineWidth = 1.5; c.strokeRect(x0 + w * (0.06 + n * 0.31), y0 + h * 0.74, w * 0.27, h * 0.2);
      }
    }
  }
  // Gold bus tracks between the cores and across the centre line.
  c.fillStyle = "#c9ab80";
  for (let i = 0; i < 20; i++) {
    const offset = (i - 9.5) * 0.012;
    c.fillRect(px(-0.92 + offset) - 0.7, pz(-2.79), 1.4, 5.58 * sz);
    c.fillRect(px(0.92 + offset) - 0.7, pz(-2.79), 1.4, 5.58 * sz);
    c.fillRect(px(-3.75), pz(offset) - 0.7, 7.5 * sx, 1.4);
  }
  // Bond pads around the edge.
  for (let i = 0; i < 70; i++) { c.fillStyle = i % 2 ? "#dcc594" : "#a8946c"; c.fillRect(px(-3.74 + i * 0.108) - 3, 6, 6, 22); c.fillRect(px(-3.74 + i * 0.108) - 3, H - 28, 6, 22); }
  for (let i = 0; i < 56; i++) { c.fillStyle = i % 2 ? "#dcc594" : "#a8946c"; c.fillRect(6, pz(-3.12 + i * 0.112) - 3, 22, 6); c.fillRect(W - 28, pz(-3.12 + i * 0.112) - 3, 22, 6); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Solder-mask board surface: fine grid, plated vias, faint routing. Tiles seamlessly. */
export function boardSurface(anisotropy = 8) {
  const S = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#1a2a31"; c.fillRect(0, 0, S, S);
  let seed = 19;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(150,190,190,${random() * 0.035})`; c.fillRect(random() * S, random() * S, 1 + random() * 2, 1); }
  c.strokeStyle = "rgba(140,175,178,0.07)"; c.lineWidth = 1;
  for (let i = 0; i <= S; i += 32) { c.beginPath(); c.moveTo(i + 0.5, 0); c.lineTo(i + 0.5, S); c.moveTo(0, i + 0.5); c.lineTo(S, i + 0.5); c.stroke(); }
  c.strokeStyle = "rgba(196,168,122,0.16)"; c.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const y = 48 + i * 68, x = (i * 173) % 400;
    c.beginPath(); c.moveTo(0, y); c.lineTo(x + 200, y); c.lineTo(x + 232, y + 32); c.lineTo(S, y + 32); c.stroke();
  }
  for (let i = 0; i < 40; i++) {
    const x = Math.round(random() * 31) * 32 + 16, y = Math.round(random() * 31) * 32 + 16;
    c.fillStyle = "rgba(205,180,132,0.5)"; c.beginPath(); c.arc(x, y, 4, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#0e161b"; c.beginPath(); c.arc(x, y, 1.6, 0, Math.PI * 2); c.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Copper pads and feeder traces under one 8 x 8 block of chips. Transparent outside the copper. */
export function blockTraces(anisotropy = 8) {
  const W = 1088, H = 960, cw = W / 8, ch = H / 8;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext("2d")!;
  c.strokeStyle = "rgba(201,171,128,0.5)"; c.lineWidth = 2;
  for (let row = 0; row <= 8; row++) { const y = Math.min(H - 2, Math.max(2, row * ch)); c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.lineWidth = 1.5;
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const x = (col + 0.5) * cw, y = (row + 0.5) * ch;
    for (let k = -3; k <= 3; k++) {
      c.strokeStyle = "rgba(201,171,128,0.42)";
      c.beginPath(); c.moveTo(x + k * 13, y + ch * 0.36); c.lineTo(x + k * 13, y + ch * 0.44); c.lineTo(x + k * 9, y + ch * 0.5); c.stroke();
      c.beginPath(); c.moveTo(x + k * 13, y - ch * 0.36); c.lineTo(x + k * 13, y - ch * 0.44); c.lineTo(x + k * 9, y - ch * 0.5); c.stroke();
    }
    c.fillStyle = "rgba(226,199,148,0.55)";
    for (const [dx, dy] of [[-0.44, -0.4], [0.44, -0.4], [-0.44, 0.4], [0.44, 0.4]] as const) { c.beginPath(); c.arc(x + dx * cw, y + dy * ch, 3.2, 0, Math.PI * 2); c.fill(); }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}
