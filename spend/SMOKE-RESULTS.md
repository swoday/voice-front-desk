# Phase 0 smoke results (7 Dec 2026)

All calls went through the spend guard (bucket phase0_smoke, cap 0.50 USD). Evidence files are in spend/smoke/ (secrets redacted, audio never stored). Every number below comes from the ledger or the evidence files.

## Ledger total

Spent 0.0769363 USD of the 0.50 USD bucket and of the 10.00 USD credit. 8 paid calls. 0 refusals. No usage guideline violation fee was seen.

| Check | Cost (USD) | How the cost was obtained |
|---|---|---|
| 1 Text call, grok-4.3 | 0.0008381 | Measured: usage.cost_in_usd_ticks, equal to our computed figure |
| 2 Function call round trip, turn 1 | 0.00074935 | Measured (ticks) |
| 2 Function call round trip, turn 2 | 0.00069185 | Measured (ticks) |
| 3 Realtime voice session A, ephemeral token, tool | 0.036 | Computed at the duration rule, 23.76 s open, 1 text item. Under the push-to-talk rule it would be about 0.0147 (7.33 s of audio out). Ledgered at the higher figure. |
| 4 Token expiry test (10 s token) | 0.0306667 | Computed at the duration rule, 16.19 s open, 2 text items |
| Extra: reasoning_effort low | 0.0005781 | Measured (ticks) |
| Extra: default reasoning repeat | 0.0007456 | Measured (ticks) |
| Extra: voice session C, API key header | 0.0066667 | Computed, 1.83 s open, 1 text item |

The realtime API returns no cost field (response.done usage is all zeros), so voice costs are computed from the documented rate and must be reconciled by hand against the console usage page. Text costs are measured: our price table reproduced the API's own cost figure exactly on every call.

## What was learned

- Ephemeral token expiry does NOT end an open session. A token with a 10 s lifetime (granted 9.6 s) let an open session carry on and answer a second turn 6 s after expiry. An expired token is refused for a new connection (HTTP 401). So a token only gates connecting, not session length. Session length must be capped by the party that holds the connection.
- Ephemeral client secrets can be created with a 10 s lifetime. Creation took 112 ms and no charge was visible for it.
- Browser-style auth works: the token goes in the WebSocket subprotocol as xai-client-secret.<token>. API key header auth works too (connect in 199 to 443 ms).
- session.update with a function tool worked. The model called get_studio_info with valid JSON arguments 0.36 s after response.create. After the tool result was returned, the spoken answer started about 2.2 s later.
- Audio comes back faster than real time: 7.3 s of speech in under 0.5 s. A text-driven session can therefore be closed within seconds. Idle time is the cost risk: session A stayed open about 20 s longer than needed because of a test-script wait bug (fixed by adding a history-aware waiter).
- turn_detection {type: null} is accepted and reported back as client_controlled.
- output_modalities ['text'] was accepted without error but audio was still produced and no text deltas arrived. Text-only realtime output is not confirmed. Use the chat API for text runs.
- grok-4.3 spends most of its cost on reasoning tokens: a 9-token reply carried 167 to 271 reasoning tokens. reasoning_effort 'low' was accepted and gave 167 reasoning tokens against 234 to 271 by default. Three samples only, so this is an indication, not a proof.
- Text latency: 4.0 s for a plain call, 2.7 s then 1.3 s for the function-call turns.
- Cost scale: these were tiny prompts (218 tokens, 128 of them cached), so about 0.0006 to 0.0008 USD per request. The plan's 0.03 USD per case assumption was not tested at realistic prompt size. Phase 6 will measure real cases.
