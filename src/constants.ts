import { SupportedEvmChain } from "./chains.js";

export const ZEBEC_CARD_ADDRESS: Record<SupportedEvmChain, string> = {
	[SupportedEvmChain.Sepolia]: "0xD0e8f23ACcC1a7147Fb17E078A5cbe7ff1F47407",
	[SupportedEvmChain.Base]: "0x1bF6419D8555EafaE79142D309534e8aBd54aBa3",
	[SupportedEvmChain.Mainnet]: "0xB4f6E946E12200F4E0ba3B352B8DbF0a66635b53",
	[SupportedEvmChain.BscTestnet]: "0x53E1Ffb703298744670a7Fd341F90AC7949D7516",
	[SupportedEvmChain.Bsc]: "0x1bF6419D8555EafaE79142D309534e8aBd54aBa3",
	[SupportedEvmChain.Polygon]: "0xB4f6E946E12200F4E0ba3B352B8DbF0a66635b53",
};

export const USDC_ADDRESS: Record<SupportedEvmChain, string> = {
	[SupportedEvmChain.Sepolia]: "0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8",
	[SupportedEvmChain.Base]: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
	[SupportedEvmChain.Mainnet]: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
	[SupportedEvmChain.BscTestnet]: "0xF8Dc6f35a10244213096D86c376491042594a84e",
	[SupportedEvmChain.Bsc]: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
	[SupportedEvmChain.Polygon]: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
};

export const TAO_RPC_URL: Record<"Production" | "Sandbox", string> = {
	Production: "wss://entrypoint-finney.opentensor.ai",
	Sandbox: "wss://test.finney.opentensor.ai",
};

export const DEFAULT_GAS_LIMIT = 3000000; // Default gas limit for transactions
