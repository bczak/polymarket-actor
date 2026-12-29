# Polymarket Rule Clarifications

Collects **official rule clarifications** of Polymarket questions, straight from the Polygon blockchain. A clarification can decide how a market resolves, so read it before you propose or trade.

It works together with [Polymarket New Questions](https://github.com/bczak/polymarket-actor) and Polymarket Question Status, but does not need them. It covers all questions of the two current Polymarket contracts, also older ones.

## Only official clarifications

The old Polymarket contract lets **anyone** post an update to any question. This Actor asks the contract who created the question and drops every update from somebody else. The number of dropped updates is in the run log under `not posted by the question creator`.

## Output

| Field | Meaning |
|---|---|
| `id` | Unique ID of the event. Use it to remove duplicates |
| `at` | When it was posted. `null` if your own RPC node does not send block times |
| `ancillaryHash` | **Join key.** Same value as in the other two Actors |
| `questionId`, `marketId`, `title` | The question |
| `text` | The clarification. In the new format: everything added to the original rules so far |
| `rewritten` | `true` if the original rules were changed, not just extended. Then `text` has the full new rules |
| `currentRules` | New format only: the complete rules after this update |
| `format` | `legacy` or `v2` |
| `postedBy` | Address that posted it |

A question can have several clarifications. The newest one counts.

## Input

All fields are optional.

| Field | Default | Meaning |
|---|---|---|
| `firstRunLookbackMinutes` | `1440` | How far back the very first run looks (one day) |
| `datasetName` | none | Save to this named dataset instead of the run's own dataset |
| `cursorName` | `main` | Name of the saved progress. Use a different one for every schedule |
| `rpcUrl` | free dRPC node | Your own Polygon RPC endpoint |
| `blocksPerRequest` | `100` | Blocks per request. The free node allows 100 |

Expect roughly 65 clarifications a day.
