/**
 * Supported Chain Ids by SDK
 */
export enum SupportedEvmChain {
	Mainnet = 1,
	Sepolia = 11155111,
	Base = 8453,
	BaseSepolia = 84532,
	Bsc = 56,
	BscTestnet = 97,
	Polygon = 137,
}

export function parseSupportedChain(chainId: number) {
	switch (chainId) {
		case 1:
			return SupportedEvmChain.Mainnet;
		case 11155111:
			return SupportedEvmChain.Sepolia;
		case 84532:
			return SupportedEvmChain.BaseSepolia;
		case 8453:
			return SupportedEvmChain.Base;
		case 56:
			return SupportedEvmChain.Bsc;
		case 97:
			return SupportedEvmChain.BscTestnet;
		case 137:
			return SupportedEvmChain.Polygon;
		default:
			throw new Error(`Chain Id: ${chainId} not supported.`);
	}
}

export const TESTNET_CHAINIDS = [
	SupportedEvmChain.Sepolia,
	SupportedEvmChain.BscTestnet,
	SupportedEvmChain.BaseSepolia,
];
