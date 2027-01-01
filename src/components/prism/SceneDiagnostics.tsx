import { useEffect, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
export function SceneDiagnostics({ output }: {output:RefObject<HTMLOutputElement|null>}) {
  const {gl}=useThree();
  const acc=useRef({ms:0,frames:0,worst:0});
  useEffect(()=>{gl.info.autoReset=false;return()=>{gl.info.autoReset=true;};},[gl]);
  useFrame((_,delta)=>{
    if(document.hidden)return;
    const a=acc.current;a.ms+=delta*1000;a.frames++;a.worst=Math.max(a.worst,delta*1000);
    const calls=gl.info.render.calls;gl.info.reset();
    if(a.ms<500 || !output.current)return;
    output.current.textContent=`Frame ${(a.ms/a.frames).toFixed(1)} ms · Worst ${a.worst.toFixed(0)} ms · ${calls} draws`;
    acc.current={ms:0,frames:0,worst:0};
  });return null;
}
