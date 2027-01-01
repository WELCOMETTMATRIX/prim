/**
 * Static reference data. Every address was read back from its chain (`symbol()`) when added.
 * Being listed here means "this is the contract people mean by that ticker", not "risk free".
 */
export type Recognized = { chain: string; address: string; symbol: string; name: string };

const r = (chain: string, address: string, symbol: string, name: string): Recognized => ({ chain, address: address.toLowerCase(), symbol, name });

export const RECOGNIZED: readonly Recognized[] = [
  r("ethereum", "0xdAC17F958D2ee523a2206206994597C13D831ec7", "USDT", "Tether USD"),
  r("ethereum", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "USDC", "USD Coin"),
  r("ethereum", "0x6B175474E89094C44Da98b954EedeAC495271d0F", "DAI", "Dai Stablecoin"),
  r("ethereum", "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", "WETH", "Wrapped Ether"),
  r("ethereum", "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", "WBTC", "Wrapped BTC"),
  r("ethereum", "0x514910771AF9Ca656af840dff83E8264EcF986CA", "LINK", "ChainLink Token"),
  r("ethereum", "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984", "UNI", "Uniswap"),
  r("ethereum", "0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE", "SHIB", "Shiba Inu"),
  r("ethereum", "0x6982508145454Ce325dDbE47a25d4ec3d2311933", "PEPE", "Pepe"),
  r("bsc", "0x55d398326f99059fF775485246999027B3197955", "USDT", "Tether USD"),
  r("bsc", "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", "USDC", "USD Coin"),
  r("bsc", "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", "WBNB", "Wrapped BNB"),
  r("bsc", "0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82", "Cake", "PancakeSwap Token"),
  r("base", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "USDC", "USD Coin"),
  r("base", "0x4200000000000000000000000000000000000006", "WETH", "Wrapped Ether"),
  r("arbitrum", "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", "USDC", "USD Coin"),
  r("arbitrum", "0x912CE59144191C1204E64559FE8253a0e49E6548", "ARB", "Arbitrum"),
  r("arbitrum", "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", "USDT", "Tether USD"),
  r("polygon", "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", "USDC", "USD Coin"),
  r("polygon", "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", "USDT", "Tether USD"),
  r("optimism", "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", "USDC", "USD Coin"),
  r("optimism", "0x4200000000000000000000000000000000000042", "OP", "Optimism"),
  r("avalanche", "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", "USDC", "USD Coin"),
  r("avalanche", "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7", "USDT", "Tether USD"),
];

/**
 * Contracts reported as malicious by a citable source. Empty on purpose: add an entry only with
 * the public report that proves it (see docs/ARCHITECTURE.md).
 */
export const KNOWN_MALICIOUS: readonly { chain: string; address: string; source: string }[] = [];

export function recognizedAt(chain: string, address: string): Recognized | undefined {
  return RECOGNIZED.find((t) => t.chain === chain && t.address === address.toLowerCase());
}
