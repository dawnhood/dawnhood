# Dawnhood

A new dawn, on chain. Rug-check any Pons token on Robinhood Chain, then let an AI agent with its own key trade only inside rules you sign. Every move, and every refusal, is a signed receipt that anyone can check.

Website: https://dawnhood.xyz · App: https://dawnhood.xyz/app · Docs: https://dawnhood.xyz/docs

## What is in this repo

- `site/`: the website and app (static files, plus the Cloudflare Pages worker for the /api relays, the Telegram helper and /mcp)
- `engine/`: the Dawnhood engine (REST API, the read-only MCP server, the Dawn Seal signer)
- `tests/`: the agent key, X-ray and end-to-end tests

## Check each claim in the code

- **Rug check and Proof Score:** `site/assets/js/lib/xray.js` and `lib/score.js`. Nine weighted checks, 100 points, every line linked to its evidence on the explorer. A check that cannot be read is left out of the score and marked unknown.
- **The agent key:** `site/assets/js/lib/agent-key.js`. Made with `crypto.getRandomValues` in the browser, sealed with your passphrase (PBKDF2-SHA256, 600,000 rounds, then AES-256-GCM) and stored only on your device. It is never sent to a server.
- **Rules before every signature:** `site/assets/js/app-agent.js` (daily cap, cap per move, allow-list) and `app-shield.js` (Rug Shield: creator holding, early-buyer cluster, creator tax, holders, top 10, token age).
- **Receipt Chain:** canonical JSON signed with EIP-191 by the agent key. Each receipt carries `n` and `prev` (the keccak-256 of the previous receipt's signed text). Check one receipt or a whole log at https://dawnhood.xyz/verify, or offline with `site/dawn-verify.html` (one file, fetches nothing).
- **Dawn Seal:** `"Dawnhood seal\n"` + canonical JSON, signed by the published seal address (https://dawnhood.xyz/api/seal/key). Snapshots while the site is live.
- **Open Book:** every dev and team wallet is listed in `site/config.js` (`devWallets`) and shown at https://dawnhood.xyz/token with its live balance and last moves. Rule on each: No lock. This wallet may sell at any time. Every move is public.

## API and MCP

- REST (JSON, no key for reads): https://dawnhood.xyz/api, documented at https://dawnhood.xyz/docs
- MCP (read-only, JSON-RPC 2.0 over HTTP POST): https://dawnhood.xyz/mcp, seven tools: balance, tx, token, plans, stats, xray, seal

## Tests

Each test file starts with its usage line. They need Node 22; the key test also uses `viem` as an independent reference (`npm i viem`).

## License

MIT. Provided as it is. Dawnhood never holds funds. Times are UTC.
