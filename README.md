# Polymarket New Questions

An [Apify Actor](https://docs.apify.com/actors) that collects **new Polymarket questions with their full rules**, straight from UMA oracle events on the Polygon blockchain.

- **No API key and no scraping.** It reads public blockchain events through a public node.
- **Both question formats.** The old plain-text format and the new JSON format come out in one schema.
- **Continues where it stopped.** Each run starts at the block after the previous run.
- **Does not skip questions.** Data is saved before progress moves forward, so a crash can repeat a question but not lose one.

## Three Actors in this repository

| Actor | What it saves | Folder |
|---|---|---|
| **Polymarket New Questions** (this page) | Every new question with its rules | [root](.) |
| [Rule Clarifications for Polymarket](https://github.com/bczak/polymarket-actor/tree/main/actors/clarifications) | Official clarifications posted later | `actors/clarifications` |
| [Polymarket Question Status](https://github.com/bczak/polymarket-actor/tree/main/actors/status) | Proposed, disputed, and settled answers | `actors/status` |

All three save `ancillaryHash`, so their rows can be [joined](#join-the-three-datasets).

## Contents

[How it works](#how-it-works) · [Quick start](#quick-start) · [Deploy](#deploy) · [Input](#input) · [Output](#output) · [Use the data](#use-the-data) · [Cost](#cost) · [Limits](#limits) · [Troubleshooting](#troubleshooting) · [Development](#development)

## How it works

```mermaid
flowchart LR
    PM(["Polymarket<br/>creates a market"]) --> EV["<b>Polygon contract</b><br/>event with the<br/>full question text"]
    EV --> RUN

    subgraph RUN ["Actor run"]
        direction TB
        F["1. Fetch new events"] --> D["2. Decode both formats"]
        D --> S["3. Save questions"]
        S --> B["4. Save last block"]
    end

    RUN --> DS[("Questions<br/>dataset")]
    DS --> OUT(["Your bot, API,<br/>CSV, or webhook"])
    RUN <-. "where to continue" .-> CUR[("Last block<br/>key-value store")]

    class EV chain
    class F,D,S,B step
    class DS,CUR store
    class PM,OUT plain
    classDef chain fill:#7c3aed,stroke:#5b21b6,color:#ffffff
    classDef step fill:#2563eb,stroke:#1e40af,color:#ffffff
    classDef store fill:#047857,stroke:#065f46,color:#ffffff
    classDef plain fill:#475569,stroke:#334155,color:#ffffff
    style RUN fill:transparent,stroke:#2563eb,stroke-width:2px
```

| Contract on Polygon | Address | Event used |
|---|---|---|
| Polymarket reporter (new format) | `0x53703dd6129d723066b6362510e5ae2fecd48218` | `RequestInitialized` |
| Polymarket UMA adapter (old format) | `0x69c47de9d4d3dad79590d61b9e05918e03775f24` | `QuestionInitialized` |
| UMA managed oracle | `0x2c0367a9db231ddebd88a94b4f6461a6e47c58b1` | `RequestPrice`, only to notice unknown contracts |

The Actor stays 20 blocks (about 30 seconds) behind the last finalized block, because public nodes that lag return an empty list instead of an error.

## Quick start

You need Node.js 22.15 or newer.

```bash
git clone git@github.com:bczak/polymarket-actor.git
cd polymarket-actor
npm ci
npm test
npm start
```

Questions from the last 10 minutes appear in `storage/datasets/default`. Run `npm start` again to get only what is new since then. Delete the `storage` folder to start over.

To change the input locally, create `storage/key_value_stores/default/INPUT.json`:

```json
{ "firstRunLookbackMinutes": 60 }
```

## Deploy

### Option 1: from your computer

```bash
npm install -g apify-cli
apify login
npm run deploy -- questions clarifications status
```

Name one, two, or all three Actors. The script collects the files of each Actor and runs `apify push`, which builds the Docker image on Apify and creates or updates the Actor in your account.

### Option 2: with a button on GitHub

1. Create a token in Apify Console under [Settings > API & Integrations](https://console.apify.com/settings/integrations).
2. In this repository open **Settings > Secrets and variables > Actions** and add it as `APIFY_TOKEN`.
3. Open **Actions > Deploy to Apify > Run workflow** and choose an Actor. The tests run first, then it is deployed.

### After the first deploy

1. Open each Actor in [Apify Console](https://console.apify.com/actors) and press **Start** once. Apify requires one manual run before scheduling.
2. Set `datasetName` to collect all runs in one place: `polymarket-questions`, `polymarket-clarifications`, and `polymarket-status`. For Question Status, also choose the questions dataset.
3. Create a [schedule](https://console.apify.com/schedules) with the cron expression `*/15 * * * *`, add the Actor with the same input, and enable it.
4. Set up an alert for failed runs in the Actor's **Monitoring** tab.

## Input

All fields are optional.

| Field | Default | Meaning |
|---|---|---|
| `firstRunLookbackMinutes` | `10` | How far back the very first run looks, up to 1440. `0` starts from now |
| `datasetName` | none | Collect all runs in this named dataset, **instead of** the run's own dataset. If the Actor has a price, results are in both |
| `cursorName` | `main` | Name of the saved progress. Use a different one for every schedule |
| `rpcUrl` | free dRPC node | Your own Polygon RPC endpoint. Stored encrypted, because it can contain a key |
| `blocksPerRequest` | `100` | Blocks per request. The free node allows 100 |

## Output

One dataset item per question. Long texts are shortened here:

```json
{
  "id": "0x0155219dad576d3d3fbbbd5fc8c5de6f9d000000000000000000000000000000:1798510132",
  "format": "v2",
  "questionId": "0x0155219dad576d3d3fbbbd5fc8c5de6f9d000000000000000000000000000000",
  "ancillaryHash": "0x…",
  "marketId": "8105196",
  "title": "Derrick Jones Jr.: Rebounds O/U 4.5",
  "description": "In the upcoming NBA game between Timberwolves and Nuggets, …",
  "outcomes": [
    { "price": 0, "name": "No" },
    { "price": 1, "name": "Yes" },
    { "price": 0.5, "name": "50-50" }
  ],
  "parsed": true,
  "askedAt": "2026-12-29T02:08:52.000Z",
  "requestTimestamp": 1798510132,
  "requester": "0x53703dd6129d723066b6362510e5ae2fecd48218",
  "rewardRaw": "800000",
  "bondRaw": "250000000",
  "currency": "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174",
  "livenessSeconds": 900,
  "ancillaryText": "{\"type\":1,\"title\":\"Derrick Jones Jr.: Rebounds O/U 4.5\", …",
  "ancillaryHex": null,
  "blockNumber": 99869733,
  "transactionHash": "0xf287637018b65de4f992bbb0db284005b92139a9dcd6e95a550d7088e64ec500",
  "logIndex": 119
}
```

| Field | Meaning |
|---|---|
| `id` | `questionId:requestTimestamp`. Use it to remove duplicates |
| `format` | `v2` (JSON) or `legacy` (plain text) |
| `ancillaryHash` | Key to join a question with its clarifications and statuses |
| `marketId` | Integration ID from the question text, or `null` |
| `outcomes` | The price the oracle reports for each answer, and the name of the answer |
| `parsed` | `false` if the title, rules, or outcomes could not be read. `ancillaryText` still has everything |
| `askedAt` | When the question was sent to the oracle. **Not** the date the market ends |
| `rewardRaw`, `bondRaw` | Amounts in the smallest token unit. `currency` is the token. For USDC.e divide by 1,000,000, so the bond above is 250 USDC.e |
| `livenessSeconds` | How long a proposed answer can be disputed. `null` for the old format |
| `ancillaryText` | The exact text stored by the oracle. Together with `requester` and `requestTimestamp` it identifies the request |
| `ancillaryHex` | The raw bytes, only if they are not valid UTF-8 text |

Every run also saves a summary (block range, number of items, notes) under the key `OUTPUT` in its key-value store.

## Use the data

Replace `USERNAME` with your Apify username.

**Questions from the last successful run** (only if `datasetName` is not set):

```bash
curl -H "Authorization: Bearer $APIFY_TOKEN" \
  "https://api.apify.com/v2/acts/USERNAME~polymarket-questions/runs/last/dataset/items?status=SUCCEEDED"
```

**Newest 100 questions from the shared dataset, in JavaScript:**

```js
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
const { items } = await client
    .dataset('USERNAME/polymarket-questions')
    .listItems({ desc: true, limit: 100 });

const questions = [...new Map(items.map((q) => [q.id, q])).values()];
```

### Join the three datasets

```js
const read = async (name) => (await client.dataset(`USERNAME/${name}`).listItems({ desc: true, limit: 1000 })).items;
const [questions, clarifications, statuses] = await Promise.all(
    ['polymarket-questions', 'polymarket-clarifications', 'polymarket-status'].map(read),
);

const combined = questions.map((question) => ({
    ...question,
    // Newest first, so the first match is the current one.
    clarification: clarifications.find((c) => c.ancillaryHash === question.ancillaryHash)?.text ?? null,
    status: statuses.find((s) => s.ancillaryHash === question.ancillaryHash) ?? null,
}));
```

Questions saved before version 0.1.3 have no `ancillaryHash`. For those, calculate the keccak256 hash of `ancillaryText`.

## Cost

Measured on Apify in December 2026 with 512 MB of memory:

| What | Price |
|---|---|
| Compute, one run of 5 to 7 seconds | about $0.00015 to $0.0002 |
| Saving 1,000 questions | $0.005 |
| One write of progress or run summary | $0.00005 |

Estimates per month, without storage of the named datasets:

| Actor | Rows a day | Every 15 minutes |
|---|---|---|
| New Questions | about 15,000 | about $3 |
| Question Status, all statuses | about 23,000 to 28,000 | about $4.50 to $5 |
| Rule Clarifications | about 65 | about $1, or $0.25 if it runs hourly |

Busy months can have twice as many questions.

## Limits

- **New questions only.** Statuses and results come from the Question Status Actor.
- **The rules can change later.** Polymarket can add clarifications that decide the outcome. Check the Rule Clarifications Actor before you propose or bet.
- **No end date, tags, or market link.** The end date is often mentioned in `description`.
- **UMA markets only.** Markets that do not use the UMA oracle are not in this feed.
- **Polymarket only.** Other platforms run copies of these contracts and emit the same events. They are left out on purpose.
- **Test questions.** Polymarket occasionally sends test questions to the real oracle, and they appear here too.
- **Storage grows.** Expect roughly 15,000 questions a day. A named dataset is kept until you delete it, so watch your Apify usage.

## Troubleshooting

| What you see | What to do |
|---|---|
| `0 new questions` | Normal if nothing was asked since the last run |
| Warning about unknown contracts | Polymarket has probably added a contract. Add it in `src/decode.js` |
| Warning about questions that could not be parsed | The text format has changed. Look at items with `parsed: false` and update the parser |
| `HTTP 429` or timeouts after all retries | The free node is overloaded. The next run continues from the same block, or set your own `rpcUrl` |
| `expected Polygon (137)` | `rpcUrl` points to another network |
| Duplicates | A run crashed or two runs overlapped. Remove duplicates by `id`, and give every schedule its own `cursorName` |

## Development

```text
.actor/                      Apify settings of New Questions
actors/clarifications/       Apify settings and README of Rule Clarifications
actors/status/               Apify settings and README of Question Status
scripts/                     Collects the files of one Actor and deploys it
src/main*.js                 Start file of each Actor
src/run.js                   Shared: input, storages, saved progress
src/sync.js                  Shared: reads blocks in chunks, saves items, then progress
src/rpc.js                   Shared: Polygon RPC client with retries
src/decode.js                Contract addresses and question formats
src/clarifications.js        Clarification events and the check of who posted them
src/statuses.js              Proposal, dispute, and result events
src/contracts.js             Reads the original question from the contracts
test/                        Tests on real captured events. They need no network
```

```bash
npm test                                          # tests
npm run start:clarifications                      # run the other two locally
npm run start:status
scripts/stage.sh status /tmp/status-actor         # see exactly what is deployed
```
