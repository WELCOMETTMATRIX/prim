import { WorldIdentity } from "./WorldIdentity";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { formatPrice, type MarketAsset } from "@/lib/market-model";
import { CHART_RANGES, historyRefreshMs, loadProfessionalHistory, type ChartRange } from "@/lib/market-history";
import { loadTokenLogo } from "@/lib/token-logos";
import { resolvedCssColor } from "./color";
import { MONO, SANS } from "./scene-palette";

function useBoard(draw: (ctx: CanvasRenderingContext2D) => void) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3200;
    canvas.height = 2000;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(2,2);
    draw(ctx);
    const result = new THREE.CanvasTexture(canvas);
    result.colorSpace = THREE.SRGBColorSpace;
    result.anisotropy = 8;
    return result;
  }, [draw]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return texture;
}

function useAssetLogo(asset: MarketAsset) {
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let active = true;
    setLogo(null);
    void loadTokenLogo(asset.id).then(image => { if (active) setLogo(image); });
    return () => { active = false; };
  }, [asset.id]);
  return logo;
}

function TerminalButton({ x, y, width, height, onClick }: { x: number; y: number; width: number; height: number; onClick: () => void }) {
  const click = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 5) return;
    event.stopPropagation();
    onClick();
  };
  return (
    <mesh position={[(x / 1600 - 0.5) * 8 + width / 400, (0.5 - y / 1000) * 5 - height / 400, 0.14]} onClick={click}>
      <planeGeometry args={[width / 200, height / 200]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

export function WorldChart({ asset, at, onClose }: { asset: MarketAsset; at: [number, number]; onClose: () => void }) {
  const [identityOpen, setIdentity] = useState(false);
  const [range, setRange] = useState<ChartRange>("24H");
  const logo = useAssetLogo(asset);
  const history = useQuery({
    queryKey: ["prism-professional-history", asset.id, range],
    queryFn: ({ signal }) => loadProfessionalHistory(asset, range, signal),
    staleTime: historyRefreshMs(range) - 1_000,
    refetchInterval: historyRefreshMs(range),
    refetchIntervalInBackground: false,
    retry: false,
  });
  const draw = useMemo(() => (ctx: CanvasRenderingContext2D) => {
    const bg = resolvedCssColor("--panel-solid");
    const fg = resolvedCssColor("--foreground");
    const mint = resolvedCssColor("--primary");
    const red = resolvedCssColor("--negative");
    const muted = resolvedCssColor("--muted-foreground");
    const grid = resolvedCssColor("--line-strong");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1600, 1000);
    ctx.strokeStyle = mint;
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, 1590, 990);

    ctx.fillStyle = mint;
    ctx.font = `26px ${MONO}`;
    ctx.fillText(`PRISM / TOKEN TERMINAL                 ${range} · USD`, 60, 65);
    ctx.textAlign = "right";
    ctx.fillText("TRUST / CONTRACTS / LINKS ↗", 1300, 65);
    ctx.fillStyle = muted;
    ctx.fillText("CLOSE ×", 1535, 65);
    ctx.textAlign = "left";

    if (logo) ctx.drawImage(logo, 60, 99, 76, 76);
    else {
      ctx.strokeStyle = grid;
      ctx.strokeRect(60, 99, 76, 76);
      ctx.fillStyle = fg;
      ctx.font = `bold 25px ${MONO}`;
      ctx.fillText(asset.symbol.slice(0, 4), 69, 147, 62);
    }
    ctx.fillStyle = fg;
    ctx.font = `bold 64px ${SANS}`;
    ctx.fillText(asset.symbol, 156, 155);
    ctx.font = `30px ${SANS}`;
    ctx.fillText(asset.name.slice(0, 48), 156, 210);
    if (asset.trust) {
      ctx.fillStyle = mint;
      ctx.font = `500 23px ${MONO}`;
      ctx.fillText(`TRUST ${asset.trust.grade} · ${asset.trust.score}/100   ·   ${asset.sector.toUpperCase()}   ·   ${asset.trust.grade === "U" ? "UNVERIFIED: FAILED A TRUST CHECK" : "VERIFIED: $25K+ DAILY LIQUIDITY"}`, 60, 262, 1480);
    }
    ctx.textAlign = "right";
    ctx.font = `44px ${MONO}`;
    ctx.fillText(formatPrice(asset.price), 1540, 155);
    ctx.fillStyle = !Number.isFinite(asset.change) ? muted : asset.change >= 0 ? mint : red;
    ctx.font = `25px ${MONO}`;
    ctx.fillText(Number.isFinite(asset.change) ? `${asset.change >= 0 ? "+" : ""}${asset.change.toFixed(2)}% / 24H` : "NO QUOTE", 1540, 207);
    ctx.textAlign = "left";

    const data = history.data;
    if (data) {
      const values = data.kind === "candles" ? data.candles.flatMap(candle => [candle.low, candle.high]) : data.points.map(point => point.value);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const span = Math.max(max - min, max * 0.001);
      const y = (value: number) => 770 - (value - min) / span * 450;
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      for (let line = 0; line < 6; line += 1) {
        const yy = 320 + line * 90;
        ctx.beginPath();
        ctx.moveTo(60, yy);
        ctx.lineTo(1450, yy);
        ctx.stroke();
        ctx.fillStyle = muted;
        ctx.font = `18px ${MONO}`;
        ctx.fillText(formatPrice(max - line * span / 5), 1460, yy + 6);
      }
      if (data.kind === "candles") {
        const width = Math.max(2, Math.min(12, 1130 / Math.max(1, data.candles.length) * 0.58));
        data.candles.forEach((candle, candleIndex) => {
          const x = data.candles.length === 1 ? 755 : 75 + candleIndex * 1360 / (data.candles.length - 1);
          ctx.strokeStyle = ctx.fillStyle = candle.close >= candle.open ? mint : red;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, y(candle.high));
          ctx.lineTo(x, y(candle.low));
          ctx.stroke();
          ctx.fillRect(x - width / 2, Math.min(y(candle.open), y(candle.close)), width, Math.max(3, Math.abs(y(candle.open) - y(candle.close))));
        });
      } else {
        ctx.strokeStyle = mint;
        ctx.lineWidth = 4;
        ctx.beginPath();
        data.points.forEach((point, pointIndex) => {
          const x = 75 + pointIndex * 1360 / Math.max(1, data.points.length - 1);
          if (pointIndex === 0) ctx.moveTo(x, y(point.value));
          else ctx.lineTo(x, y(point.value));
        });
        ctx.stroke();
      }
      ctx.fillStyle = muted;
      ctx.font = `22px ${MONO}`;
      ctx.fillText(data.source, 60, 826);
      ctx.fillText(`${data.kind === "candles" ? "REAL OHLC CANDLES" : "SAMPLED LINE · NOT CANDLES"} · ${data.candles.length || data.points.length} REPORTED SAMPLES · ${data.complete ? "SOURCE COVERAGE" : "PARTIAL COVERAGE"}`, 60, 863);
    } else {
      ctx.fillStyle = history.isError ? red : mint;
      ctx.font = `36px ${SANS}`;
      ctx.fillText(history.isError ? "NO PUBLIC CHART SAMPLES" : "LOADING VERIFIED PRICE HISTORY", 60, 420);
      ctx.fillStyle = muted;
      ctx.font = `26px ${SANS}`;
      const lines = history.isError
        ? ["This token remains connected in the circuit.", `Public providers have not supplied ${range} history.`, "Unpriced is not zero. No chart values are invented.", "Retrying automatically. Click to retry now."]
        : ["Checking independent, identity-matched providers.", "Real candles are preferred; sampled lines are labeled.", "No synthetic candles or guessed prices."];
      lines.forEach((line, lineIndex) => ctx.fillText(line, 60, 490 + lineIndex * 55));
    }

    CHART_RANGES.forEach((option, optionIndex) => {
      const x = 60 + optionIndex * 145;
      ctx.fillStyle = option === range ? mint : grid;
      ctx.beginPath();
      ctx.roundRect(x, 905, 126, 48, 6);
      ctx.fill();
      ctx.fillStyle = option === range ? bg : fg;
      ctx.font = `600 21px ${MONO}`;
      ctx.fillText(option, x + 35, 937);
    });
    ctx.fillStyle = muted;
    ctx.font = `19px ${MONO}`;
    const refreshed = history.dataUpdatedAt ? new Date(history.dataUpdatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC" }) : "WAITING";
    ctx.fillText(`REFRESH ${historyRefreshMs(range) / 1000}S · ${refreshed} UTC`, 880, 937);
  }, [asset, logo, range, history.data, history.dataUpdatedAt, history.isError]);

  const texture = useBoard(draw);
  const position = [at[0], 0, at[1]] as const;
  if (!texture) return null;
  if (identityOpen) return <WorldIdentity asset={asset} at={at} onBack={()=>setIdentity(false)} onClose={onClose}/>;
  return (
    <group position={[position[0], 3.8, position[2] - 1.2]}>
      <mesh>
        <boxGeometry args={[8.2, 5.2, 0.15]} />
        <meshStandardMaterial color={resolvedCssColor("--scene-structure")} metalness={0.78} roughness={0.28} />
      </mesh>
      <mesh position-z={0.09} onClick={event => { event.stopPropagation(); if (history.isError) void history.refetch(); }}>
        <planeGeometry args={[8, 5]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      <mesh position={[0, -2.85, 0]}>
        <boxGeometry args={[0.16, 1, 0.16]} />
        <meshStandardMaterial color={resolvedCssColor("--primary")} metalness={0.6} roughness={0.3} />
      </mesh>
      {CHART_RANGES.map((option, optionIndex) => (
        <TerminalButton key={option} x={60 + optionIndex * 145} y={905} width={126} height={48} onClick={() => setRange(option)} />
      ))}
      <TerminalButton x={940} y={25} width={380} height={70} onClick={()=>setIdentity(true)}/>
      <TerminalButton x={1400} y={30} width={160} height={70} onClick={onClose} />
    </group>
  );
}
