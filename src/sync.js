import { RangeError } from './rpc.js';

const POLYGON = 137;

// Public RPC endpoints balance over many nodes. One that lags behind returns an empty list instead of an error,
// so stay about 30 seconds behind the finalized block.
const SAFETY_BLOCKS = 20;

// Every storage write costs money on Apify, so save once per several requests. Regular runs save only once.
const REQUESTS_PER_SAVE = 10;
const ITEMS_PER_SAVE = 1000;

/** Finds the first block to read on a first run, using the real block time instead of a guess. */
async function blockBefore(rpc, head, minutes) {
    if (minutes === 0) return head.number + 1;
    const sample = await rpc.block(Math.max(0, head.number - 1000));
    const secondsPerBlock = (head.timestamp - sample.timestamp) / (head.number - sample.number);
    return Math.max(0, head.number - Math.ceil((minutes * 60) / secondsPerBlock));
}

/**
 * Reads every finalized block after the saved cursor. Items are saved before the cursor moves, so a crash
 * can repeat some items (same `id`s) but can never skip one.
 *
 * `decode(logs)` gets the events of whole blocks and returns `{ items, notes }`, where `notes` counts what was left out.
 * A first run starts at `startBlock`, or `lookbackMinutes` ago if there is none.
 * `capacity()` says how many more items the user is willing to pay for.
 */
export async function syncEvents({ rpc, filter, decode, loadCursor, saveCursor, saveItems, capacity = () => Infinity, startBlock = null, lookbackMinutes = 10, blocksPerRequest = 100, log = console }) {
    const chainId = await rpc.chainId();
    if (chainId !== POLYGON) throw new Error(`The RPC endpoint is for chain ${chainId}, expected Polygon (${POLYGON}).`);

    const finalized = await rpc.block('finalized');
    const head = await rpc.block(finalized.number - SAFETY_BLOCKS);
    const cursor = await loadCursor();
    let from = cursor == null ? startBlock ?? await blockBefore(rpc, head, lookbackMinutes) : cursor + 1;
    const stats = { fromBlock: from, toBlock: head.number, items: 0, unparsed: 0, limitReached: false, notes: {} };
    if (cursor == null && from > head.number) await saveCursor(from - 1);

    let step = blocksPerRequest;
    let pending = [];
    let requests = 0;
    while (from <= head.number) {
        const to = Math.min(from + step - 1, head.number);
        let logs;
        try {
            logs = await rpc.logs(filter, from, to);
        } catch (error) {
            if (!(error instanceof RangeError) || to === from) throw error;
            step = Math.max(1, Math.floor((to - from + 1) / 2));
            log.warning?.(`The node refused ${to - from + 1} blocks, trying ${step}.`);
            continue;
        }

        const { items, notes = {} } = await decode(logs.filter((entry) => !entry.removed));
        pending.push(...items);
        for (const [note, count] of Object.entries(notes)) stats.notes[note] = (stats.notes[note] ?? 0) + count;
        from = to + 1;
        requests += 1;

        const finished = from > head.number;
        if (!finished && requests < REQUESTS_PER_SAVE && pending.length < ITEMS_PER_SAVE) continue;

        let savedUpTo = to;
        const room = capacity();
        if (pending.length > room) {
            // Stop before the first block that does not fit completely. The next run starts with that block, so the
            // user neither misses an item nor pays for one twice.
            savedUpTo = pending[room].blockNumber - 1;
            pending = pending.filter((item) => item.blockNumber <= savedUpTo);
            stats.limitReached = true;
        }

        if (pending.length > 0) await saveItems(pending);
        await saveCursor(savedUpTo);
        stats.items += pending.length;
        stats.unparsed += pending.filter((item) => !item.parsed).length;
        if (stats.limitReached) break;
        pending = [];
        requests = 0;
    }
    return stats;
}
