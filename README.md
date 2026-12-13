# Proof Before Pay

Browser-based invoice review demo for the Cognizant Open Agentic Web challenge.
Synthetic data only; deterministic rules calculate amounts; the agent retrieves
and explains evidence. Nothing is approved or paid.

## Run locally
`python3 -m http.server 8090` then open http://localhost:8090/
Click **Run demo**, switch receipt snapshot 1 → 2 to see INV-01 go from
$160 eligible / $40 pending to $200 eligible. Duplicate INV-01 adds $0;
INV-02 ($60) stays blocked (missing PO-9999).

## Agent (BYOK)
Ask the assistant e.g. "Why is invoice INV-01 on hold?" It calls read-only
tools `website_check_invoice`, `website_list_exceptions`,
`website_get_review_state`. Bring your own API key in AI model settings
(e.g. OpenRouter `https://openrouter.ai/api/v1` with a free tools-capable
model). Judges pay for their own model usage; no key is bundled.

## Tests
`node tests/review.test.mjs` — 7 acceptance cases.

Runtime reused from cognizant-ai-labs/agentic-web example (see runtime/LICENSE.txt).
