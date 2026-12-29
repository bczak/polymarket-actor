/** Fields that every saved event has. Some RPC nodes do not send the block time, then `at` is null. */
export const eventFields = (log) => ({
    id: `${log.transactionHash}:${Number(log.logIndex)}`,
    at: log.blockTimestamp ? new Date(Number(log.blockTimestamp) * 1000).toISOString() : null,
    blockNumber: Number(log.blockNumber),
    transactionHash: log.transactionHash,
});
