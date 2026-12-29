import type { Idl } from "@coral-xyz/anchor";
import idl from "./zebec_instant_card.json";

export * from "./abi/index.js";
export * from "./typechain-types/index.js";

export type { ZebecInstantCard } from "./zebec_instant_card.js";
export const ZEBEC_INSTANT_CARD_IDL = idl as Idl;
