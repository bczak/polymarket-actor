import { Actor, log } from 'apify';

import { createRpc, DEFAULT_RPC_URL } from './rpc.js';
import { syncEvents } from './sync.js';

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

        const stats = await syncEvents({
            rpc,
            ...plan,
            loadCursor: async () => (await store.getValue(cursorKey))?.lastBlock ?? null,
            saveCursor: (lastBlock) => store.setValue(cursorKey, { lastBlock }),
            // Writes are paid per item, so use one dataset, not both.
            saveItems: (items) => (shared ? shared.pushData(items) : Actor.pushData(items)),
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
        await Actor.exit(`${stats.items} new ${itemName}`);
    } catch (error) {
        await Actor.fail(error.message);
    }
}
