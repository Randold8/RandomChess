import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, holyHellCard } from '../src/engine.ts';
import type { Color } from '../src/engine.ts';
import { addCardToHand, gameCards, newMatch, replayTurn, turnsUntilDraw } from '../src/multiplayer/game.ts';
import { RandomDeck, resolveDrawInterval } from '../src/multiplayer/random-deck.ts';

test('draw votes use their mean with an even chance of rounding either way', () => {
  const never = () => assert.fail('An exact mean needs no random roll');
  assert.equal(resolveDrawInterval(3, 7, never), 5);
  assert.equal(resolveDrawInterval(2, 8, never), 5);
  assert.equal(resolveDrawInterval(2, 3, () => false), 2);
  assert.equal(resolveDrawInterval(3, 2, () => true), 3);
  assert.equal(resolveDrawInterval(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1, () => false), Number.MAX_SAFE_INTEGER - 1);
  for (const invalid of [0, -2, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => resolveDrawInterval(invalid, 2), /Invalid draw interval vote/);
  }
});

test('each side draws at the same cadence measured in their own turns', () => {
  assert.equal(turnsUntilDraw(0, 'white', 2), 2);
  assert.equal(turnsUntilDraw(1, 'white', 2), 1);
  assert.equal(turnsUntilDraw(1, 'black', 2), 2);
  assert.equal(turnsUntilDraw(2, 'black', 2), 1);
  assert.equal(turnsUntilDraw(3, 'white', 2), 2);
  assert.equal(turnsUntilDraw(4, 'black', 2), 2);
});

for (const catalog of [gameCards, gameCards.slice(0, 6)]) {
  test('deck swaps allocations and then starts a fresh shared draw with ' + catalog.length + ' cards', () => {
    let roll = 0;
    const deck = new RandomDeck(catalog === gameCards ? undefined : catalog, size => Math.floor(roll * size));
    let player: Color = 'white';
    function cycle() {
      const hands = { white: [] as string[], black: [] as string[] };
      for (const _card of catalog) {
        hands[player].push(deck.draw(player));
        player = player === 'white' ? 'black' : 'white';
      }
      return hands;
    }
    const shared = cycle();
    assert.deepEqual([...shared.white, ...shared.black].sort(), [...catalog].sort());
    assert.equal([...shared.white, ...shared.black].includes('jumper'), false);
    roll = 0.999;
    const swapped = cycle();
    assert.deepEqual(swapped.white.sort(), [...shared.black].sort());
    assert.deepEqual(swapped.black.sort(), [...shared.white].sort());
    roll = 0;
    assert.deepEqual(cycle(), shared);
  });
}

test('a replay applies a revealed card without access to the rest of the hand', () => {
  const start = newMatch(undefined, 'random');
  const action = { type: 'playCard', card: holyHellCard } as const;
  const packet = { type: 'accepted', generation: 1, ply: 1, action, rolls: [] } as const;
  const publicState = replayTurn(start, packet, { color: null, drawEvery: 1 });
  assert.deepEqual(publicState.playerEffects.white, [holyHellCard]);
  assert.deepEqual(publicState.hands.white, []);

  const held = addCardToHand(start, 'white', holyHellCard);
  assert.throws(() => applyAction(start, action), /Illegal action/);
  const privateState = replayTurn(held, { ...packet, drawnCard: gameCards[0] }, { color: 'white', drawEvery: 1 });
  assert.deepEqual(privateState.playerEffects, publicState.playerEffects);
  assert.deepEqual(privateState.hands.white, [gameCards[0]]);
  assert.throws(() => replayTurn(held, packet, { color: 'white', drawEvery: 1 }), /Unexpected draw result/);
  assert.throws(() => replayTurn(start, { ...packet, drawnCard: gameCards[0] }, { color: 'black', drawEvery: 1 }), /Unexpected draw result/);
});
