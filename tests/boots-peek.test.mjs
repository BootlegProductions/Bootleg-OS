import assert from 'node:assert/strict';
import test from 'node:test';
import { swipeDirection } from '../js/boots-peek.js';

const start = { clientX: 50, clientY: 50 };

test('Boots recognises a deliberate up or down swipe', () => {
    assert.equal(swipeDirection(start, { clientX: 48, clientY: 21 }), 'up');
    assert.equal(swipeDirection(start, { clientX: 52, clientY: 79 }), 'down');
});

test('Boots leaves taps and mostly horizontal drags alone', () => {
    assert.equal(swipeDirection(start, { clientX: 50, clientY: 53 }), null);
    assert.equal(swipeDirection(start, { clientX: 85, clientY: 80 }), null);
});
