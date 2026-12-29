import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { decodeLog, decodeQuestions, parseLegacyText, parseV2Text } from '../src/decode.js';

const logs = JSON.parse(readFileSync(new URL('./fixtures/logs.json', import.meta.url)));
const questions = logs.map((l) => decodeLog(l).question).filter(Boolean);

test('real events of both formats are fully parsed', () => {
    assert.deepEqual([...new Set(questions.map((q) => q.format))].sort(), ['legacy', 'v2']);
    for (const q of questions) {
        assert.equal(q.parsed, true, q.ancillaryText);
        assert.equal(q.outcomes.length, 3);
        assert.equal(q.ancillaryHex, null);
        assert.ok(q.ancillaryText.includes(q.format === 'legacy' ? q.title : JSON.stringify(q.title).slice(1, -1)));
        assert.match(q.id, /^0x[0-9a-f]{64}:\d+$/);
    }
});

test('the oracle request of a known contract is not a second question', () => {
    const request = logs.find((l) => l.topics[0].startsWith('0xf1679315'));
    assert.deepEqual(decodeLog(request), {});
    const other = { ...request, topics: [request.topics[0], `0x${'0'.repeat(24)}${'ab'.repeat(20)}`] };
    assert.deepEqual(decodeLog(other), { unknownRequester: `0x${'ab'.repeat(20)}` });
    assert.deepEqual(decodeQuestions([other, other]), { items: [], notes: { [`unknown contract 0x${'ab'.repeat(20)}`]: 2 } });
});

test('a question event from an unexpected contract is ignored', () => {
    const log = logs.find((l) => decodeLog(l).question);
    assert.deepEqual(decodeLog({ ...log, address: `0x${'12'.repeat(20)}` }), {});
});

test('legacy names with dots and commas stay whole', () => {
    const { outcomes, title, description, marketId } = parseLegacyText('q: title: A, B or C?, description: Rules, with commas. market_id: 512 res_data: p1: 0, p2: 1, p3: 0.5. Where p1 corresponds to St. Louis, MO, p2 to L.A. Lakers, p3 to unknown/50-50.,initializer:91430cad');
    assert.equal(title, 'A, B or C?');
    assert.equal(description, 'Rules, with commas. market_id: 512');
    assert.equal(marketId, '512');
    assert.deepEqual(outcomes, [{ price: 0, name: 'St. Louis, MO' }, { price: 1, name: 'L.A. Lakers' }, { price: 0.5, name: 'unknown/50-50' }]);
});

test('unreadable text gives nulls, not a crash', () => {
    for (const parse of [parseLegacyText, parseV2Text]) {
        for (const text of ['', 'garbage', '{"title":', 'null', '[]']) assert.equal(parse(text).outcomes, null);
    }
});
