import { decodeEventLog, hexToString, parseAbi } from 'viem';

import { LEGACY_ADAPTER, logFilter, parseV2Text, V2_REPORTER } from './decode.js';
import { eventFields } from './event-fields.js';

const abi = parseAbi([
    'event AncillaryDataUpdated(bytes32 indexed questionID, address indexed owner, bytes update)',
    'event RequestRulesUpdated(bytes32 indexed requestId, uint256 indexed timestamp, address indexed updater, bytes updatedRules)',
]);

export const CLARIFICATION_FILTER = logFilter(abi);

/** The new format sends the complete rules again. Returns only the added part, or everything if the old text changed. */
export function addedText(before, after) {
    if (before && after?.startsWith(before)) return { text: after.slice(before.length).trim(), rewritten: false };
    return { text: after, rewritten: true };
}

export function createClarificationDecoder(questions) {
    return async function decodeClarifications(logs) {
        const items = [];
        const notes = {};
        for (const log of logs) {
            const { eventName, args } = decodeEventLog({ abi, data: log.data, topics: log.topics });
            const isV2 = eventName === 'RequestRulesUpdated';
            if (log.address.toLowerCase() !== (isV2 ? V2_REPORTER : LEGACY_ADAPTER)) continue;

            const questionId = isV2 ? args.requestId : args.questionID;
            const postedBy = (isV2 ? args.updater : args.owner).toLowerCase();
            const question = await (isV2 ? questions.v2 : questions.legacy)(questionId);

            // The old contract lets ANYONE post an update to any question. Only the creator's updates are official.
            if (postedBy !== question.creator) {
                notes['not posted by the question creator'] = (notes['not posted by the question creator'] ?? 0) + 1;
                continue;
            }

            const update = hexToString(isV2 ? args.updatedRules : args.update);
            const rules = isV2 ? parseV2Text(update) : null;
            const change = isV2 ? addedText(question.description, rules.description ?? update) : { text: update.trim(), rewritten: false };
            items.push({
                ...eventFields(log),
                format: isV2 ? 'v2' : 'legacy',
                questionId,
                ancillaryHash: question.ancillaryHash,
                marketId: question.marketId,
                title: question.title,
                text: change.text,
                rewritten: change.rewritten,
                currentRules: isV2 ? rules.description ?? update : null,
                postedBy,
                parsed: Boolean(question.title && change.text),
            });
        }
        return { items, notes };
    };
}
