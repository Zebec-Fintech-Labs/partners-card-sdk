const assert = require("node:assert/strict");
const { PartnerSession } = require("@zebec-network/partners-card-sdk/server");
const { executeCardIntent } = require("@zebec-network/partners-card-sdk");
require("dotenv").config({ quiet: true });

function requiredEnv(name) {
	const value = process.env[name];
	if (!value) throw new Error("Missing " + name);
	return value;
}

// Test only an existing, explicitly selected sandbox reservation. Never create another on retry.
async function runSandbox(wallet, wait) {
	const session = new PartnerSession({
		origin: requiredEnv("PARTNER_API_ORIGIN"),
		accessToken: requiredEnv("PARTNER_ACCESS_TOKEN"),
	});
	const operation = requiredEnv("PARTNER_OPERATION");
	const id = requiredEnv("PARTNER_INTENT_ID");
	const intent = await session.getIntent(operation, id);
	assert.equal(intent.intentId, id);
	assert.equal(intent.quote?.payment?.network, "TESTNET");
	assert.equal(intent.quote.tokenAmountAtomic, requiredEnv("EXPECTED_AMOUNT_ATOMIC"));
	const payment = await executeCardIntent({ ...wallet, intent });
	console.log("Submitted card transaction", payment.txHash);
	if (wait) await wait(payment.txHash);
	const order = await session.confirmOrder(operation, id, payment);
	assert.ok(order.orderId);
	console.log("Confirmed order", order.orderId);
}
module.exports = { requiredEnv, runSandbox };
