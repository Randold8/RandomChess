import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, createGame, createPosition, CrownedJumper, Jumper, Knight, Pawn, Piece,
  gameStatus, isInCheck, legalActions, offset, pieceAt, Rook, standardRules,
} from '../src/engine.ts';
import type { CardPlan, PieceContext, PiecePlan, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;

test('a move reuses the individual piece and changing its type preserves its ID and effects', () => {
  const data = { marks: ['charged'] };
  const rules = standardRules.with({ pieceEffects: { mark: {} } });
  const pawn = new Pawn({ id: 'marked-pawn', color: 'white', effects: [{ kind: 'mark', data }] });
  data.marks[0] = 'changed outside the engine';
  const otherPawn = new Pawn({ id: 'other-pawn', color: 'white' });

  const state = createPosition({ ...kings, d7: pawn, e7: otherPawn }, {
    rules, hands: { white: ['bizarreMutation'] },
  });
  assert.equal(pieceAt(state, 'd7'), pawn);
  assert.notEqual(pieceAt(state, 'e7'), pawn);
  assert.deepEqual(pawn.effects[0].data, { marks: ['charged'] });

  const transformed = applyAction(state, { type: 'playCard', card: 'bizarreMutation', target: 'd7' });
  const jumper = pieceAt(transformed, 'd7');
  assert.ok(jumper instanceof Jumper);
  assert.equal(jumper.id, pawn.id);
  assert.deepEqual(jumper.effects, pawn.effects);
  assert.equal(pieceAt(state, 'd7'), pawn);

  const blackMoved = applyAction(transformed, { type: 'move', from: 'h8', to: 'h7' });
  const crowned = applyAction(blackMoved, { type: 'move', from: 'd7', to: 'c8' });
  const crown = pieceAt(crowned, 'c8');
  assert.ok(crown instanceof CrownedJumper);
  assert.equal(crowned.board.squareOf(pawn.id), 'c8');
  assert.deepEqual(crown.effects, pawn.effects);
  assert.equal(transformed.board.squareOf(pawn.id), 'd7');

  const promoted = applyAction(state, { type: 'move', from: 'd7', to: 'd8', promotion: 'knight' });
  const knight = pieceAt(promoted, 'd8');
  assert.ok(knight instanceof Knight);
  assert.equal(knight.id, pawn.id);
  assert.deepEqual(knight.effects, pawn.effects);
});

test('a new piece supplies its own capturing and threat behavior without editing the engine', () => {
  class Vault extends Piece {
    readonly kind = 'vault';

    *moves({ board }: PieceContext, from: Square): IterableIterator<PiecePlan> {
      const to = offset(from, 0, 3);
      if (!to) return;
      const occupant = board.at(to);
      if (occupant?.color !== this.color) yield this.move(from, to);
    }

    attacks(_context: PieceContext, from: Square, square: Square): boolean {
      return offset(from, 0, 3) === square;
    }
  }

  const vault = new Vault({ id: 'vault', color: 'white' });
  const state = createPosition({ ...kings, c2: vault, c5: { color: 'black', kind: 'pawn' } });
  const captured = pieceAt(state, 'c5');
  assert.ok(captured);
  const moved = applyAction(state, { type: 'move', from: 'c2', to: 'c5' });
  assert.equal(pieceAt(moved, 'c5'), vault);
  assert.equal(moved.board.squareOf(captured.id), undefined);
  assert.equal(state.board.squareOf(captured.id), 'c5');
  const threat = createPosition({ a1: kings.a1, c5: vault, c8: kings.h8 });
  assert.equal(isInCheck(threat, 'black'), true);
  const won = applyAction(threat, { type: 'move', from: 'c5', to: 'c8' });
  assert.deepEqual(gameStatus(won), { type: 'checkmate', winner: 'white' });
});

test('a card can atomically move several pieces, apply an effect, and escape check', () => {
  const rules = standardRules.with({
    pieceEffects: { rooted: { moves: () => [], attacks: () => false } },
    cards: {
      barricade: {
        *plans({ board }): IterableIterator<CardPlan> {
          const blocker = board.at('d2');
          const guard = board.at('h2');
          if (!blocker || !guard) return;
          yield {
            choices: ['e2', 'h3'],
            changes: {
              d2: null, e2: blocker,
              h2: null, h3: guard.withEffects([{ kind: 'rooted' }]),
            },
          };
        },
      },
    },
  });

  const state = createPosition({
    e1: kings.a1, a8: kings.h8,
    e8: { color: 'black', kind: 'rook' },
    d2: { color: 'white', kind: 'pawn' },
    h2: { color: 'white', kind: 'rook' },
  }, { rules, hands: { white: ['barricade'] } });
  assert.equal(isInCheck(state), true);
  assert.throws(() => applyAction(state, { type: 'playCard', card: 'barricade', choices: ['e2'] }), /Illegal action/);
  const card = { type: 'playCard', card: 'barricade', choices: ['e2', 'h3'] } as const;
  assert.ok(legalActions(state).some(action => action.type === 'playCard' && action.card === 'barricade'));
  const played = applyAction(state, card);
  assert.equal(played.ply, 1);
  assert.equal(played.turn, 'black');
  assert.deepEqual(played.hands.white, []);
  assert.equal(isInCheck(played, 'white'), false);
  assert.equal(pieceAt(played, 'e2'), pieceAt(state, 'd2'));
  assert.equal(pieceAt(played, 'h3')?.id, pieceAt(state, 'h2')?.id);
  assert.deepEqual(pieceAt(played, 'h3')?.effects, [{ kind: 'rooted' }]);
  assert.deepEqual(pieceAt(state, 'h2')?.effects, []);
  const returned = applyAction(played, { type: 'move', from: 'a8', to: 'a7' });
  assert.equal(legalActions(returned).some(action => action.type === 'move' && action.from === 'h3'), false);

  const rooted = pieceAt(played, 'h3');
  assert.ok(rooted);
  const threat = createPosition({ a1: kings.a1, h3: rooted, h8: kings.h8 }, { rules });
  assert.equal(isInCheck(threat, 'black'), false);
});

test('a scheduled card effect follows a piece ID and resolves once on its due ply', () => {
  const rules = standardRules.with({
    cards: {
      countdown: {
        *plans({ board, ply }): IterableIterator<CardPlan> {
          const target = board.at('b8');
          if (!target) return;
          yield {
            target: 'b8', changes: {},
            schedule: [{ kind: 'remove-marked-piece', afterPly: ply + 3, data: target.id }],
          };
        },
      },
    },
    scheduledEffects: {
      'remove-marked-piece': (effect, board) => {
        const square = typeof effect.data === 'string' ? board.squareOf(effect.data) : undefined;
        return square ? { [square]: null } : {};
      },
    },
  });
  const state = createGame({ white: ['countdown'] }, rules);
  const knight = pieceAt(state, 'b8');
  assert.ok(knight);
  const queued = applyAction(state, { type: 'playCard', card: 'countdown', target: 'b8' });
  assert.equal(queued.scheduledEffects[0].afterPly, 3);
  const relocated = applyAction(queued, { type: 'move', from: 'b8', to: 'c6' });
  assert.equal(pieceAt(relocated, 'c6'), knight);
  const resolved = applyAction(relocated, { type: 'move', from: 'a2', to: 'a3' });
  assert.equal(resolved.board.squareOf(knight.id), undefined);
  assert.deepEqual(resolved.scheduledEffects, []);
  assert.equal(relocated.board.squareOf(knight.id), 'c6');
  const following = applyAction(resolved, { type: 'move', from: 'g8', to: 'f6' });
  assert.deepEqual(following.scheduledEffects, []);
});

test('a scheduled change can expose a king at the end of the turn', () => {
  const rules = standardRules.with({
    cards: {
      unsafe: {
        *plans({ ply }): IterableIterator<CardPlan> {
          yield { changes: {}, schedule: [{ kind: 'erase-shield', afterPly: ply + 1 }] };
        },
      },
    },
    scheduledEffects: { 'erase-shield': () => ({ e2: null }) },
  });
  const state = createPosition({
    e1: kings.a1, a8: kings.h8,
    e2: { color: 'white', kind: 'pawn' },
    e8: { color: 'black', kind: 'rook' },
  }, { rules, hands: { white: ['unsafe'] } });
  const played = applyAction(state, { type: 'playCard', card: 'unsafe' });
  assert.equal(pieceAt(played, 'e2'), null);
  assert.equal(isInCheck(played, 'white'), true);
  assert.deepEqual(played.hands.white, []);
  assert.deepEqual(played.scheduledEffects, []);
  assert.ok(pieceAt(state, 'e2'));
  assert.deepEqual(state.hands.white, ['unsafe']);
  assert.deepEqual(state.scheduledEffects, []);
});

test('replacing a home rook with a different instance loses that castling right', () => {
  const rules = standardRules.with({
    cards: {
      replace: {
        *plans(): IterableIterator<CardPlan> {
          yield { changes: { h1: new Rook({ id: 'new-rook', color: 'white' }) } };
        },
      },
    },
  });
  const state = createPosition({
    e1: kings.a1, a8: kings.h8, h1: { color: 'white', kind: 'rook' },
  }, { rules, castling: { white: ['kingSide'] }, hands: { white: ['replace'] } });
  const played = applyAction(state, { type: 'playCard', card: 'replace' });
  assert.deepEqual(played.castling.white, []);
});
