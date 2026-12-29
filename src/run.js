import { Actor, log } from 'apify';

import { createRpc, DEFAULT_RPC_URL } from './rpc.js';
import { syncEvents } from './sync.js';

// Apify charges this event by itself for every item in the run's own dataset, and only there.
const PAID_ITEM_EVENT = 'apify-default-dataset-item';

/**
 * Everything the three Actors have in common: input, saved progress, storage, and the summary.
 * `prepare({ rpc, input })` returns `{ filter, decode, startBlock }`, or null if there is nothing to do yet.
 */
export async function runActor({ stateStore, itemName, lookbackMinutes, prepare }) {
    await Actor.init();
    try {
        // Every input field is optional, so a local run without an input file is fine. Other input errors are not.
        const input = await Actor.getInput().catch((error) => {
            if (error.code === 'NOT_FOUND') return {};
            throw error;
        });
        const { firstRunLookbackMinutes = lookbackMinutes, datasetName, cursorName = 'main', rpcUrl, blocksPerRequest = 100 } = input;

        const rpc = createRpc({ url: rpcUrl || DEFAULT_RPC_URL });
        const plan = await prepare({ rpc, input });
        if (!plan) {
            await Actor.exit('Nothing to do yet');
            return;
        }

        // Named storages outlive the run. That is how the next run knows where to continue.
        const store = await Actor.openKeyValueStore(stateStore);
        const cursorKey = `CURSOR-${cursorName}`;
        const shared = datasetName ? await Actor.openDataset(datasetName) : null;
        const charging = Actor.getChargingManager();
        const isPaid = charging.getPricingInfo().isPayPerEvent;

        const stats = await syncEvents({
            rpc,
            ...plan,
            loadCursor: async () => (await store.getValue(cursorKey))?.lastBlock ?? null,
            saveCursor: (lastBlock) => store.setValue(cursorKey, { lastBlock }),
            // A free run writes to one dataset to save money. A paid run always writes to its own dataset, because only
            // those items are charged, and the named dataset gets a copy first, so nobody pays for unsaved data.
            saveItems: async (items) => {
                await shared?.pushData(items);
                if (isPaid || !shared) await Actor.pushData(items);
            },
            capacity: () => (isPaid ? charging.calculateMaxEventChargeCountWithinLimit(PAID_ITEM_EVENT) : Infinity),
            lookbackMinutes: firstRunLookbackMinutes,
            blocksPerRequest,
            log,
        });

        if (stats.unparsed > 0) log.warning(`${stats.unparsed} ${itemName} could not be fully parsed (parsed: false).`);
        if (Object.keys(stats.notes).some((note) => note.startsWith('unknown contract'))) {
            log.warning('Requests from unknown contracts were skipped. Polymarket may have added a new one.', stats.notes);
        }
        await Actor.setValue('OUTPUT', stats);
        log.info('Done', stats);
        await Actor.exit(stats.limitReached
            ? `${stats.items} new ${itemName}. Stopped at your maximum cost per run. The next run continues from here.`
            : `${stats.items} new ${itemName}`);
    } catch (error) {
        await Actor.fail(error.message);
    }
}
