import { decodeQuestions, QUESTION_FILTER } from './decode.js';
import { runActor } from './run.js';

await runActor({
    stateStore: 'polymarket-questions-state',
    itemName: 'questions',
    lookbackMinutes: 10,
    prepare: () => ({ filter: QUESTION_FILTER, decode: decodeQuestions }),
});
