import { Actor, log } from 'apify';

import { createQuestionReader } from './contracts.js';
import { runActor } from './run.js';
import { createStatusDecoder, STATUS_FILTER } from './statuses.js';

await runActor({
    stateStore: 'polymarket-status-state',
    itemName: 'status changes',
    lookbackMinutes: 10,
    async prepare({ rpc, input }) {
        const options = { questions: createQuestionReader(rpc), statuses: input.statuses };
        if (!input.questionsDataset) return { filter: STATUS_FILTER, decode: createStatusDecoder(options) };

        // The questions Actor saves every question from its first block on. So "is this question in the dataset?" is the
        // same as "was it asked after the first saved one?", and there is no need to read (and pay for) the whole dataset.
        const dataset = await Actor.openDataset(input.questionsDataset);
        const [first] = (await dataset.getData({ limit: 1 })).items;
        if (!first) {
            log.warning('The questions dataset is empty, so there is nothing to follow yet.');
            return null;
        }
        log.info(`Following questions asked since ${first.askedAt}`);
        return {
            filter: STATUS_FILTER,
            decode: createStatusDecoder({ ...options, since: first.requestTimestamp }),
            startBlock: first.blockNumber,
        };
    },
});
