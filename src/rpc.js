import { setTimeout as sleep } from 'node:timers/promises';

export const DEFAULT_RPC_URL = 'https://polygon.drpc.org';

/** The node refused the block range or the response size: a smaller range may work. */
export class RangeError extends Error {}

// RPC providers have no common error codes for these cases, so the messages have to be matched.
const RANGE_MESSAGE = /block range|ranges? over|range is too|too many (?:results|logs)|response size|limited to|more than \d+ (?:results|logs)|query returned/i;
const RATE_MESSAGE = /rate|too many requests|timeout|temporar|try again|capacity/i;

/** Minimal JSON-RPC client. Retries rate limits, server errors, and network failures with a growing delay. */
export function createRpc({ url = DEFAULT_RPC_URL, fetchImpl = fetch, attempts = 7, baseDelayMs = 500, timeoutMs = 20_000 } = {}) {
    let id = 0;

    async function once(method, params) {
        let response;
        let body;
        try {
            response = await fetchImpl(url, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
                signal: AbortSignal.timeout(timeoutMs),
            });
            body = await response.json().catch(() => null);
        } catch (error) {
            // Never include the URL: it can contain an API key.
            throw Object.assign(new Error(`${method}: network error (${error.name})`), { retry: true });
        }
        const message = body?.error?.message;
        if (message && RANGE_MESSAGE.test(message)) throw new RangeError(`${method}: ${message}`);
        if (message || !response.ok || body?.result == null) {
            const retry = response.status === 429 || response.status >= 500 || (message ? RATE_MESSAGE.test(message) : response.ok);
            throw Object.assign(new Error(`${method}: HTTP ${response.status} ${message ?? 'no result'}`), { retry });
        }
        return body.result;
    }

    async function call(method, params) {
        for (let attempt = 1; ; attempt++) {
            try {
                return await once(method, params);
            } catch (error) {
                if (!error.retry || attempt >= attempts) throw error;
                await sleep(baseDelayMs * 2 ** (attempt - 1) * (0.5 + Math.random() / 2));
            }
        }
    }

    const hex = (n) => `0x${n.toString(16)}`;
    return {
        chainId: async () => Number(await call('eth_chainId', [])),
        async block(tag) {
            const { number, timestamp } = await call('eth_getBlockByNumber', [typeof tag === 'number' ? hex(tag) : tag, false]);
            return { number: Number(number), timestamp: Number(timestamp) };
        },
        read: (to, data) => call('eth_call', [{ to, data }, 'latest']),
        logs: (filter, from, to) => call('eth_getLogs', [{ ...filter, fromBlock: hex(from), toBlock: hex(to) }]),
    };
}
