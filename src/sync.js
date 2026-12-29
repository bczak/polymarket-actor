import { decodeLog, LOG_FILTER } from './decode.js';
import { RangeError } from './rpc.js';

const POLYGON = 137;

// Public RPC endpoints balance over many nodes. One that lags behind returns an empty list instead of an error,
// so stay about 30 seconds behind the finalized block.
const SAFETY_BLOCKS = 20;

// Every storage write costs money on Apify, so save once per several requests. Regular runs save only once.
const REQUESTS_PER_SAVE = 10;
const QUESTIONS_PER_SAVE = 1000;

/** Finds the first block to read on a first run, using the real block time instead of a guess. */
async function firstBlock(rpc, head, lookbackMinutes) {
    if (lookbackMinutes === 0) return head.number + 1;
    const sample = await rpc.block(Math.max(0, head.number - 1000));
    const secondsPerBlock = (head.timestamp - sample.timestamp) / (head.number - sample.number);
    return Math.max(0, head.number - Math.ceil((lookbackMinutes * 60) / secondsPerBlock));
}

/**
 * Reads every finalized block after the saved cursor. Questions are saved before the cursor moves, so a crash
 * can repeat some questions (same `id`s) but can never skip one.
 */
export async function syncQuestions({ rpc, loadCursor, saveCursor, saveQuestions, lookbackMinutes = 10, blocksPerRequest = 100, log = console }) {
    const chainId = await rpc.chainId();
    if (chainId !== POLYGON) throw new Error(`The RPC endpoint is for chain ${chainId}, expected Polygon (${POLYGON}).`);

    const finalized = await rpc.block('finalized');
    const head = await rpc.block(finalized.number - SAFETY_BLOCKS);
    const cursor = await loadCursor();
    let from = cursor == null ? await firstBlock(rpc, head, lookbackMinutes) : cursor + 1;
    const stats = { fromBlock: from, toBlock: head.number, questions: 0, unparsed: 0, unknownRequesters: {} };
    if (cursor == null && from > head.number) await saveCursor(head.number);

    let step = blocksPerRequest;
    let pending = [];
    let requests = 0;
    while (from <= head.number) {
        const to = Math.min(from + step - 1, head.number);
        let logs;
        try {
            logs = await rpc.logs(LOG_FILTER, from, to);
        } catch (error) {
            if (!(error instanceof RangeError) || to === from) throw error;
            step = Math.max(1, Math.floor((to - from + 1) / 2));
            log.warning?.(`The node refused ${to - from + 1} blocks, trying ${step}.`);
            continue;
        }

        for (const entry of logs) {
            if (entry.removed) continue;
            const { question, unknownRequester } = decodeLog(entry);
            if (question) pending.push(question);
            if (unknownRequester) stats.unknownRequesters[unknownRequester] = (stats.unknownRequesters[unknownRequester] ?? 0) + 1;
        }
        from = to + 1;
        requests += 1;

        const finished = from > head.number;
        if (!finished && requests < REQUESTS_PER_SAVE && pending.length < QUESTIONS_PER_SAVE) continue;

        if (pending.length > 0) await saveQuestions(pending);
        await saveCursor(to);
        stats.questions += pending.length;
        stats.unparsed += pending.filter((q) => !q.parsed).length;
        pending = [];
        requests = 0;
    }
    return stats;
}
