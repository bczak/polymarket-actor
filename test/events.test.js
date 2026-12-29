import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { addedText, createClarificationDecoder } from '../src/clarifications.js';
import { createQuestionReader } from '../src/contracts.js';
import { decodeLog } from '../src/decode.js';
import { createStatusDecoder, readOutcome } from '../src/statuses.js';

// Real events from Polygon, and the real answers of the contracts for the questions they mention.
const { statuses, supersededBatch, clarifications, reads } = JSON.parse(readFileSync(new URL('./fixtures/events.json', import.meta.url)));
const reader = () => createQuestionReader({ read: async (_to, data) => reads[`0x${data.slice(10, 74)}`] });
const decodeStatuses = (logs, options) => createStatusDecoder({ questions: reader(), ...options })(logs);
const word = (hex) => `0x${'0'.repeat(24)}${hex}`;

test('real status events are read with question and answer', async () => {
    const { items } = await decodeStatuses(statuses);
    assert.deepEqual([...new Set(items.map((i) => i.status))].sort(), ['disputed', 'proposed', 'settled']);
    for (const item of items) {
        assert.equal(item.parsed, true, JSON.stringify(item));
        assert.match(item.ancillaryHash, /^0x[0-9a-f]{64}$/);
        assert.ok(item.at);
        assert.equal(Boolean(item.disputableUntil), item.status === 'proposed');
        assert.equal(Boolean(item.disputer), item.status === 'disputed' || (item.status === 'settled' && item.disputer !== null));
    }
    const settled = items.filter((i) => i.status === 'settled');
    assert.deepEqual([...new Set(settled.map((i) => i.format))].sort(), ['legacy', 'v2']);
    assert.ok(settled.every((i) => i.questionId));
});

test('an old request that is settled after a dispute is not reported as the result', async () => {
    // One real transaction that settles several requests. Only some of them are the final answer for a market.
    const settles = supersededBatch.filter((l) => l.topics.length === 4);
    const results = supersededBatch.filter((l) => l.topics.length === 3);
    assert.ok(settles.length > results.length);

    const { items } = await decodeStatuses(supersededBatch);
    assert.deepEqual(items.map((i) => i.questionId), results.map((l) => l.topics[1]));
    assert.ok(items.every((i) => i.parsed && i.proposer));
    assert.deepEqual((await decodeStatuses(settles)).items, []);
});

test('a result is never matched with the text of another request', async () => {
    const i = statuses.findIndex((l) => l.topics[0].startsWith('0x') && l.topics.length === 3 && statuses[0].address !== l.address);
    const resolved = statuses[i];
    const other = { ...statuses[i - 1], transactionHash: `0x${'9'.repeat(64)}` };
    let asked = 0;
    const questions = { v2: async () => { asked++; return { title: 'Right one', outcomes: [{ price: 0, name: 'No' }, { price: 1, name: 'Yes' }, { price: 0.5, name: 'Half' }], marketId: '1', ancillaryHash: '0xab' }; } };
    const { items } = await createStatusDecoder({ questions })([other, resolved]);
    assert.equal(asked, 1);
    assert.equal(items.find((x) => x.status === 'settled').title, 'Right one');
});

test('older questions and unwanted statuses are left out', async () => {
    const all = (await decodeStatuses(statuses)).items;
    const late = Math.max(...all.map((i) => i.requestTimestamp));
    const { items, notes } = await decodeStatuses(statuses, { since: late });
    assert.equal(items.length, all.filter((i) => i.requestTimestamp === late).length);
    assert.equal(notes['older question'], all.length - items.length);
    assert.ok((await decodeStatuses(statuses, { statuses: ['disputed'] })).items.every((i) => i.status === 'disputed'));
});

test('events of other requesters and contracts are ignored', async () => {
    const [proposal] = statuses;
    const foreign = [{ ...proposal, topics: [proposal.topics[0], word('ab'.repeat(20)), proposal.topics[2]] }, { ...proposal, address: `0x${'12'.repeat(20)}` }];
    assert.deepEqual((await decodeStatuses(foreign)).items, []);
});

test('prices become answers', () => {
    const outcomes = [{ price: 0, name: 'No' }, { price: 1, name: 'Yes' }, { price: 0.5, name: '50-50' }];
    assert.deepEqual(readOutcome(10n ** 18n, outcomes), { price: 1, outcome: 'Yes' });
    assert.deepEqual(readOutcome(5n * 10n ** 17n, outcomes), { price: 0.5, outcome: '50-50' });
    assert.deepEqual(readOutcome(0n, null), { price: 0, outcome: null });
    assert.deepEqual(readOutcome(-(2n ** 255n), outcomes), { price: null, outcome: 'Too early' });
});

test('real clarifications of both formats contain only the added text', async () => {
    const { items, notes } = await createClarificationDecoder(reader())(clarifications);
    assert.deepEqual(notes, {});
    assert.equal(items.length, clarifications.length);
    for (const item of items) {
        assert.equal(item.parsed, true);
        assert.equal(item.rewritten, false);
        if (item.format === 'v2') assert.ok(item.currentRules.endsWith(item.text) && item.currentRules.length > item.text.length);
    }
});

test('a clarification from anyone but the question creator is dropped', async () => {
    const forged = clarifications.map((l) => {
        const topics = [...l.topics];
        topics[topics.length - 1] = word('66'.repeat(20));
        return { ...l, topics };
    });
    const { items, notes } = await createClarificationDecoder(reader())(forged);
    assert.deepEqual(items, []);
    assert.equal(notes['not posted by the question creator'], clarifications.length);
});

test('rewritten rules are shown in full', () => {
    assert.deepEqual(addedText('A.', 'A.\n\nB.'), { text: 'B.', rewritten: false });
    assert.deepEqual(addedText('A.', 'C.'), { text: 'C.', rewritten: true });
    assert.deepEqual(addedText(null, 'C.'), { text: 'C.', rewritten: true });
});

test('questions carry the same join key', () => {
    const logs = JSON.parse(readFileSync(new URL('./fixtures/logs.json', import.meta.url)));
    const legacy = logs.map((l) => decodeLog(l).question).find((q) => q?.format === 'legacy');
    assert.equal(legacy.ancillaryHash, legacy.questionId);
});
