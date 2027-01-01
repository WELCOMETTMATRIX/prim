/** Static reading of EVM runtime code. Walks opcodes, so bytes inside PUSH data are never mistaken for instructions. */

export type CodeFacts = {
  bytes: number;
  selectors: string[];
  hasDelegatecall: boolean;
  hasSelfdestruct: boolean;
  /** Target of an EIP-1167 minimal proxy. */
  minimalProxy: string | null;
};

const MINIMAL_PROXY = /^363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/;

export function readBytecode(code: string): CodeFacts {
  const hex = code.startsWith("0x") ? code.slice(2).toLowerCase() : code.toLowerCase();
  const facts: CodeFacts = { bytes: Math.floor(hex.length / 2), selectors: [], hasDelegatecall: false, hasSelfdestruct: false, minimalProxy: null };
  const clone = MINIMAL_PROXY.exec(hex);
  if (clone) facts.minimalProxy = `0x${clone[1]}`;
  // Solidity appends CBOR metadata (its length in the last two bytes); it is data, not code.
  let end = facts.bytes;
  const tail = parseInt(hex.slice(-4), 16);
  if (tail > 0 && tail + 2 < end && /^a[1-4]/.test(hex.slice((end - tail - 2) * 2, (end - tail - 2) * 2 + 2))) end -= tail + 2;
  const selectors = new Set<string>();
  for (let i = 0; i < end; i++) {
    const op = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (op >= 0x60 && op <= 0x7f) {
      const size = op - 0x5f;
      if (op === 0x63) selectors.add(hex.slice((i + 1) * 2, (i + 5) * 2));
      i += size;
    } else if (op === 0xf4) facts.hasDelegatecall = true;
    else if (op === 0xff) facts.hasSelfdestruct = true;
  }
  facts.selectors = [...selectors].filter((s) => s.length === 8);
  return facts;
}

/** A short, stable fingerprint of the code (FNV-1a), for comparing two reads and spotting changes. */
export function fingerprint(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
  }
  return ((a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0"));
}
