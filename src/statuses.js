import { decodeEventLog, formatUnits, hexToString, keccak256, minInt256, parseAbi, zeroAddress } from 'viem';

import { KNOWN_REQUESTERS, LEGACY_ADAPTER, logFilter, ORACLE, parseLegacyText, parseV2Text, V2_REPORTER } from './decode.js';
import { eventFields } from './event-fields.js';

export const STATUSES = ['proposed', 'disputed', 'settled'];

const abi = parseAbi([
    'event ProposePrice(address indexed requester, address indexed proposer, bytes32 identifier, uint256 timestamp, bytes ancillaryData, int256 proposedPrice, uint256 expirationTimestamp, address currency)',
    'event DisputePrice(address indexed requester, address indexed proposer, address indexed disputer, bytes32 identifier, uint256 timestamp, bytes ancillaryData, int256 proposedPrice)',
    'event Settle(address indexed requester, address indexed proposer, address indexed disputer, bytes32 identifier, uint256 timestamp, bytes ancillaryData, int256 price, uint256 payout)',
    'event RequestResolved(bytes32 indexed requestId, uint256 indexed requestTimestamp, int256 outcome)',
    'event QuestionResolved(bytes32 indexed questionID, int256 indexed settledPrice, uint256[] payouts)',
]);

export const STATUS_FILTER = logFilter(abi);

/** Turns an oracle price into the name of the answer. The lowest possible number means "too early to answer". */
export function readOutcome(price, outcomes) {
    if (price === minInt256) return { price: null, outcome: 'Too early' };
    const value = Number(formatUnits(price, 18));
    return { price: value, outcome: outcomes?.find((o) => Number(o.price) === value)?.name ?? null };
}

const address = (value) => (!value || value === zeroAddress ? null : value.toLowerCase());

/**
 * `since` leaves out questions asked before that time (Unix seconds).
 *
 * "settled" comes from the Polymarket contracts (RequestResolved, QuestionResolved), not from the oracle's own Settle
 * event: after a dispute the question is asked again, and the old request is later settled without any effect.
 */
export function createStatusDecoder({ questions, since = 0, statuses = STATUSES }) {
    return async function decodeStatuses(logs) {
        const items = [];
        const notes = {};
        let settle = null;

        const add = (log, status, item) => {
            if (!statuses.includes(status)) return;
            if (item.requestTimestamp < since) {
                notes['older question'] = (notes['older question'] ?? 0) + 1;
                return;
            }
            items.push({ ...eventFields(log), status, ...item, parsed: Boolean(item.title && item.outcome) });
        };

        const ordered = logs.toSorted((a, b) => Number(a.blockNumber) - Number(b.blockNumber) || Number(a.logIndex) - Number(b.logIndex));
        for (const log of ordered) {
            const { eventName, args } = decodeEventLog({ abi, data: log.data, topics: log.topics });
            const source = log.address.toLowerCase();

            if (eventName === 'RequestResolved' && source === V2_REPORTER) {
                // The contract emits this right after the oracle's Settle, which has the text and the proposer.
                const match = settle?.transactionHash === log.transactionHash && settle.args.timestamp === args.requestTimestamp
                    && settle.args.price === args.outcome ? settle.args : null;
                const text = match ? parseV2Text(hexToString(match.ancillaryData)) : await questions.v2(args.requestId);
                settle = null;
                add(log, 'settled', {
                    format: 'v2',
                    questionId: args.requestId,
                    ancillaryHash: match ? keccak256(match.ancillaryData) : text.ancillaryHash,
                    marketId: text.marketId,
                    title: text.title,
                    requestTimestamp: Number(args.requestTimestamp),
                    ...readOutcome(args.outcome, text.outcomes),
                    proposer: address(match?.proposer),
                    disputer: address(match?.disputer),
                    disputableUntil: null,
                });
                continue;
            }

            if (eventName === 'QuestionResolved' && source === LEGACY_ADAPTER) {
                if (!statuses.includes('settled')) continue;
                const question = await questions.legacy(args.questionID);
                add(log, 'settled', {
                    format: 'legacy',
                    questionId: args.questionID,
                    ancillaryHash: args.questionID,
                    marketId: question.marketId,
                    title: question.title,
                    requestTimestamp: question.requestTimestamp,
                    ...readOutcome(args.settledPrice, question.outcomes),
                    proposer: null,
                    disputer: null,
                    disputableUntil: null,
                });
                continue;
            }

            if (source !== ORACLE || !KNOWN_REQUESTERS.has(args.requester?.toLowerCase())) continue;
            if (eventName === 'Settle') {
                settle = { transactionHash: log.transactionHash, args };
                continue;
            }

            const isV2 = args.requester.toLowerCase() === V2_REPORTER;
            const text = (isV2 ? parseV2Text : parseLegacyText)(hexToString(args.ancillaryData));
            const ancillaryHash = keccak256(args.ancillaryData);
            const isProposal = eventName === 'ProposePrice';
            add(log, isProposal ? 'proposed' : 'disputed', {
                format: isV2 ? 'v2' : 'legacy',
                // The new format has its own IDs, and these two events do not carry them. Join by ancillaryHash.
                questionId: isV2 ? null : ancillaryHash,
                ancillaryHash,
                marketId: text.marketId,
                title: text.title,
                requestTimestamp: Number(args.timestamp),
                ...readOutcome(args.proposedPrice, text.outcomes),
                proposer: address(args.proposer),
                disputer: address(args.disputer),
                disputableUntil: isProposal ? new Date(Number(args.expirationTimestamp) * 1000).toISOString() : null,
            });
        }
        return { items, notes };
    };
}
