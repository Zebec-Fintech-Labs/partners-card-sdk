const { ethers } = require("ethers");

const CARD_INTENT_TYPES = {
	CardIntent: [
		{ name: "layoutVersion", type: "uint8" },
		{ name: "paymentKind", type: "uint8" },
		{ name: "intentId", type: "bytes16" },
		{ name: "user", type: "address" },
		{ name: "payloadHash", type: "bytes32" },
		{ name: "feeAmount", type: "uint256" },
		{ name: "validUntil", type: "uint256" },
	],
};
const SWAP_DESCRIPTION_TYPE =
	"tuple(address srcToken,address dstToken,address srcReceiver,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags)";
const abi = ethers.AbiCoder.defaultAbiCoder();

const intentIdBytes = (intentId) => `0x${intentId.replaceAll("-", "")}`;
const encodeSwapData = (route) =>
	route
		? abi.encode(
				["address", SWAP_DESCRIPTION_TYPE, "bytes"],
				[route.executor, route.description, route.routeData],
			)
		: "0x";

async function signCardIntent({
	authority,
	chainId,
	proxy,
	intentId,
	buyer,
	usdc,
	amount,
	feeAmount,
	validUntil,
	route,
}) {
	const swapData = encodeSwapData(route);
	const payloadHash = route
		? ethers.keccak256(swapData)
		: ethers.keccak256(abi.encode(["address", "uint256"], [usdc, amount]));
	const signature = await authority.signTypedData(
		{ name: "ZebecCard", version: "2", chainId, verifyingContract: proxy },
		CARD_INTENT_TYPES,
		{
			layoutVersion: 1,
			paymentKind: route ? 1 : 0,
			intentId: intentIdBytes(intentId),
			user: buyer,
			payloadHash,
			feeAmount,
			validUntil,
		},
	);
	return { signature, swapData, payloadHash };
}

module.exports = { CARD_INTENT_TYPES, encodeSwapData, intentIdBytes, signCardIntent };
