import { CLARIFICATION_FILTER, createClarificationDecoder } from './clarifications.js';
import { createQuestionReader } from './contracts.js';
import { runActor } from './run.js';

await runActor({
    stateStore: 'polymarket-clarifications-state',
    itemName: 'clarifications',
    lookbackMinutes: 1440,
    prepare: ({ rpc }) => ({ filter: CLARIFICATION_FILTER, decode: createClarificationDecoder(createQuestionReader(rpc)) }),
});
