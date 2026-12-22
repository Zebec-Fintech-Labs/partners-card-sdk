export function contractTypeForProgram(programId: string) {
	if (typeof programId !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(programId))
		throw new Error("Invalid card program ID on the partner intent");
	const segments = programId.split("-");
	const carbon = segments.includes("carbon");
	const silver = segments.includes("silver");
	if (carbon === silver) throw new Error("Card program ID must identify either Silver or Carbon");
	return carbon ? "reloadable" : "non_reloadable";
}

/** The program ID of an intent, from its top level or its accepted quote. */
export function programIdFor({
	cardProgram,
	quote,
}: {
	cardProgram?: string;
	quote?: { programId?: string };
}) {
	const programId = cardProgram ?? quote?.programId;
	if (programId === undefined || programId === null)
		throw new Error("Partner intent is missing its card program ID");
	if (quote?.programId != null && quote.programId !== programId)
		throw new Error("Partner intent and its quote target different card programs");
	return programId;
}
