import { Actor, log } from 'apify';

import { createRpc, DEFAULT_RPC_URL } from './rpc.js';
import { syncQuestions } from './sync.js';

await Actor.init();
try {
    // Every input field is optional, so a local run without an input file is fine. Other input errors are not.
    const input = await Actor.getInput().catch((error) => {
        if (error.code === 'NOT_FOUND') return {};
        throw error;
    });
    const { firstRunLookbackMinutes = 10, datasetName, cursorName = 'main', rpcUrl, blocksPerRequest = 100 } = input;

    // Named storages outlive the run. That is how the next run knows where to continue.
    const store = await Actor.openKeyValueStore('polymarket-questions-state');
    const cursorKey = `CURSOR-${cursorName}`;
    const shared = datasetName ? await Actor.openDataset(datasetName) : null;

    const stats = await syncQuestions({
        rpc: createRpc({ url: rpcUrl || DEFAULT_RPC_URL }),
        loadCursor: async () => (await store.getValue(cursorKey))?.lastBlock ?? null,
        saveCursor: (lastBlock) => store.setValue(cursorKey, { lastBlock }),
        // Writes are paid per item, so use one dataset, not both.
        saveQuestions: (questions) => (shared ? shared.pushData(questions) : Actor.pushData(questions)),
        lookbackMinutes: firstRunLookbackMinutes,
        blocksPerRequest,
        log,
    });

    if (stats.unparsed > 0) log.warning(`${stats.unparsed} questions could not be fully parsed (parsed: false).`);
    if (Object.keys(stats.unknownRequesters).length > 0) {
        log.warning('Requests from unknown contracts were skipped. Polymarket may have added a new one.', stats.unknownRequesters);
    }
    await Actor.setValue('OUTPUT', stats);
    log.info('Done', stats);
    await Actor.exit(`${stats.questions} new questions`);
} catch (error) {
    await Actor.fail(error.message);
}
