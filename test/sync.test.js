import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { decodeQuestions, QUESTION_FILTER } from '../src/decode.js';
import { createRpc, RangeError } from '../src/rpc.js';
import { syncEvents } from '../src/sync.js';

const sample = JSON.parse(readFileSync(new URL('./fixtures/logs.json', import.meta.url))).find((l) => l.topics[0].startsWith('0x839c'));

function setup({ finalized = 10_020, cursor = null, maxRange = Infinity, at = [], chainId = 137 } = {}) {
    const state = { cursor, saved: [], ranges: [], saves: 0, cursorSaves: 0, failOnSave: null };
    const options = {
        log: {},
        filter: QUESTION_FILTER,
        decode: decodeQuestions,
        rpc: {
            chainId: async () => chainId,
            block: async (tag) => { const number = tag === 'finalized' ? finalized : tag; return { number, timestamp: number * 1.5 }; },
            logs: async (_filter, from, to) => {
                if (to - from + 1 > maxRange) throw new RangeError('range');
                state.ranges.push([from, to]);
                return at.filter((b) => b >= from && b <= to).map((b) => ({ ...sample, blockNumber: `0x${b.toString(16)}` }));
            },
        },
        loadCursor: async () => state.cursor,
        saveCursor: async (b) => { state.cursorSaves++; state.cursor = b; },
        saveItems: async (q) => { if (++state.saves === state.failOnSave) throw new Error('storage down'); state.saved.push(...q.map((x) => x.blockNumber)); },
    };
    return { state, run: (extra) => syncEvents({ ...options, ...extra }) };
}

const assertCovers = (ranges, from, to) => {
    assert.equal(ranges[0][0], from);
    assert.equal(ranges.at(-1)[1], to);
    ranges.slice(1).forEach((r, i) => assert.equal(r[0], ranges[i][1] + 1));
};

test('first run uses the lookback and stays behind the finalized block', async () => {
    const { state, run } = setup();
    await run({ lookbackMinutes: 10 });
    assertCovers(state.ranges, 9600, 10_000);
    assert.equal(state.cursor, 10_000);
});

test('lookback 0 starts from now and the next run misses nothing', async () => {
    const first = setup();
    await first.run({ lookbackMinutes: 0 });
    assert.deepEqual([first.state.ranges.length, first.state.cursor], [0, 10_000]);
    const next = setup({ finalized: 10_070, cursor: 10_000, at: [10_000, 10_001, 10_050, 10_051] });
    await next.run();
    assert.deepEqual(next.state.saved, [10_001, 10_050]);
});

test('a first run can start at a known block, later runs ignore it', async () => {
    const { state, run } = setup();
    await run({ startBlock: 9000 });
    assertCovers(state.ranges, 9000, 10_000);
    state.ranges.length = 0;
    await run({ startBlock: 9000 });
    assert.equal(state.ranges.length, 0);
});

test('a failed save does not move the cursor, and the retry gets the question', async () => {
    const { state, run } = setup({ cursor: 8000, at: [8500, 9500] });
    state.failOnSave = 2;
    await assert.rejects(run(), /storage down/);
    assert.deepEqual([state.cursor, state.saved], [9000, [8500]]);
    assert.equal((await run()).items, 1);
    assert.deepEqual([state.cursor, state.saved], [10_000, [8500, 9500]]);
});

test('a 15-minute run writes to each storage once', async () => {
    const { state, run } = setup({ cursor: 9400, at: [9401, 9650, 9999] });
    assert.equal((await run()).items, 3);
    assert.equal(state.ranges.length, 6);
    assert.deepEqual([state.saves, state.cursorSaves], [1, 1]);
    assert.deepEqual(state.saved, [9401, 9650, 9999]);
});

test('a smaller block limit on the node shrinks the range without gaps', async () => {
    const { state, run } = setup({ cursor: 9000, maxRange: 30, at: [9001, 9500, 10_000] });
    await run();
    assertCovers(state.ranges, 9001, 10_000);
    assert.deepEqual(state.saved, [9001, 9500, 10_000]);
});

test('a cost limit stops before the first block that does not fit, and the next run continues there', async () => {
    const { state, run } = setup({ cursor: 9000, at: [9010, 9020, 9020, 9020, 9500, 9600] });
    const first = await run({ capacity: () => 3 });
    assert.deepEqual([first.items, first.limitReached, state.cursor, state.saved], [1, true, 9019, [9010]]);
    const second = await run({ capacity: () => 5 });
    assert.deepEqual([second.items, second.limitReached, state.cursor], [5, false, 10_000]);
    assert.deepEqual(state.saved, [9010, 9020, 9020, 9020, 9500, 9600]);
});

test('an exhausted limit saves nothing and skips nothing', async () => {
    const { state, run } = setup({ cursor: 9000, at: [9500] });
    const stats = await run({ capacity: () => 0 });
    assert.deepEqual([stats.items, stats.limitReached, state.cursor, state.saved], [0, true, 9499, []]);
});

test('nothing new is a normal run, and a wrong chain is an error', async () => {
    const { state, run } = setup({ cursor: 10_000 });
    assert.equal((await run()).items, 0);
    assert.equal(state.cursor, 10_000);
    await assert.rejects(setup({ chainId: 1 }).run(), /expected Polygon/);
});

const reply = (status, body) => new Response(JSON.stringify(body), { status });
const client = (replies) => {
    const calls = { n: 0 };
    const rpc = createRpc({ url: 'https://node.example/SECRET', baseDelayMs: 1, attempts: 3, fetchImpl: async () => { const r = replies[Math.min(calls.n++, replies.length - 1)]; if (r instanceof Error) throw r; return r.clone(); } });
    return { calls, rpc };
};

test('rpc retries temporary failures only', async () => {
    const ok = client([reply(429, { error: { message: 'You reached Public endpoint rate limit, please upgrade to paid plan', code: 15 } }), new TypeError('fetch failed'), reply(200, { result: '0x89' })]);
    assert.equal(await ok.rpc.chainId(), 137);
    const denied = client([reply(403, { error: { message: 'API key disabled' } })]);
    await assert.rejects(denied.rpc.chainId(), /API key disabled/);
    assert.equal(denied.calls.n, 1);
});

test('rpc recognises real range errors and never leaks the URL', async () => {
    for (const message of ['ranges over 100 blocks are not supported on free plan', 'exceed maximum block range: 10', 'eth_getLogs is limited to 0 - 50 blocks range']) {
        const c = client([reply(400, { error: { message } })]);
        await assert.rejects(c.rpc.logs({}, 1, 2), RangeError);
        assert.equal(c.calls.n, 1);
    }
    const down = client([new TypeError('failed https://node.example/SECRET')]);
    await assert.rejects(down.rpc.chainId(), (e) => !String(e.message).includes('SECRET'));
    assert.equal(down.calls.n, 3);
});
