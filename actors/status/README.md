# Polymarket Question Status

Follows Polymarket questions and saves a row every time an answer is **proposed**, **disputed**, or **finally settled**. It reads the Polygon blockchain directly.

## Follow the questions you collected

Set `questionsDataset` to the dataset of [Polymarket New Questions](https://github.com/bczak/polymarket-actor). The Actor then follows the questions from that dataset, starting with the first one, and leaves out everything older. It reads only the first row, so this costs almost nothing.

Leave `questionsDataset` empty to follow all questions.

## Statuses

| `status` | Meaning |
|---|---|
| `proposed` | Somebody proposed an answer. It can be disputed until `disputableUntil` |
| `disputed` | Somebody disputed that answer. The question is usually asked again, so more rows follow |
| `settled` | **Final.** The Polymarket contract accepted this answer |

After a dispute, the oracle also settles the old, replaced request. That has no effect on the market, so it is **not** reported as `settled`.

## Output

| Field | Meaning |
|---|---|
| `id` | Unique ID of the event. Use it to remove duplicates |
| `status`, `at` | What happened and when. `at` is `null` if your own RPC node does not send block times |
| `ancillaryHash` | **Join key.** Same value as in the other two Actors |
| `questionId` | ID of the question. `null` for `proposed` and `disputed` in the new format, because those events do not contain it |
| `outcome`, `price` | The answer, and its oracle price. `Too early` means the question cannot be answered yet |
| `disputableUntil` | End of the dispute window. Only for `proposed` |
| `proposer`, `disputer` | Addresses, or `null` |
| `title`, `marketId`, `format`, `requestTimestamp` | The question |

The dataset is a history: one question has several rows. Its current status is the newest row.

## Input

All fields are optional.

| Field | Default | Meaning |
|---|---|---|
| `questionsDataset` | none | Follow only the questions in this dataset |
| `statuses` | all three | Which rows to save. Leave out what you do not need to save money |
| `firstRunLookbackMinutes` | `10` | Used only without `questionsDataset` |
| `datasetName` | none | Save to this named dataset instead of the run's own dataset |
| `cursorName` | `main` | Name of the saved progress. Use a different one for every schedule |
| `rpcUrl` | free dRPC node | Your own Polygon RPC endpoint |
| `blocksPerRequest` | `100` | Blocks per request. The free node allows 100 |

## Limits

- Results that a Polymarket admin sets by hand are not reported.
- All questions together produce roughly 23,000 to 28,000 rows a day.
