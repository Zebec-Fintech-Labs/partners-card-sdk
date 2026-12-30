/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/zebec_instant_card.json`.
 */
export type ZebecInstantCard = {
	address: "zicGngoCtNKYSnLQhdiaAJdmZHN6SmM7CANsBomV4SY";
	metadata: {
		name: "zebecInstantCard";
		version: "1.0.0";
		spec: "0.1.0";
		description: "Created with Anchor";
	};
	instructions: [
		{
			name: "createL1SilverCard";
			discriminator: [61, 192, 242, 117, 49, 195, 139, 104];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "zebecConfigProgram";
					address: "zCNFkvPNsC72zcFZQ6R2ogGpN8BPE124y4bAJhCD2QC";
				},
				{
					name: "l1TokenMint";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "l1TokenMint";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardConfig";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardConfig";
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 108, 49, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_config.chain_name";
								account: "cardL1Config";
							},
						];
						program: {
							kind: "account";
							path: "zebecConfigProgram";
						};
					};
				},
				{
					name: "indexAccount";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [105, 110, 100, 101, 120, 95, 97, 99, 99, 111, 117, 110, 116, 95, 108, 49];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardConfig";
							},
						];
					};
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "createL1SilverCardParams";
						};
					};
				},
			];
		},
		{
			name: "createPartnerSilverCard";
			discriminator: [161, 10, 110, 143, 201, 76, 128, 201];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "inputMint";
				},
				{
					name: "usdcToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_pda.partnership_name";
								account: "cardPartner";
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "feeMapPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [116, 111, 107, 101, 110, 95, 102, 101, 101, 95, 109, 97, 112];
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "createPartnerSilverCardParams";
						};
					};
				},
			];
		},
		{
			name: "createSilverCardV2";
			docs: [
				"Creates a silver card with backend-signed fee amount.",
				"The fee_amount is verified via ED25519 signature from the admin.",
				"Requires an ED25519 program instruction immediately before this one.",
			];
			discriminator: [51, 153, 151, 160, 170, 203, 127, 49];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "inputMint";
				},
				{
					name: "usdcToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
						];
					};
				},
				{
					name: "adminPda";
					docs: ["Global admin PDA from zebec_configs program - used to verify ED25519 signature"];
					pda: {
						seeds: [
							{
								kind: "const";
								value: [97, 100, 109, 105, 110];
							},
						];
						program: {
							kind: "const";
							value: [
								14,
								166,
								245,
								77,
								60,
								213,
								19,
								186,
								245,
								138,
								237,
								62,
								57,
								161,
								175,
								185,
								141,
								67,
								68,
								108,
								70,
								177,
								135,
								63,
								33,
								189,
								137,
								6,
								129,
								209,
								157,
								181,
							];
						};
					};
				},
				{
					name: "instructionsSysvar";
					address: "Sysvar1nstructions1111111111111111111111111";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "createSilverCardV2Params";
						};
					};
				},
			];
		},
		{
			name: "deletePartnerCustomFees";
			discriminator: [19, 254, 32, 255, 155, 218, 174, 15];
			accounts: [
				{
					name: "zicOwner";
					writable: true;
					signer: true;
				},
				{
					name: "feeMapPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [116, 111, 107, 101, 110, 95, 102, 101, 101, 95, 109, 97, 112];
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_pda.partnership_name";
								account: "cardPartner";
							},
						];
					};
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "deletePartnerCustomFeesParams";
						};
					};
				},
			];
		},
		{
			name: "executeCardIntent";
			docs: [
				"Unified entry point for all v2 card operations (silver, carbon, black;",
				"direct and swap). Driven by a single backend-signed intent.",
				"Emits only the intent_id. Replaces the six per-type instructions.",
				"Requires an ED25519 program instruction immediately before this one.",
			];
			discriminator: [239, 58, 236, 231, 239, 93, 59, 45];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "usdcToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					docs: [
						"Dedicated intent purchase receipt. Derived from the backend-signed",
						"`intent_id` (not the legacy global index), so the live production",
						"`CardPurchase` accounts and the `Card.index` counter are unaffected.",
					];
					writable: true;
				},
				{
					name: "cardConfigV2";
					docs: [
						"Slim card config from zebec_configs - the single source of truth for the",
						"usdc_mint, card_vault, revenue_vault and `paused` flag. The legacy",
						"in-program `Card` PDA is not used by this instruction.",
					];
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103, 95, 118, 50];
							},
						];
						program: {
							kind: "const";
							value: [
								14,
								166,
								245,
								77,
								60,
								213,
								19,
								186,
								245,
								138,
								237,
								62,
								57,
								161,
								175,
								185,
								141,
								67,
								68,
								108,
								70,
								177,
								135,
								63,
								33,
								189,
								137,
								6,
								129,
								209,
								157,
								181,
							];
						};
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "instructionsSysvar";
					address: "Sysvar1nstructions1111111111111111111111111";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "jupiterProgram";
					docs: ["Required only when payment_kind is Swap; pass the Jupiter program."];
					optional: true;
					address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "executeCardIntentParams";
						};
					};
				},
			];
		},
		{
			name: "initCardConfigs";
			discriminator: [34, 81, 224, 7, 116, 120, 93, 93];
			accounts: [
				{
					name: "zicOwner";
					writable: true;
					signer: true;
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
				{
					name: "usdcToken";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "associatedTokenProgram";
					address: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "initCardConfigParams";
						};
					};
				},
			];
		},
		{
			name: "initPartnerCardConfigs";
			discriminator: [208, 65, 158, 249, 200, 172, 145, 141];
			accounts: [
				{
					name: "zicOwner";
					writable: true;
					signer: true;
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "arg";
								path: "args.partnership_name";
							},
						];
					};
				},
				{
					name: "usdcToken";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "associatedTokenProgram";
					address: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "initPartnerCardConfigParams";
						};
					};
				},
			];
		},
		{
			name: "loadBlackCard";
			docs: [
				"Loads a black card with backend-signed fee amount and daily buy limit.",
				"Both values are verified via ED25519 signature from the admin.",
				"The daily limit is signed per-request by the backend, allowing higher limits",
				"than regular carbon cards without changing on-chain state.",
				"Requires an ED25519 program instruction immediately before this one.",
			];
			discriminator: [232, 117, 232, 9, 119, 76, 185, 218];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "inputMint";
				},
				{
					name: "usdcToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
						];
					};
				},
				{
					name: "adminPda";
					docs: ["Global admin PDA from zebec_configs program - used to verify ED25519 signature"];
					pda: {
						seeds: [
							{
								kind: "const";
								value: [97, 100, 109, 105, 110];
							},
						];
						program: {
							kind: "const";
							value: [
								14,
								166,
								245,
								77,
								60,
								213,
								19,
								186,
								245,
								138,
								237,
								62,
								57,
								161,
								175,
								185,
								141,
								67,
								68,
								108,
								70,
								177,
								135,
								63,
								33,
								189,
								137,
								6,
								129,
								209,
								157,
								181,
							];
						};
					};
				},
				{
					name: "instructionsSysvar";
					address: "Sysvar1nstructions1111111111111111111111111";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "loadBlackCardParams";
						};
					};
				},
			];
		},
		{
			name: "loadCarbonCardV2";
			docs: [
				"Loads a carbon card with backend-signed fee amount.",
				"The fee_amount is verified via ED25519 signature from the admin.",
				"Requires an ED25519 program instruction immediately before this one.",
			];
			discriminator: [82, 89, 194, 227, 244, 39, 211, 64];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "inputMint";
				},
				{
					name: "usdcToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
						];
					};
				},
				{
					name: "adminPda";
					docs: ["Global admin PDA from zebec_configs program - used to verify ED25519 signature"];
					pda: {
						seeds: [
							{
								kind: "const";
								value: [97, 100, 109, 105, 110];
							},
						];
						program: {
							kind: "const";
							value: [
								14,
								166,
								245,
								77,
								60,
								213,
								19,
								186,
								245,
								138,
								237,
								62,
								57,
								161,
								175,
								185,
								141,
								67,
								68,
								108,
								70,
								177,
								135,
								63,
								33,
								189,
								137,
								6,
								129,
								209,
								157,
								181,
							];
						};
					};
				},
				{
					name: "instructionsSysvar";
					address: "Sysvar1nstructions1111111111111111111111111";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "loadCarbonCardV2Params";
						};
					};
				},
			];
		},
		{
			name: "loadL1CarbonCard";
			discriminator: [31, 118, 177, 241, 243, 191, 221, 164];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "zebecConfigProgram";
					address: "zCNFkvPNsC72zcFZQ6R2ogGpN8BPE124y4bAJhCD2QC";
				},
				{
					name: "l1TokenMint";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "l1TokenMint";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardConfig";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardConfig";
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 108, 49, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_config.chain_name";
								account: "cardL1Config";
							},
						];
						program: {
							kind: "account";
							path: "zebecConfigProgram";
						};
					};
				},
				{
					name: "indexAccount";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [105, 110, 100, 101, 120, 95, 97, 99, 99, 111, 117, 110, 116, 95, 108, 49];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardConfig";
							},
						];
					};
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "loadL1CarbonCardParams";
						};
					};
				},
			];
		},
		{
			name: "loadPartnerCarbonCard";
			discriminator: [138, 246, 153, 140, 203, 23, 78, 19];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "inputMint";
				},
				{
					name: "usdcToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_pda.partnership_name";
								account: "cardPartner";
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "feeMapPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [116, 111, 107, 101, 110, 95, 102, 101, 101, 95, 109, 97, 112];
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "loadPartnerCarbonCardParams";
						};
					};
				},
			];
		},
		{
			name: "setCardConfigs";
			discriminator: [249, 192, 181, 54, 181, 252, 103, 66];
			accounts: [
				{
					name: "zicOwner";
					writable: true;
					signer: true;
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "setCardConfigParams";
						};
					};
				},
			];
		},
		{
			name: "setPartnerCardConfigs";
			discriminator: [91, 95, 103, 97, 164, 64, 213, 35];
			accounts: [
				{
					name: "zicOwner";
					writable: true;
					signer: true;
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_pda.partnership_name";
								account: "cardPartner";
							},
						];
					};
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "setPartnerCardConfigParams";
						};
					};
				},
			];
		},
		{
			name: "setPartnerCustomFees";
			discriminator: [249, 57, 48, 22, 3, 145, 224, 83];
			accounts: [
				{
					name: "zicOwner";
					writable: true;
					signer: true;
				},
				{
					name: "feeMapPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [116, 111, 107, 101, 110, 95, 102, 101, 101, 95, 109, 97, 112];
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_pda.partnership_name";
								account: "cardPartner";
							},
						];
					};
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "setPartnerCustomFeesParams";
						};
					};
				},
			];
		},
		{
			name: "swapAndCreatePartnerSilverCard";
			discriminator: [210, 121, 158, 197, 103, 12, 17, 190];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "usdcToken";
				},
				{
					name: "sourceToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_pda.partnership_name";
								account: "cardPartner";
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "feeMapPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [116, 111, 107, 101, 110, 95, 102, 101, 101, 95, 109, 97, 112];
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "jupiterProgram";
					address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "swapAndCreatePartnerSilverCardParams";
						};
					};
				},
			];
		},
		{
			name: "swapAndCreateSilverCardV2";
			docs: [
				"Swaps source token to USDC via Jupiter and creates a silver card with backend-signed fee amount.",
				"The fee_amount is verified via ED25519 signature from the admin.",
				"Requires an ED25519 program instruction immediately before this one.",
			];
			discriminator: [241, 17, 6, 33, 8, 135, 49, 99];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "usdcToken";
				},
				{
					name: "sourceToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
						];
					};
				},
				{
					name: "adminPda";
					docs: ["Global admin PDA from zebec_configs program - used to verify ED25519 signature"];
					pda: {
						seeds: [
							{
								kind: "const";
								value: [97, 100, 109, 105, 110];
							},
						];
						program: {
							kind: "const";
							value: [
								14,
								166,
								245,
								77,
								60,
								213,
								19,
								186,
								245,
								138,
								237,
								62,
								57,
								161,
								175,
								185,
								141,
								67,
								68,
								108,
								70,
								177,
								135,
								63,
								33,
								189,
								137,
								6,
								129,
								209,
								157,
								181,
							];
						};
					};
				},
				{
					name: "instructionsSysvar";
					address: "Sysvar1nstructions1111111111111111111111111";
				},
				{
					name: "jupiterProgram";
					address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "swapAndCreateSilverCardV2Params";
						};
					};
				},
			];
		},
		{
			name: "swapAndLoadBlackCard";
			docs: [
				"Swaps source token to USDC via Jupiter and loads a black card with",
				"backend-signed fee amount and daily buy limit.",
				"Both values are verified via ED25519 signature from the admin.",
				"The daily limit is signed per-request by the backend, allowing higher limits",
				"than regular carbon cards without changing on-chain state.",
				"Requires an ED25519 program instruction immediately before this one.",
			];
			discriminator: [162, 176, 20, 108, 155, 249, 120, 134];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "usdcToken";
				},
				{
					name: "sourceToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
						];
					};
				},
				{
					name: "adminPda";
					docs: ["Global admin PDA from zebec_configs program - used to verify ED25519 signature"];
					pda: {
						seeds: [
							{
								kind: "const";
								value: [97, 100, 109, 105, 110];
							},
						];
						program: {
							kind: "const";
							value: [
								14,
								166,
								245,
								77,
								60,
								213,
								19,
								186,
								245,
								138,
								237,
								62,
								57,
								161,
								175,
								185,
								141,
								67,
								68,
								108,
								70,
								177,
								135,
								63,
								33,
								189,
								137,
								6,
								129,
								209,
								157,
								181,
							];
						};
					};
				},
				{
					name: "instructionsSysvar";
					address: "Sysvar1nstructions1111111111111111111111111";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "jupiterProgram";
					address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "swapAndLoadBlackCardParams";
						};
					};
				},
			];
		},
		{
			name: "swapAndLoadCarbonCardV2";
			docs: [
				"Swaps source token to USDC via Jupiter and loads a carbon card with backend-signed fee amount.",
				"The fee_amount is verified via ED25519 signature from the admin.",
				"Requires an ED25519 program instruction immediately before this one.",
			];
			discriminator: [88, 231, 166, 243, 238, 14, 18, 158];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "usdcToken";
				},
				{
					name: "sourceToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
						];
					};
				},
				{
					name: "adminPda";
					docs: ["Global admin PDA from zebec_configs program - used to verify ED25519 signature"];
					pda: {
						seeds: [
							{
								kind: "const";
								value: [97, 100, 109, 105, 110];
							},
						];
						program: {
							kind: "const";
							value: [
								14,
								166,
								245,
								77,
								60,
								213,
								19,
								186,
								245,
								138,
								237,
								62,
								57,
								161,
								175,
								185,
								141,
								67,
								68,
								108,
								70,
								177,
								135,
								63,
								33,
								189,
								137,
								6,
								129,
								209,
								157,
								181,
							];
						};
					};
				},
				{
					name: "instructionsSysvar";
					address: "Sysvar1nstructions1111111111111111111111111";
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "jupiterProgram";
					address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "swapAndLoadCarbonCardV2Params";
						};
					};
				},
			];
		},
		{
			name: "swapAndLoadPartnerCarbonCard";
			discriminator: [160, 150, 125, 130, 91, 44, 191, 63];
			accounts: [
				{
					name: "user";
					writable: true;
					signer: true;
				},
				{
					name: "feePayer";
					writable: true;
					signer: true;
				},
				{
					name: "usdcToken";
				},
				{
					name: "sourceToken";
				},
				{
					name: "userAta";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "const";
								value: [
									6,
									221,
									246,
									225,
									215,
									101,
									161,
									147,
									217,
									203,
									225,
									70,
									206,
									235,
									121,
									172,
									28,
									180,
									133,
									237,
									95,
									91,
									55,
									145,
									58,
									140,
									245,
									133,
									126,
									255,
									0,
									169,
								];
							},
							{
								kind: "account";
								path: "usdcToken";
							},
						];
						program: {
							kind: "const";
							value: [
								140,
								151,
								37,
								143,
								78,
								36,
								137,
								241,
								187,
								61,
								16,
								41,
								20,
								142,
								13,
								131,
								11,
								90,
								19,
								153,
								218,
								255,
								16,
								132,
								4,
								142,
								123,
								216,
								219,
								233,
								248,
								89,
							];
						};
					};
				},
				{
					name: "cardPurchasePda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									99,
									97,
									114,
									100,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
							{
								kind: "arg";
								path: "params.index";
							},
						];
					};
				},
				{
					name: "cardPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [99, 97, 114, 100, 95, 99, 111, 110, 102, 105, 103];
							},
							{
								kind: "account";
								path: "card_pda.partnership_name";
								account: "cardPartner";
							},
						];
					};
				},
				{
					name: "cardVault";
					writable: true;
				},
				{
					name: "cardVaultAta";
					writable: true;
				},
				{
					name: "revenueVault";
					writable: true;
				},
				{
					name: "revenueVaultAta";
					writable: true;
				},
				{
					name: "userPurchaseRecordPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [
									117,
									115,
									101,
									114,
									95,
									112,
									117,
									114,
									99,
									104,
									97,
									115,
									101,
									95,
									114,
									101,
									99,
									111,
									114,
									100,
								];
							},
							{
								kind: "account";
								path: "user";
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "feeMapPda";
					writable: true;
					pda: {
						seeds: [
							{
								kind: "const";
								value: [116, 111, 107, 101, 110, 95, 102, 101, 101, 95, 109, 97, 112];
							},
							{
								kind: "account";
								path: "cardPda";
							},
						];
					};
				},
				{
					name: "tokenProgram";
					address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
				},
				{
					name: "jupiterProgram";
					address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
				},
				{
					name: "systemProgram";
					address: "11111111111111111111111111111111";
				},
			];
			args: [
				{
					name: "params";
					type: {
						defined: {
							name: "swapAndLoadPartnerCarbonCardParams";
						};
					};
				},
			];
		},
	];
	accounts: [
		{
			name: "admin";
			discriminator: [244, 158, 220, 65, 8, 73, 4, 65];
		},
		{
			name: "card";
			discriminator: [166, 250, 46, 230, 152, 63, 140, 182];
		},
		{
			name: "cardConfigV2";
			discriminator: [161, 133, 75, 9, 252, 213, 166, 189];
		},
		{
			name: "cardL1Config";
			discriminator: [41, 81, 252, 236, 77, 86, 168, 132];
		},
		{
			name: "cardL1Index";
			discriminator: [183, 186, 46, 50, 57, 138, 132, 218];
		},
		{
			name: "cardPartner";
			discriminator: [44, 16, 149, 103, 158, 200, 30, 28];
		},
		{
			name: "cardPurchase";
			discriminator: [43, 122, 86, 196, 77, 183, 171, 199];
		},
		{
			name: "cardPurchaseIntent";
			discriminator: [133, 12, 152, 212, 94, 145, 154, 65];
		},
		{
			name: "customFeeMap";
			discriminator: [127, 235, 106, 68, 238, 133, 121, 187];
		},
		{
			name: "userPurchaseRecord";
			discriminator: [138, 76, 228, 151, 27, 43, 51, 179];
		},
	];
	events: [
		{
			name: "blackCardLoaded";
			discriminator: [164, 158, 19, 235, 39, 209, 151, 33];
		},
		{
			name: "carbonCardLoaded";
			discriminator: [204, 240, 252, 53, 207, 246, 65, 159];
		},
		{
			name: "carbonCardLoadedV2";
			discriminator: [245, 112, 251, 226, 91, 228, 205, 162];
		},
		{
			name: "cardIntentExecuted";
			discriminator: [75, 197, 221, 205, 252, 255, 223, 208];
		},
		{
			name: "l1CarbonCardLoaded";
			discriminator: [248, 226, 62, 94, 232, 191, 172, 123];
		},
		{
			name: "l1SilverCardCreated";
			discriminator: [109, 189, 135, 237, 174, 130, 212, 166];
		},
		{
			name: "partnerCarbonCardLoaded";
			discriminator: [183, 164, 123, 244, 131, 167, 118, 103];
		},
		{
			name: "partnerSilverCardCreated";
			discriminator: [199, 234, 228, 52, 131, 10, 186, 211];
		},
		{
			name: "silverCardCreated";
			discriminator: [198, 72, 11, 217, 220, 239, 215, 156];
		},
		{
			name: "silverCardCreatedV2";
			discriminator: [140, 238, 219, 120, 187, 251, 187, 206];
		},
	];
	errors: [
		{
			code: 6000;
			name: "invalidIndex";
			msg: "The provided index is invalid.";
		},
		{
			code: 6001;
			name: "invalidMint";
			msg: "The provided token is invalid.";
		},
		{
			code: 6002;
			name: "invalidOwner";
			msg: "The provided owner is invalid.";
		},
		{
			code: 6003;
			name: "invalidUser";
			msg: "The provided user is invalid.";
		},
		{
			code: 6004;
			name: "invalidAmount";
			msg: "The amount entered is invalid.";
		},
		{
			code: 6005;
			name: "notEnoughBalance";
			msg: "You do not have enough balance.";
		},
		{
			code: 6006;
			name: "amountNotWithinCardBuyRange";
			msg: "Amount falls off the min-max card buy range.";
		},
		{
			code: 6007;
			name: "dailyBuyLimitExceeded";
			msg: "BuyCard Limit Exceeded for the day.";
		},
		{
			code: 6008;
			name: "votingCapExceeded";
			msg: "Voting amount has exceeded the cap.";
		},
		{
			code: 6009;
			name: "alreadyVoted";
			msg: "Voter has already voted.";
		},
		{
			code: 6010;
			name: "alreadyWithdrawn";
			msg: "Voter has already withdrawn.";
		},
		{
			code: 6011;
			name: "invalidTime";
			msg: "Invalid time";
		},
		{
			code: 6012;
			name: "feeTierNotFound";
			msg: "Fee tier not found.";
		},
		{
			code: 6013;
			name: "customFeeNotFound";
			msg: "Custom fee not found.";
		},
		{
			code: 6014;
			name: "invalidTimestamp";
			msg: "Invalid timestamp.";
		},
		{
			code: 6015;
			name: "faultySwappedAmount";
			msg: "Faulty swapped amount.";
		},
		{
			code: 6016;
			name: "l1TokenNotWhitelisted";
			msg: "L1 token not whitelisted.";
		},
		{
			code: 6017;
			name: "l1TokenAmountError";
			msg: "Error during L1 Token Amount Calculation.";
		},
		{
			code: 6018;
			name: "missingEd25519Instruction";
			msg: "Missing ed25519 program instruction";
		},
		{
			code: 6019;
			name: "invalidEd25519Instruction";
			msg: "Invalid ed25519 program instruction";
		},
		{
			code: 6020;
			name: "ed25519SignerMismatch";
			msg: "Ed25519 signer does not match expected admin";
		},
		{
			code: 6021;
			name: "feeMessageMismatch";
			msg: "Ed25519 message does not match expected fee message";
		},
		{
			code: 6022;
			name: "signatureExpired";
			msg: "The signed quote has expired";
		},
		{
			code: 6023;
			name: "missingJupiterProgram";
			msg: "The Jupiter program account is missing for a Swap payment kind.";
		},
		{
			code: 6024;
			name: "invalidPaymentKind";
			msg: "Invalid payment kind: Direct requires amount>0 and empty swap_data; Swap requires amount==0 and non-empty swap_data.";
		},
		{
			code: 6025;
			name: "intentAlreadyProcessed";
			msg: "The intent_id has already been used.";
		},
		{
			code: 6026;
			name: "programPaused";
			msg: "Card purchases are paused.";
		},
	];
	types: [
		{
			name: "admin";
			type: {
				kind: "struct";
				fields: [
					{
						name: "admin";
						type: "pubkey";
					},
					{
						name: "pendingAdmin";
						type: {
							option: "pubkey";
						};
					},
				];
			};
		},
		{
			name: "blackCardLoaded";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "feeAmount";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "minCardAmount";
						type: "u64";
					},
					{
						name: "maxCardAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "carbonCardLoaded";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "tokenFeeAmount";
						type: "u64";
					},
					{
						name: "carbonFeeAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "carbonCardLoadedV2";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "feeAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "card";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "zicOwner";
						type: "pubkey";
					},
					{
						name: "nativeFee";
						type: "u64";
					},
					{
						name: "nonNativeFee";
						type: "u64";
					},
					{
						name: "revenueFee";
						type: "u64";
					},
					{
						name: "carbonFee";
						type: "u64";
					},
					{
						name: "usdcMint";
						type: "pubkey";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "commissionVault";
						type: "pubkey";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "totalBought";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "providerConfig";
						type: {
							defined: {
								name: "providerConfig";
							};
						};
					},
				];
			};
		},
		{
			name: "cardConfigV2";
			type: {
				kind: "struct";
				fields: [
					{
						name: "usdcMint";
						type: "pubkey";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "feeSigner";
						type: "pubkey";
					},
					{
						name: "paused";
						type: "bool";
					},
				];
			};
		},
		{
			name: "cardFeeMap";
			type: {
				kind: "struct";
				fields: [
					{
						name: "tiers";
						type: {
							vec: {
								defined: {
									name: "cardFeeTier";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "cardFeeTier";
			docs: [
				"A single tiered fee entry.",
				"`fee` follows the same *10 convention as card fees (e.g. 1.5 % → 15).",
			];
			type: {
				kind: "struct";
				fields: [
					{
						name: "minAmount";
						type: "u64";
					},
					{
						name: "maxAmount";
						type: "u64";
					},
					{
						name: "fee";
						type: "u64";
					},
				];
			};
		},
		{
			name: "cardIntentExecuted";
			docs: [
				"Emitted by the unified `execute_card_intent` instruction.",
				"Only the intent UUID is included; all other fields are off-chain data.",
			];
			type: {
				kind: "struct";
				fields: [
					{
						name: "intentId";
						type: {
							array: ["u8", 16];
						};
					},
				];
			};
		},
		{
			name: "cardL1Config";
			type: {
				kind: "struct";
				fields: [
					{
						name: "chainName";
						type: "string";
					},
					{
						name: "carbonFee";
						type: "u64";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "totalBought";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "whitelistedTokens";
						type: {
							vec: "pubkey";
						};
					},
					{
						name: "providerConfig";
						type: {
							defined: {
								name: "cardProviderSettings";
							};
						};
					},
					{
						name: "customFees";
						type: {
							defined: {
								name: "tokenFeeRegistry";
							};
						};
					},
				];
			};
		},
		{
			name: "cardL1Index";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "totalBought";
						type: "u64";
					},
				];
			};
		},
		{
			name: "cardPartner";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "zicOwner";
						type: "pubkey";
					},
					{
						name: "carbonFee";
						type: "u64";
					},
					{
						name: "usdcMint";
						type: "pubkey";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "totalBought";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "providerConfig";
						type: {
							defined: {
								name: "providerConfig";
							};
						};
					},
					{
						name: "partnershipName";
						type: "string";
					},
				];
			};
		},
		{
			name: "cardProviderSettings";
			type: {
				kind: "struct";
				fields: [
					{
						name: "minCardAmount";
						type: "u64";
					},
					{
						name: "maxCardAmount";
						type: "u64";
					},
					{
						name: "feeTiers";
						type: {
							defined: {
								name: "cardFeeMap";
							};
						};
					},
				];
			};
		},
		{
			name: "cardPurchase";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "buyerAddress";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "purchaseAt";
						type: "i64";
					},
				];
			};
		},
		{
			name: "cardPurchaseIntent";
			docs: [
				"A card purchase created via the unified `execute_card_intent` instruction.",
				"",
				"This is a dedicated account, separate from the legacy [`crate::states::CardPurchase`],",
				"so the live production instructions (which derive their PDAs from the global",
				"`Card.index` counter) are completely unaffected.",
				"",
				"PDA seeds: `[SEED_USER_CARD_INTENT, user, intent_id]`",
				"",
				"Uniqueness / replay protection is enforced by the `init` constraint on the PDA:",
				"the same `intent_id` can only be initialized once per user.",
			];
			type: {
				kind: "struct";
				fields: [
					{
						name: "intentId";
						docs: [
							"UUID of the backend intent that created this purchase.",
							"This is the unique key; there is no sequential index.",
						];
						type: {
							array: ["u8", 16];
						};
					},
					{
						name: "buyerAddress";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "purchaseAt";
						type: "i64";
					},
				];
			};
		},
		{
			name: "createL1SilverCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "l1TokenAmount";
						type: "u64";
					},
					{
						name: "l1TokenPriceInUsdMicro";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
				];
			};
		},
		{
			name: "createPartnerSilverCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
				];
			};
		},
		{
			name: "createSilverCardV2Params";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						docs: ["Global card counter + 1; also the seed component for the card purchase PDA."];
						type: "u64";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "feeAmount";
						docs: ["Backend-signed total fee amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "validUntil";
						docs: [
							"Unix timestamp after which the signed quote is no longer valid",
							"(verified via ED25519 signature)",
						];
						type: "i64";
					},
				];
			};
		},
		{
			name: "customFeeMap";
			type: {
				kind: "struct";
				fields: [
					{
						name: "feeMap";
						type: {
							vec: {
								defined: {
									name: "fees";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "deletePartnerCustomFeesParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "customFeeMap";
						type: {
							vec: "pubkey";
						};
					},
				];
			};
		},
		{
			name: "executeCardIntentParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "intentId";
						docs: [
							"UUID bytes of the backend intent (16 bytes). This is the unique key for",
							"the purchase PDA and provides replay protection via the `init` constraint.",
						];
						type: {
							array: ["u8", 16];
						};
					},
					{
						name: "paymentKind";
						docs: ["Direct (USDC) or Swap (Jupiter CPI)."];
						type: {
							defined: {
								name: "paymentKind";
							};
						};
					},
					{
						name: "amount";
						docs: ["Gross USDC amount for Direct. Must be 0 for Swap."];
						type: "u64";
					},
					{
						name: "swapData";
						docs: ["Jupiter CPI data for Swap. Must be empty for Direct."];
						type: "bytes";
					},
					{
						name: "feeAmount";
						docs: ["Backend-signed fee amount in USDC."];
						type: "u64";
					},
					{
						name: "validUntil";
						docs: ["Unix timestamp after which the signed quote is no longer valid."];
						type: "i64";
					},
				];
			};
		},
		{
			name: "feeMap";
			type: {
				kind: "struct";
				fields: [
					{
						name: "tiers";
						type: {
							vec: {
								defined: {
									name: "feeTier";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "feeTier";
			type: {
				kind: "struct";
				fields: [
					{
						name: "minAmount";
						type: "u64";
					},
					{
						name: "maxAmount";
						type: "u64";
					},
					{
						name: "fee";
						type: "u64";
					},
				];
			};
		},
		{
			name: "fees";
			type: {
				kind: "struct";
				fields: [
					{
						name: "tokenAddress";
						type: "pubkey";
					},
					{
						name: "fee";
						type: "u64";
					},
				];
			};
		},
		{
			name: "initCardConfigParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "nativeFee";
						type: "u64";
					},
					{
						name: "nonNativeFee";
						type: "u64";
					},
					{
						name: "revenueFee";
						type: "u64";
					},
					{
						name: "carbonFee";
						type: "u64";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "commissionVault";
						type: "pubkey";
					},
					{
						name: "minCardAmount";
						type: "u64";
					},
					{
						name: "maxCardAmount";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "feeTier";
						type: {
							vec: {
								defined: {
									name: "feeTier";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "initPartnerCardConfigParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "carbonFee";
						type: "u64";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "minCardAmount";
						type: "u64";
					},
					{
						name: "maxCardAmount";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "feeTier";
						type: {
							vec: {
								defined: {
									name: "feeTier";
								};
							};
						};
					},
					{
						name: "partnershipName";
						type: "string";
					},
				];
			};
		},
		{
			name: "l1CarbonCardLoaded";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "tokenFeeAmount";
						type: "u64";
					},
					{
						name: "carbonFeeAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "l1SilverCardCreated";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "tokenFeeAmount";
						type: "u64";
					},
					{
						name: "revenueAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
				];
			};
		},
		{
			name: "loadBlackCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						docs: ["Global card counter + 1; also the seed component for the card purchase PDA."];
						type: "u64";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
					{
						name: "feeAmount";
						docs: ["Backend-signed total fee amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						docs: ["Backend-signed daily card buy limit in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "minCardAmount";
						docs: ["Backend-signed minimum card amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "maxCardAmount";
						docs: ["Backend-signed maximum card amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "validUntil";
						docs: [
							"Unix timestamp after which the signed quote is no longer valid",
							"(verified via ED25519 signature)",
						];
						type: "i64";
					},
				];
			};
		},
		{
			name: "loadCarbonCardV2Params";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						docs: ["Global card counter + 1; also the seed component for the card purchase PDA."];
						type: "u64";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
					{
						name: "feeAmount";
						docs: ["Backend-signed total fee amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "validUntil";
						docs: [
							"Unix timestamp after which the signed quote is no longer valid",
							"(verified via ED25519 signature)",
						];
						type: "i64";
					},
				];
			};
		},
		{
			name: "loadL1CarbonCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "l1TokenAmount";
						type: "u64";
					},
					{
						name: "l1TokenPriceInUsdMicro";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "loadPartnerCarbonCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "partnerCarbonCardLoaded";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "tokenFeeAmount";
						type: "u64";
					},
					{
						name: "carbonFeeAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "partnerSilverCardCreated";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "tokenFeeAmount";
						type: "u64";
					},
					{
						name: "revenueAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swappedAmount";
						docs: ["Amount of USDC received from swap (if swap was performed)"];
						type: "u64";
					},
				];
			};
		},
		{
			name: "paymentKind";
			docs: ["The two payment modes supported by `execute_card_intent`."];
			type: {
				kind: "enum";
				variants: [
					{
						name: "direct";
					},
					{
						name: "swap";
					},
				];
			};
		},
		{
			name: "providerConfig";
			type: {
				kind: "struct";
				fields: [
					{
						name: "minCardAmount";
						type: "u64";
					},
					{
						name: "maxCardAmount";
						type: "u64";
					},
					{
						name: "feeTiers";
						type: {
							defined: {
								name: "feeMap";
							};
						};
					},
				];
			};
		},
		{
			name: "setCardConfigParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "nativeFee";
						type: "u64";
					},
					{
						name: "nonNativeFee";
						type: "u64";
					},
					{
						name: "revenueFee";
						type: "u64";
					},
					{
						name: "carbonFee";
						type: "u64";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "commissionVault";
						type: "pubkey";
					},
					{
						name: "zicOwner";
						type: "pubkey";
					},
					{
						name: "minCardAmount";
						type: "u64";
					},
					{
						name: "maxCardAmount";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "feeTier";
						type: {
							vec: {
								defined: {
									name: "feeTier";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "setPartnerCardConfigParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "carbonFee";
						type: "u64";
					},
					{
						name: "cardVault";
						type: "pubkey";
					},
					{
						name: "revenueVault";
						type: "pubkey";
					},
					{
						name: "zicOwner";
						type: "pubkey";
					},
					{
						name: "minCardAmount";
						type: "u64";
					},
					{
						name: "maxCardAmount";
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						type: "u64";
					},
					{
						name: "feeTier";
						type: {
							vec: {
								defined: {
									name: "feeTier";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "setPartnerCustomFeesParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "customFeeMap";
						type: {
							vec: {
								defined: {
									name: "fees";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "silverCardCreated";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "tokenFeeAmount";
						type: "u64";
					},
					{
						name: "revenueAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swappedAmount";
						docs: ["Amount of USDC received from swap (if swap was performed)"];
						type: "u64";
					},
				];
			};
		},
		{
			name: "silverCardCreatedV2";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "from";
						type: "pubkey";
					},
					{
						name: "sourceToken";
						type: "pubkey";
					},
					{
						name: "amount";
						type: "u64";
					},
					{
						name: "feeAmount";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swappedAmount";
						type: "u64";
					},
				];
			};
		},
		{
			name: "swapAndCreatePartnerSilverCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swapData";
						type: "bytes";
					},
				];
			};
		},
		{
			name: "swapAndCreateSilverCardV2Params";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						docs: ["Global card counter + 1; also the seed component for the card purchase PDA."];
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swapData";
						type: "bytes";
					},
					{
						name: "feeAmount";
						docs: ["Backend-signed total fee amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "validUntil";
						docs: [
							"Unix timestamp after which the signed quote is no longer valid",
							"(verified via ED25519 signature)",
						];
						type: "i64";
					},
				];
			};
		},
		{
			name: "swapAndLoadBlackCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						docs: ["Global card counter + 1; also the seed component for the card purchase PDA."];
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swapData";
						type: "bytes";
					},
					{
						name: "reloadCardId";
						type: "string";
					},
					{
						name: "feeAmount";
						docs: ["Backend-signed total fee amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "dailyCardBuyLimit";
						docs: ["Backend-signed daily card buy limit in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "minCardAmount";
						docs: ["Backend-signed minimum card amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "maxCardAmount";
						docs: ["Backend-signed maximum card amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "validUntil";
						docs: [
							"Unix timestamp after which the signed quote is no longer valid",
							"(verified via ED25519 signature)",
						];
						type: "i64";
					},
				];
			};
		},
		{
			name: "swapAndLoadCarbonCardV2Params";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						docs: ["Global card counter + 1; also the seed component for the card purchase PDA."];
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swapData";
						type: "bytes";
					},
					{
						name: "reloadCardId";
						type: "string";
					},
					{
						name: "feeAmount";
						docs: ["Backend-signed total fee amount in USDC (verified via ED25519 signature)"];
						type: "u64";
					},
					{
						name: "validUntil";
						docs: [
							"Unix timestamp after which the signed quote is no longer valid",
							"(verified via ED25519 signature)",
						];
						type: "i64";
					},
				];
			};
		},
		{
			name: "swapAndLoadPartnerCarbonCardParams";
			type: {
				kind: "struct";
				fields: [
					{
						name: "index";
						type: "u64";
					},
					{
						name: "currency";
						type: "string";
					},
					{
						name: "emailHash";
						type: {
							array: ["u8", 32];
						};
					},
					{
						name: "swapData";
						type: "bytes";
					},
					{
						name: "reloadCardId";
						type: "string";
					},
				];
			};
		},
		{
			name: "tokenFeeEntry";
			type: {
				kind: "struct";
				fields: [
					{
						name: "tokenAddress";
						type: "pubkey";
					},
					{
						name: "fee";
						type: "u64";
					},
				];
			};
		},
		{
			name: "tokenFeeRegistry";
			type: {
				kind: "struct";
				fields: [
					{
						name: "feeMap";
						type: {
							vec: {
								defined: {
									name: "tokenFeeEntry";
								};
							};
						};
					},
				];
			};
		},
		{
			name: "userPurchaseRecord";
			type: {
				kind: "struct";
				fields: [
					{
						name: "userAddress";
						type: "pubkey";
					},
					{
						name: "totalBoughtPerDay";
						type: "u64";
					},
					{
						name: "dateTimeInUnix";
						type: "u64";
					},
				];
			};
		},
	];
	constants: [
		{
			name: "seed";
			type: "string";
			value: '"anchor"';
		},
		{
			name: "seedCardConfig";
			type: "string";
			value: '"card_config"';
		},
		{
			name: "seedIndexL1";
			type: "string";
			value: '"index_account_l1"';
		},
		{
			name: "seedTokenFeeMap";
			type: "string";
			value: '"token_fee_map"';
		},
		{
			name: "seedUserCardIntent";
			type: "string";
			value: '"user_card_intent"';
		},
		{
			name: "seedUserCardPurchase";
			type: "string";
			value: '"user_card_purchase"';
		},
		{
			name: "seedUserPurchaseRecord";
			type: "string";
			value: '"user_purchase_record"';
		},
	];
};
