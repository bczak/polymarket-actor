import { decodeFunctionResult, encodeFunctionData, hexToString, keccak256, parseAbi } from 'viem';

import { LEGACY_ADAPTER, parseLegacyText, parseV2Text, V2_REPORTER } from './decode.js';

const abi = parseAbi([
    'struct LegacyQuestion { uint256 requestTimestamp; uint256 reward; uint256 proposalBond; uint256 liveness; uint256 manualResolutionTimestamp; bool resolved; bool paused; bool reset; bool refund; address rewardToken; address creator; bytes ancillaryData; }',
    'struct V2Request { uint256 requestTimestamp; uint256 reward; uint256 proposalBond; uint64 liveness; bool registered; bool initialized; bool resolved; bool rerequestAllowed; bool automaticDisputeRerequestUsed; address requester; address oracleInitializer; bytes32 priceIdentifier; bytes requestRules; int256 outcome; uint256 manualRerequestsRemaining; uint64 minimumLiveness; uint64 maximumLiveness; }',
    'function getQuestion(bytes32 questionID) view returns (LegacyQuestion)',
    'function getRequest(bytes32 requestId) view returns (V2Request)',
]);

/** Reads the original question from the contracts, for events that carry only its ID. */
export function createQuestionReader(rpc) {
    const cache = new Map();

    async function load(isV2, id) {
        const functionName = isV2 ? 'getRequest' : 'getQuestion';
        const data = await rpc.read(isV2 ? V2_REPORTER : LEGACY_ADAPTER, encodeFunctionData({ abi, functionName, args: [id] }));
        const result = decodeFunctionResult({ abi, functionName, data });
        const raw = isV2 ? result.requestRules : result.ancillaryData;
        return {
            ...(isV2 ? parseV2Text : parseLegacyText)(hexToString(raw)),
            ancillaryHash: keccak256(raw),
            creator: (isV2 ? result.requester : result.creator).toLowerCase(),
            requestTimestamp: Number(result.requestTimestamp),
        };
    }

    const read = (isV2) => (id) => {
        if (!cache.has(id)) cache.set(id, load(isV2, id));
        return cache.get(id);
    };
    return { legacy: read(false), v2: read(true) };
}
