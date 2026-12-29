import { decodeEventLog, encodeEventTopics, hexToString, keccak256, parseAbi, stringToHex } from 'viem';

export const ORACLE = '0x2c0367a9db231ddebd88a94b4f6461a6e47c58b1';
export const LEGACY_ADAPTER = '0x69c47de9d4d3dad79590d61b9e05918e03775f24';
export const V2_REPORTER = '0x53703dd6129d723066b6362510e5ae2fecd48218';

export const KNOWN_REQUESTERS = new Set([LEGACY_ADAPTER, V2_REPORTER]);

// The two *Initialized events fire only when a question is first asked. RequestPrice also fires when a
// question is asked again after a dispute, so it is used only to notice requesters we don't know.
const abi = parseAbi([
    'event RequestPrice(address indexed requester, bytes32 identifier, uint256 timestamp, bytes ancillaryData, address currency, uint256 reward, uint256 finalFee)',
    'event QuestionInitialized(bytes32 indexed questionID, uint256 indexed requestTimestamp, address indexed creator, bytes ancillaryData, address rewardToken, uint256 reward, uint256 proposalBond)',
    'event RequestInitialized(bytes32 indexed requestId, uint256 indexed requestTimestamp, address indexed oracleInitializer, bytes32 priceIdentifier, bytes requestRules, address rewardCurrency, uint256 reward, uint256 proposalBond, uint64 liveness, uint256 manualRerequestsRemaining)',
]);

/** Filter for eth_getLogs: the three contracts above and only the events in `events`. */
export const logFilter = (events) => ({
    address: [ORACLE, LEGACY_ADAPTER, V2_REPORTER],
    topics: [events.map((event) => encodeEventTopics({ abi: [event], eventName: event.name })[0])],
});

export const QUESTION_FILTER = logFilter(abi);

/**
 * Reads the old plain-text format:
 * `q: title: …, description: … res_data: p1: 0, p2: 1, p3: 0.5. Where p1 corresponds to No, p2 to Yes, p3 to …`
 * Anything that cannot be read is null, so one odd question never stops a run.
 */
export function parseLegacyText(text) {
    const title = text.match(/^q: title: ([\s\S]+?), description: /)?.[1] ?? null;
    const dataStart = text.lastIndexOf('res_data:');
    const bodyStart = text.indexOf(', description: ');
    const description = bodyStart < 0 ? null : text
        .slice(bodyStart + ', description: '.length, dataStart < 0 ? undefined : dataStart)
        .replace(/[\s,]+$/, '');
    const data = dataStart < 0 ? '' : text.slice(dataStart);
    const prices = data.match(/p1: ([\d.]+), p2: ([\d.]+), p3: ([\d.]+?)(?=[.,\s]*(?:\s|$))/);
    const names = data.match(/p1 corresponds to ([\s\S]+?), p2 to ([\s\S]+?), p3 to ([\s\S]+?)(?=\.(?:,|\s|$)|, (?:and )?p4|,initializer:|$)/);
    const outcomes = prices && names
        ? [1, 2, 3].map((i) => ({ price: Number(prices[i]), name: names[i].trim() }))
        : null;
    return { title, description, outcomes, marketId: text.match(/market_id: ?(\d+)/)?.[1] ?? null };
}

/** Reads the new JSON format, where `res_data` is a list of [oracle price, answer name] pairs. */
export function parseV2Text(text) {
    let rules;
    try {
        rules = JSON.parse(text);
    } catch {
        rules = null;
    }
    const pairs = rules?.res_data;
    const outcomes = Array.isArray(pairs) && pairs.length > 0 && pairs.every((p) => Array.isArray(p) && p.length === 2)
        ? pairs.map(([price, name]) => ({ price, name }))
        : null;
    return {
        title: rules?.title ?? null,
        description: rules?.description ?? null,
        outcomes,
        marketId: rules?.integration_id || null,
    };
}

/** Returns { question } for a new question, { unknownRequester } for one from another contract, or {}. */
export function decodeLog(log) {
    const { eventName, args } = decodeEventLog({ abi, data: log.data, topics: log.topics });
    const address = log.address.toLowerCase();

    if (eventName === 'RequestPrice') {
        const requester = args.requester.toLowerCase();
        return address === ORACLE && !KNOWN_REQUESTERS.has(requester) ? { unknownRequester: requester } : {};
    }

    const isV2 = eventName === 'RequestInitialized';
    if (address !== (isV2 ? V2_REPORTER : LEGACY_ADAPTER)) return {};

    const raw = isV2 ? args.requestRules : args.ancillaryData;
    const text = hexToString(raw);
    const parsed = isV2 ? parseV2Text(text) : parseLegacyText(text);
    const questionId = isV2 ? args.requestId : args.questionID;

    return {
        question: {
            id: `${questionId}:${args.requestTimestamp}`,
            format: isV2 ? 'v2' : 'legacy',
            questionId,
            // Same value in the output of the clarifications and status Actors. Use it to join them.
            ancillaryHash: keccak256(raw),
            marketId: parsed.marketId,
            title: parsed.title,
            description: parsed.description,
            outcomes: parsed.outcomes,
            parsed: Boolean(parsed.title && parsed.description && parsed.outcomes),
            askedAt: new Date(Number(args.requestTimestamp) * 1000).toISOString(),
            requestTimestamp: Number(args.requestTimestamp),
            requester: address,
            rewardRaw: args.reward.toString(),
            bondRaw: args.proposalBond.toString(),
            currency: isV2 ? args.rewardCurrency : args.rewardToken,
            livenessSeconds: isV2 ? Number(args.liveness) : null,
            // The exact text the oracle stores. Kept as hex only if it is not valid UTF-8.
            ancillaryText: text,
            ancillaryHex: stringToHex(text) === raw ? null : raw,
            blockNumber: Number(log.blockNumber),
            transactionHash: log.transactionHash,
            logIndex: Number(log.logIndex),
        },
    };
}

/** Decoder for syncEvents: all new questions, plus a count of requests from contracts we don't know. */
export function decodeQuestions(logs) {
    const items = [];
    const notes = {};
    for (const log of logs) {
        const { question, unknownRequester } = decodeLog(log);
        if (question) items.push(question);
        if (unknownRequester) notes[`unknown contract ${unknownRequester}`] = (notes[`unknown contract ${unknownRequester}`] ?? 0) + 1;
    }
    return { items, notes };
}
