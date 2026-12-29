# Rule Clarifications for Polymarket

**Know when the rules of a Polymarket market change.** Polymarket sometimes adds a clarification to a live market, and that text can decide who gets paid. This Actor collects the official clarifications directly from the Polygon blockchain.

*Unofficial tool. Not affiliated with, endorsed by, or sponsored by Polymarket or UMA.*

## What you get

- **Only official clarifications.** In the older Polymarket contract anyone can post an "update" to any question. This Actor checks who created the question and drops everything posted by somebody else.
- **Just the new text.** When Polymarket republishes the complete rules, you get only what was added, plus the complete current rules.
- **All current markets.** Sports, politics, crypto, and everything else in the two Polymarket contracts in use today.
- **No API key and no wallet.**

## Who it is for

- Traders and bots that need to react when rules change
- Researchers who study how prediction markets resolve
- News and alert services

## How to use it

1. Press **Start**. The first run looks back one day and takes about 1 to 2 minutes.
2. Create a [schedule](https://docs.apify.com/platform/schedules), for example every 15 minutes. Each run continues where the last one stopped and returns only new clarifications.
3. Get the results as JSON, CSV, or Excel, through the API, or with a webhook.

Expect roughly 65 clarifications a day. A run with no new clarifications returns an empty dataset, which is normal.

## Example result

```json
{
  "at": "2026-12-29T03:27:19.000Z",
  "title": "Cuba's Moa nickel mine resumes production by...?",
  "text": "This market's title has been updated for clarity.\n\nThis market now reads _\"Cuba's Moa nickel mine resumes production by June 30?\"_",
  "rewritten": false,
  "currentRules": "This market will resolve to \"Yes\" if the Moa Nickel S.A. nickel-cobalt operation …",
  "format": "v2",
  "questionId": "0x014139727d6901cd46ac0dd8d90c541049000000000000000000000000000000"
}
```

| Field | Meaning |
|---|---|
| `id` | Unique ID of the event. Use it to remove duplicates |
| `at` | When it was posted. `null` if your own RPC node does not send block times |
| `title`, `questionId`, `marketId` | The question |
| `text` | The clarification. In the `v2` format: everything added to the original rules so far |
| `rewritten` | `true` if the original rules were changed, not just extended. Then `text` has the full new rules |
| `currentRules` | `v2` format only: the complete rules after this update |
| `ancillaryHash` | Hash of the original question text. Useful to join with other data about the question |
| `format` | `legacy` or `v2` |
| `postedBy`, `transactionHash`, `blockNumber` | Proof on the blockchain |

A question can have several clarifications. The newest one counts.

## Input

All fields are optional.

| Field | Default | Meaning |
|---|---|---|
| `firstRunLookbackMinutes` | `1440` | How far back the very first run looks (one day). Up to 7 days |
| `datasetName` | none | Collect the results of all runs in this named dataset |
| `cursorName` | `main` | Name of your saved progress. Use a new name to start again, or one per schedule |
| `rpcUrl` | free public node | Your own Polygon RPC endpoint, if you want more speed. It is stored encrypted |
| `blocksPerRequest` | `100` | Blocks per request. The free node allows 100 |

## Price

You pay for each clarification. See the **Pricing** tab. If you set a maximum cost per run, the Actor stops before it goes over, and the next run continues from there. You do not miss a clarification and do not pay for one twice.

## Good to know

- Clarifications appear about 30 to 60 seconds after they are posted, plus the time until your next run.
- The Actor reads Polymarket's public contracts on Polygon. Notes that appear only on the website are not included.
- After a crash, a few results can repeat. Remove duplicates by `id`.
- This is information, not financial advice. Always check the market page before you trade.

## Questions and problems

Open an issue in the **Issues** tab. The source code is on [GitHub](https://github.com/bczak/polymarket-actor).
