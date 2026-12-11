import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { createGameServer } from '../server.mjs';
import { actualZombiesCard, applyAction, boardRotationCard, chessdleCard, createPosition, gameStatus, graveRobberyCard, holyHellCard, jailCard, mindControlCard, moveTheGoalpostCard, offWithTheirHeadsCard, paintTheRosesCard, pieceAt, preciousSilverCard, publicGameStatus, raiseTileCard, squareAt, starsCard, threePawnsInATrenchcoatCard, ultimatumCard, ultimatumSquares } from '../src/engine.ts';
import type { Action, Square } from '../src/engine.ts';
import { newMatch, replayTurn } from '../src/multiplayer/game.ts';
import { decodeTurn, encodeTurn, socketPath, socketProtocol } from '../src/multiplayer/packets.ts';
import type { AcceptedPacket } from '../src/multiplayer/packets.ts';
import { roomCodeFromHash } from '../src/multiplayer/rooms.ts';
import type { RoomCommand, RoomEvent } from '../src/multiplayer/rooms.ts';

test('room links preserve all four case-sensitive Base64URL characters', () => {
  assert.equal(roomCodeFromHash(new URL('https://example.test/random-chess/#Az-_').hash), 'Az-_');
  for (const hash of ['', '#abc', '#abcde', '#A+/0', '#Az%2D_']) {
    assert.equal(roomCodeFromHash(hash), null);
  }
});

test('binary packets keep ordinary moves to five bytes and encode extensions', () => {
  const base = { type: 'command', generation: 3, ply: 42 } as const;
  const move = { ...base, action: { type: 'move', from: 'e2', to: 'e4' } } as const;
  assert.deepEqual([...encodeTurn(move)], [1, 3, 42, 12, 28]);
  const actions: Action[] = [
    move.action,
    { type: 'move', from: 'd7', to: squareAt(3, 8), promotion: 'knight' },
    { type: 'move', from: 'b7', to: 'b8', promotion: 'king' },
    { type: 'promote', square: squareAt(3, 8), promotion: 'crownedJumper' },
    { type: 'jump', from: squareAt(-2, 3), path: [squareAt(0, 5), squareAt(2, 7), squareAt(4, 9)] },
    { type: 'playCard', card: 'expansion', target: squareAt(-1000, 1500) },
    { type: 'playCard', card: 'telekinesis', target: 'e2', choices: ['e3'] },
    { type: 'playCard', card: 'onslaught', choices: ['a2', 'b2'] },
    { type: 'playCard', card: 'topsyTurvy', choices: ['b7'] },
    { type: 'playCard', card: holyHellCard },
    { type: 'playCard', card: 'princeAndPauper', target: 'e2', choices: ['e1'] },
    { type: 'playCard', card: 'secretHandshake' },
    { type: 'playCard', card: 'gutsAndGlory', target: 'b4' },
    { type: 'playCard', card: 'vowOfAbsolution', target: 'c1' },
    { type: 'playCard', card: ultimatumCard, target: 'd1', choices: ['d2'] },
    { type: 'playCard', card: offWithTheirHeadsCard, target: 'f3' },
    { type: 'playCard', card: paintTheRosesCard, target: 'd1', choices: ['d2', 'e2'] },
    { type: 'playCard', card: moveTheGoalpostCard },
    { type: 'playCard', card: actualZombiesCard, choices: ['b7', 'd7', 'e7'] },
    { type: 'playCard', card: threePawnsInATrenchcoatCard, target: 'e2', choices: ['f2', 'd2'] },
    { type: 'playCard', card: graveRobberyCard, target: 'b8' },
    { type: 'playCard', card: preciousSilverCard, target: 'd4', choices: ['e4'] },
    { type: 'playCard', card: starsCard, target: 'h1', choices: ['g7'] },
    { type: 'move', from: 'h1', to: 'h4', step: 'g4' },
    { type: 'playCard', card: mindControlCard, move: { type: 'move', from: 'h1', to: 'h4', step: 'g4' } },
    { type: 'rotateBoard', direction: -1 },
    { type: 'playCard', card: boardRotationCard, endRotation: 1 },
    { type: 'playCard', card: chessdleCard, target: 'd7', endRotation: -1 },
    { type: 'move', from: 'h1', to: 'h4', endRotation: -1 },
    { type: 'pass', endRotation: 1 },
    { type: 'pass' },
  ];
  for (const action of actions) {
    const packet = { ...base, generation: 300, ply: 130, action };
    assert.deepEqual(decodeTurn(encodeTurn(packet)), packet);
  }
  const accepted = { ...move, type: 'accepted', rolls: [0, 0.99991] } as const;
  assert.deepEqual(decodeTurn(encodeTurn(accepted)), accepted);
  for (const outcome of ['playing', 'yellow'] as const) {
    const withOutcome = { ...accepted, outcome };
    assert.equal(encodeTurn(withOutcome).length, encodeTurn(accepted).length);
    assert.deepEqual(decodeTurn(encodeTurn(withOutcome)), withOutcome);
  }
  const privateDraw = { ...accepted, drawnCard: holyHellCard };
  assert.equal(encodeTurn(privateDraw).length, encodeTurn(accepted).length + 1);
  assert.deepEqual(decodeTurn(encodeTurn(privateDraw)), privateDraw);
  assert.deepEqual([...encodeTurn({ ...base, action: { type: 'playCard', card: moveTheGoalpostCard } })], [4, 3, 42, 21, 0, 0]);
  assert.throws(() => encodeTurn({ ...base, action: { type: 'playCard', card: 'jumper', target: 'a2' } }), /Invalid turn packet/);
  assert.throws(() => decodeTurn(Uint8Array.of(4, 3, 42, 20, 1, 8, 0)), /Invalid turn packet/);
  assert.throws(() => decodeTurn(Uint8Array.of(0xc5, 3, 42, 20)), /Invalid turn packet/);
  const resolution = { ...accepted, action: { type: 'resolveChessdle', won: false } } as const;
  assert.deepEqual(decodeTurn(encodeTurn(resolution)), resolution);
  assert.throws(() => encodeTurn({ ...resolution, type: 'command' }), /Invalid turn packet/);
  assert.throws(() => decodeTurn(Uint8Array.of(7, 3, 42, 1)), /Invalid turn packet/);
  assert.throws(() => decodeTurn(Uint8Array.of(0x41, 3, 42, 12, 28, 0)), /Invalid turn packet/);
  assert.throws(() => decodeTurn(Uint8Array.of(0xc1, 3, 42, 12, 28, 127)), /Invalid turn packet/);
  for (const bytes of [[1, 3, 42, 12], [1, 3, 42, 12, 28, 0], [1, 3, 42, 65, 28], [1, 128, 0, 42, 12, 28]]) {
    assert.throws(() => decodeTurn(Uint8Array.from(bytes)), /Invalid turn packet/);
  }
});

test('a replayed start-of-turn promotion never draws a random card', () => {
  const state = createPosition({
    a1: { kind: 'king', color: 'white' }, h8: { kind: 'king', color: 'black' },
    e2: { kind: 'pawn', color: 'black' },
  });
  const view = { color: 'black', drawEvery: 1 } as const;
  const pushed = replayTurn(state, {
    type: 'accepted', generation: 1, ply: 1, rolls: [],
    action: { type: 'playCard', card: 'telekinesis', target: 'e2', choices: ['e1'] },
  }, view);
  const promote = { type: 'promote', square: 'e1', promotion: 'king' } as const;
  const promoted = replayTurn(pushed, { type: 'accepted', generation: 1, ply: 2, action: promote, rolls: [] }, view);
  assert.equal(promoted.ply, 1);
  assert.deepEqual(promoted.hands.black, []);
  const moved = replayTurn(promoted, {
    type: 'accepted', generation: 1, ply: 3, rolls: [], drawnCard: moveTheGoalpostCard,
    action: { type: 'move', from: 'h8', to: 'h7' },
  }, view);
  assert.deepEqual(moved.hands.black, [moveTheGoalpostCard]);
});

test('a private card that escapes check keeps opponent and spectator replays in play without revealing the card', () => {
  const position = {
    a1: { kind: 'king', color: 'white' }, a2: { kind: 'pawn', color: 'white' }, b2: { kind: 'pawn', color: 'white' },
    a3: { kind: 'pawn', color: 'black' }, b3: { kind: 'pawn', color: 'black' },
    h2: { kind: 'rook', color: 'black' }, h8: { kind: 'king', color: 'black' },
  } as const;
  const serverBefore = createPosition(position, { turn: 'black', hands: { white: [raiseTileCard] } });
  const checkMove: Action = { type: 'move', from: 'h2', to: 'h1' };
  const serverAfter = applyAction(serverBefore, checkMove);
  assert.deepEqual(gameStatus(serverAfter), { type: 'playing', inCheck: true });
  assert.deepEqual(publicGameStatus(serverAfter), { type: 'checkmate', winner: 'black' });

  const blackBefore = createPosition(position, { turn: 'black' });
  const spectatorBefore = createPosition(position, { turn: 'black' });
  const publicPacket = decodeTurn(encodeTurn({
    type: 'accepted', generation: 1, ply: 1, action: checkMove, rolls: [], outcome: 'playing',
  }));
  const blackPacket = decodeTurn(encodeTurn({
    type: 'accepted', generation: 1, ply: 1, action: checkMove, rolls: [], outcome: 'playing', drawnCard: holyHellCard,
  }));
  if (publicPacket.type !== 'accepted' || blackPacket.type !== 'accepted') assert.fail('Expected accepted packets');

  const blackAfter = replayTurn(blackBefore, blackPacket, { color: 'black', drawEvery: 1 });
  const spectatorAfter = replayTurn(spectatorBefore, publicPacket, { color: null, drawEvery: 1 });
  assert.deepEqual(gameStatus(blackAfter), { type: 'playing', inCheck: true });
  assert.deepEqual(gameStatus(spectatorAfter), { type: 'playing', inCheck: true });
  assert.deepEqual(blackAfter.hands.white, []);

  const rescue: Action = { type: 'playCard', card: raiseTileCard, target: 'c1' };
  const rescuePacket = decodeTurn(encodeTurn({ type: 'accepted', generation: 1, ply: 2, action: rescue, rolls: [] }));
  if (rescuePacket.type !== 'accepted') assert.fail('Expected accepted packet');
  const blackRescued = replayTurn(blackAfter, rescuePacket, { color: 'black', drawEvery: 1 });
  assert.deepEqual(gameStatus(blackRescued), { type: 'playing', inCheck: false });
});

type Incoming = RoomEvent | AcceptedPacket;
type EventOf<Type> = Extract<Incoming, { type: Type }>;

class Peer {
  readonly socket: WebSocket;
  readonly inbox: Incoming[] = [];
  #notify?: () => void;

  constructor(url: string) {
    this.socket = new WebSocket(url, socketProtocol);
    this.socket.binaryType = 'arraybuffer';
    this.socket.addEventListener('message', event => {
      const message = typeof event.data === 'string' ? JSON.parse(event.data) : decodeTurn(new Uint8Array(event.data));
      this.inbox.push(message);
      this.#notify?.();
    });
  }

  send(command: RoomCommand) {
    this.socket.send(JSON.stringify(command));
  }

  play(generation: number, ply: number, action: Action) {
    this.socket.send(encodeTurn({ type: 'command', generation, ply, action }));
  }

  async take<K extends Incoming['type']>(type: K, condition: (message: EventOf<K>) => boolean = () => true) {
    const match = () => this.inbox.findIndex(message => message.type === type && condition(message as EventOf<K>));
    let index = match();
    if (index < 0) {
      index = await new Promise<number>((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.#notify = undefined;
          reject(new Error('Timed out waiting for ' + type + ' after ' + JSON.stringify(this.inbox)));
        }, 3000);
        this.#notify = () => {
          const next = match();
          if (next < 0) return;
          clearTimeout(timeout);
          this.#notify = undefined;
          resolve(next);
        };
      });
    }
    return this.inbox.splice(index, 1)[0] as EventOf<K>;
  }

  async close() {
    if (this.socket.readyState === WebSocket.CLOSED) return;
    const closed = once(this.socket, 'close');
    this.socket.close();
    await closed;
  }
}

test('a subpath deployment serves its pages and supports a full multiplayer room lifecycle', { timeout: 15_000 }, async t => {
  const basePath = '/random-chess';
  const server = createGameServer({ basePath: basePath + '/' });
  const peers: Peer[] = [];
  t.after(async () => {
    await Promise.all(peers.map(peer => peer.close()));
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  const origin = 'http://127.0.0.1:' + port;
  const redirect = await fetch(origin + basePath + '?test=1', { redirect: 'manual' });
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), basePath + '/?test=1');
  assert.equal((await fetch(origin + '/ui/lobby.ts')).status, 404);
  assert.equal((await fetch(origin + basePath + '-other/ui/lobby.ts')).status, 404);

  for (const page of ['/', '/local', '/materials', '/models']) {
    const response = await fetch(origin + basePath + page);
    assert.equal(response.status, 200, page);
    assert.match(response.headers.get('content-type')!, /^text\/html/);
    const html = await response.text();
    const references = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(([, ref]) => new URL(ref, response.url));
    assert.ok(references.length > 0);
    for (const url of references) {
      assert.equal(url.origin, origin);
      assert.ok(url.pathname.startsWith(basePath + '/'), url.href);
      assert.equal((await fetch(url, { method: 'HEAD' })).status, 200, url.href);
    }
  }
  for (const module of ['ui/chessdle.ts', 'ui/stars-motion.ts', 'src/engine.ts', 'src/models/chess-models.ts', 'src/multiplayer/rooms.ts']) {
    const response = await fetch(origin + basePath + '/' + module, { method: 'HEAD' });
    assert.equal(response.status, 200, module);
    assert.match(response.headers.get('content-type')!, /^text\/javascript/);
  }

  async function connect() {
    const peer = new Peer('ws://127.0.0.1:' + port + basePath + socketPath);
    peers.push(peer);
    await peer.take('rooms');
    return peer;
  }
  const move = (from: Square, to: Square): Action => ({ type: 'move', from, to });
  const white = await connect();
  const black = await connect();
  const viewer = await connect();
  white.send({ type: 'create', name: 'Friday Chess', password: 'some password' });
  const { room } = await white.take('room');
  assert.ok(room);
  const id = room.id;
  assert.match(id, /^[A-Za-z0-9_-]{4}$/);
  const inviteUrl = new URL(origin + basePath + '/');
  inviteUrl.hash = id;
  const inviteCode = roomCodeFromHash(inviteUrl.hash);
  assert.equal(inviteCode, id);
  assert.equal(room.phase, 'waiting');
  assert.equal(room.mode, 'testing');
  const { rooms } = await black.take('rooms', message => message.rooms.some(room => room.id === id));
  assert.equal(rooms[0].passwordRequired, true);
  assert.doesNotMatch(JSON.stringify(rooms), /some password|digest|salt/);
  black.send({ type: 'join', roomId: id, password: 'incorrect' });
  assert.match((await black.take('error')).message, /Incorrect/);
  black.send({ type: 'join', roomId: inviteCode, switchRoom: true, password: 'some password' });
  await black.take('room', message => message.room?.spectators === 2);
  white.send({ type: 'seat', color: 'white' });
  await white.take('room', message => message.room?.seats.white?.yours === true);
  black.send({ type: 'seat', color: 'white' });
  assert.match((await black.take('error')).message, /already has a player/);
  black.send({ type: 'seat', color: 'black' });
  await black.take('room', message => message.room?.seats.black?.yours === true);
  white.send({ type: 'ready', ready: true });
  await white.take('room', message => message.room?.phase === 'waiting' && message.room.seats.white?.ready === true);
  black.send({ type: 'ready', ready: true });
  await white.take('room', message => message.room?.generation === 1);
  await black.take('room', message => message.room?.generation === 1);

  black.play(1, 0, move('a7', 'a6'));
  assert.match((await black.take('error')).message, /not your turn/);
  white.play(1, 0, move('e2', 'e5'));
  assert.match((await white.take('error')).message, /illegal/);
  white.socket.send(Uint8Array.of(1, 1, 0, 12));
  assert.match((await white.take('error')).message, /Invalid turn packet/);

  const script: Action[] = [
    { type: 'playCard', card: holyHellCard },
    move('a7', 'a6'), move('e2', 'e4'), move('a6', 'a5'), move('e4', 'e5'), move('d7', 'd5'), move('e5', 'd6'),
  ];
  let local = newMatch();
  for (const [index, action] of script.entries()) {
    const active = index % 2 === 0 ? white : black;
    active.play(1, index, action);
    const accepted = await white.take('accepted', turn => turn.ply === index + 1);
    assert.deepEqual(await black.take('accepted', turn => turn.ply === accepted.ply), accepted);
    local = replayTurn(local, accepted);
    if (index === 2) {
      viewer.send({ type: 'create', name: 'Waiting room' });
      const waiting = await viewer.take('room');
      assert.ok(waiting.room);
      assert.notEqual(waiting.room.id, id);
      const missingCode = ['aaaa', 'bbbb', 'cccc'].find(code => code !== id && code !== waiting.room?.id)!;
      viewer.send({ type: 'join', roomId: missingCode, switchRoom: true });
      assert.match((await viewer.take('error')).message, /no longer open/);
      viewer.send({ type: 'join', roomId: inviteCode, switchRoom: true });
      assert.equal((await viewer.take('roomPasswordRequired')).room.id, id);
      viewer.send({ type: 'join', roomId: inviteCode, switchRoom: true, password: 'incorrect' });
      assert.match((await viewer.take('error')).message, /Incorrect/);
      viewer.send({ type: 'sync' });
      assert.equal((await viewer.take('room')).room?.id, waiting.room.id);
      viewer.send({ type: 'join', roomId: inviteCode, switchRoom: true, password: 'some password' });
      const joined = await viewer.take('room', message => message.room?.phase === 'playing' && message.room.spectators === 1);
      assert.equal(joined.room?.seats.white?.yours, false);
      assert.equal(joined.room?.seats.black?.yours, false);
      assert.equal((await viewer.take('sync')).ply, 3);
      let late = newMatch();
      for (let ply = 1; ply <= 3; ply++) late = replayTurn(late, await viewer.take('accepted', turn => turn.ply === ply));
      assert.equal(pieceAt(late, 'e4')?.id, pieceAt(local, 'e4')?.id);
      viewer.play(1, 3, move('a6', 'a5'));
      assert.match((await viewer.take('error')).message, /not your turn/);
      white.play(1, 0, move('e2', 'e4'));
      assert.match((await white.take('error')).message, /out of date/);
    } else if (index > 2) {
      assert.deepEqual(await viewer.take('accepted', turn => turn.ply === accepted.ply), accepted);
    }
    assert.equal(accepted.rolls.length, index === 6 ? 1 : 0);
  }
  assert.deepEqual(gameStatus(local), { type: 'checkmate', winner: 'white' });
  for (const peer of peers) {
    const finished = await peer.take('room', message => message.room?.phase === 'finished');
    assert.deepEqual(finished.room?.result, gameStatus(local));
  }
  viewer.send({ type: 'rematch', generation: 1 });
  await viewer.take('error');
  white.send({ type: 'rematch', generation: 1 });
  await black.take('room', message => message.room?.phase === 'finished' && message.room.seats.white?.rematch === true);
  black.send({ type: 'rematch', generation: 1 });
  for (const peer of peers) await peer.take('room', message => message.room?.phase === 'playing' && message.room.generation === 2);
  white.play(1, 0, move('e2', 'e4'));
  assert.match((await white.take('error')).message, /out of date/);

  for (const [index, action] of script.entries()) {
    (index % 2 === 0 ? white : black).play(2, index, action);
    await white.take('accepted', turn => turn.generation === 2 && turn.ply === index + 1);
  }
  await white.take('room', message => message.room?.phase === 'finished' && message.room.generation === 2);
  white.send({ type: 'end', generation: 2 });
  await black.take('room', message => message.room?.phase === 'waiting' && message.room.seated === 2 && message.room.spectators === 1);
  white.send({ type: 'ready', ready: true });
  await white.take('room', message => message.room?.seats.white?.ready === true && message.room.spectators === 1);
  black.send({ type: 'ready', ready: true });
  await white.take('room', message => message.room?.generation === 3);
  const expansion: Action = { type: 'playCard', card: 'expansion', target: squareAt(8, 1) };
  white.play(3, 0, expansion);
  const extension = await viewer.take('accepted', turn => turn.generation === 3);
  const expanded = replayTurn(newMatch(), extension);
  assert.equal(expanded.board.hasTile(squareAt(8, 1)), true);
  assert.equal(expanded.board.tiles.length, 72);
  black.play(3, 1, { type: 'playCard', card: 'vowOfAbsolution', target: 'c8' });
  const vow = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === 2);
  assert.equal(pieceAt(replayTurn(expanded, vow), 'c8')?.isKing, true);
  white.play(3, 2, { type: 'playCard', card: ultimatumCard, target: 'd1', choices: ['d2'] });
  const aimed = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === 3);
  const threatened = replayTurn(replayTurn(expanded, vow), aimed);
  assert.deepEqual([...ultimatumSquares(threatened.board, threatened.scheduledEffects)], ['d2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8']);
  const promotionTurns: Action[] = [
    { type: 'playCard', card: jailCard, target: 'a7' },
    { type: 'playCard', card: moveTheGoalpostCard },
    move('h7', 'h6'), move('a2', 'a4'), move('h6', 'h5'), move('a4', 'a5'), move('h5', 'h4'), move('a5', 'a6'),
    { type: 'playCard', card: 'bizarreMutation', target: 'a7' }, move('b2', 'b3'),
    move('a7', 'b6'), move('c2', 'c3'),
    { type: 'playCard', card: 'telekinesis', target: 'a6', choices: ['a7'] },
    { type: 'promote', square: 'a7', promotion: 'crownedJumper' }, move('e2', 'e4'),
  ];
  let promotionState = threatened;
  for (const [index, action] of promotionTurns.entries()) {
    const sequence = index + 3;
    const player = promotionState.turn === 'white' ? white : black;
    if (action.type === 'promote') {
      player.play(3, sequence, move('e2', 'e4'));
      assert.match((await player.take('error')).message, /illegal/);
    }
    player.play(3, sequence, action);
    const accepted = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === sequence + 1);
    promotionState = replayTurn(promotionState, accepted);
  }
  assert.equal(pieceAt(promotionState, 'a7')?.kind, 'crownedJumper');
  assert.equal(promotionState.sequence, promotionState.ply + 1);
  const chessdle = { type: 'playCard', card: chessdleCard, target: 'e4' } as const;
  const answer = ['king', 'queen', 'rook', 'bishop', 'knight'] as const;
  black.play(3, promotionState.sequence, chessdle);
  assert.match((await black.take('error')).message, /pattern first/);
  black.send({ type: 'chessdleCreate', generation: 3, sequence: promotionState.sequence, target: 'e4', pattern: answer });
  const sequence = promotionState.sequence + 1;
  const dealt = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === sequence);
  assert.deepEqual(dealt.action, chessdle);
  const challenged = replayTurn(promotionState, dealt);
  for (const peer of peers) {
    const { view } = await peer.take('chessdle', event => event.sequence === sequence);
    assert.deepEqual(view, { phase: 'ready', rows: [] });
  }
  white.play(3, sequence, move('e4', 'e5'));
  assert.match((await white.take('error')).message, /illegal/);
  viewer.send({ type: 'chessdleStart', generation: 3, sequence });
  assert.match((await viewer.take('error')).message, /not your turn/);
  white.send({ type: 'chessdleStart', generation: 3, sequence });
  const started = await viewer.take('chessdle', event => event.view.phase === 'guessing');
  assert.equal('answer' in started.view, false);
  for (let attempt = 0; attempt < 5; attempt++) {
    white.send({ type: 'chessdleGuess', generation: 3, sequence, attempt, pattern: ['pawn', 'pawn', 'pawn', 'pawn', 'pawn'] });
    const { view } = await viewer.take('chessdle', event => event.view.rows.length === attempt + 1);
    if (attempt < 4) {
      assert.equal('answer' in view, false);
      assert.deepEqual(view.rows[attempt].marks, Array(5).fill('absent'));
      if (attempt === 0) {
        viewer.send({ type: 'sync' });
        assert.equal((await viewer.take('sync', sync => sync.generation === 3)).ply, sequence);
        const replayed = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === sequence);
        assert.deepEqual(replayed.action, chessdle);
        const resumed = await viewer.take('chessdle', event => event.view.rows.length === 1);
        assert.equal('answer' in resumed.view, false);
      }
    } else {
      assert.equal(view.phase, 'revealed');
      if (view.phase !== 'revealed') assert.fail('Missing answer reveal');
      assert.equal(view.outcome, 'attempts');
      assert.deepEqual(view.answer, answer);
    }
  }
  assert.equal(pieceAt(challenged, 'e4')?.kind, 'pawn');
  white.send({ type: 'chessdleContinue', generation: 3, sequence });
  const settled = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === sequence + 1);
  const settledState = replayTurn(challenged, settled);
  assert.equal(pieceAt(settledState, 'e4'), null);
  assert.equal(settledState.turn, 'white');
  assert.equal(settledState.ply, challenged.ply);

  const secondSequence = settledState.sequence + 1;
  white.send({ type: 'chessdleCreate', generation: 3, sequence: settledState.sequence, target: 'a8', pattern: answer });
  const secondChallenge = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === secondSequence);
  const secondState = replayTurn(settledState, secondChallenge);
  white.send({ type: 'chessdleForfeit', generation: 3, sequence: secondSequence });
  assert.match((await white.take('error')).message, /not your turn/);

  black.send({ type: 'chessdleStart', generation: 3, sequence: secondSequence });
  await white.take('chessdle', event => event.sequence === secondSequence && event.view.phase === 'guessing');
  const submitted = ['king', 'rook', 'pawn', 'bishop', 'pawn'] as const;
  black.send({ type: 'chessdleGuess', generation: 3, sequence: secondSequence, attempt: 0, pattern: submitted });
  const watching = await white.take('chessdle', event => event.sequence === secondSequence && event.view.rows.length === 1);
  assert.deepEqual(watching.view.rows[0], { guess: submitted, marks: ['correct', 'present', 'absent', 'correct', 'absent'] });
  assert.equal('answer' in watching.view, false);

  black.send({ type: 'chessdleForfeit', generation: 3, sequence: secondSequence });
  const forfeited = await white.take('chessdle', event => event.sequence === secondSequence && event.view.phase === 'revealed');
  assert.deepEqual(forfeited.view, { phase: 'revealed', outcome: 'forfeit', answer, rows: watching.view.rows });
  assert.equal(pieceAt(secondState, 'a8')?.kind, 'rook');
  black.send({ type: 'chessdleContinue', generation: 3, sequence: secondSequence });
  const secondResolution = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === secondSequence + 1);
  const finalState = replayTurn(secondState, secondResolution);
  assert.equal(pieceAt(finalState, 'a8'), null);
  assert.equal(finalState.turn, 'black');

  assert.equal(finalState.graveyards.white.pawn, 1);
  assert.equal(finalState.graveyards.black.rook, 1);
  black.play(3, finalState.sequence, move('h4', 'h3'));
  const advanced = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === finalState.sequence + 1);
  const beforeRaise = replayTurn(finalState, advanced);
  white.play(3, beforeRaise.sequence, { type: 'playCard', card: actualZombiesCard, choices: ['e2'] });
  const raised = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === beforeRaise.sequence + 1);
  const afterRaise = replayTurn(beforeRaise, raised);
  assert.equal(afterRaise.graveyards.white.pawn, undefined);
  assert.equal(pieceAt(afterRaise, 'e2')?.isZombie, true);

  const control = { type: 'playCard', card: mindControlCard, move: { type: 'move', from: 'e2', to: 'e3' } } as const;
  black.play(3, afterRaise.sequence, control);
  const controlled = await viewer.take('accepted', turn => turn.generation === 3 && turn.ply === afterRaise.sequence + 1);
  assert.deepEqual(controlled.action, control);
  const afterControl = replayTurn(afterRaise, controlled);
  assert.equal(pieceAt(afterControl, 'e3'), pieceAt(afterRaise, 'e2'));
  assert.equal(afterControl.turn, 'white');

  viewer.send({ type: 'sync' });
  assert.equal((await viewer.take('sync', sync => sync.generation === 3)).ply, afterControl.sequence);
  await black.close();
  const reset = await viewer.take('room', message => message.room?.phase === 'waiting' && message.room.seated === 1 && message.room.spectators === 1);
  assert.equal(reset.room?.seats.white?.ready, false);
  viewer.send({ type: 'seat', color: 'black' });
  await viewer.take('room', message => message.room?.phase === 'waiting' && message.room.seats.black?.yours === true);
  viewer.send({ type: 'leave' });
  await viewer.take('room', message => message.room === null);
});

test('Random rooms use both votes and send draws only to the owner, including on replay', { timeout: 15_000 }, async t => {
  const server = createGameServer();
  const peers: Peer[] = [];
  t.after(async () => {
    await Promise.all(peers.map(peer => peer.close()));
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  for (const path of ['/', '/local', '/ui/lobby.ts']) {
    const response = await fetch('http://127.0.0.1:' + port + path, { method: 'HEAD' });
    assert.equal(response.status, 200, path);
  }
  for (let index = 0; index < 3; index++) {
    const peer = new Peer('ws://127.0.0.1:' + port + socketPath);
    peers.push(peer);
    await peer.take('rooms');
  }
  const [white, black, viewer] = peers;
  white.send({ type: 'create', name: 'Shared deck', mode: 'random' });
  const { room } = await white.take('room');
  assert.ok(room);
  assert.equal(room.drawEvery, null);
  const { rooms } = await black.take('rooms', message => message.rooms.some(candidate => candidate.id === room.id));
  assert.equal(rooms.find(candidate => candidate.id === room.id)?.mode, 'random');
  black.send({ type: 'join', roomId: room.id });
  await black.take('room');
  white.send({ type: 'seat', color: 'white' });
  black.send({ type: 'seat', color: 'black' });
  await white.take('room', message => Boolean(message.room?.seats.white?.yours));
  await black.take('room', message => Boolean(message.room?.seats.black?.yours));

  white.send({ type: 'ready', ready: true });
  assert.match((await white.take('error')).message, /positive whole number/);
  black.send({ type: 'ready', ready: true, drawVote: 1.5 });
  assert.match((await black.take('error')).message, /positive whole number/);
  white.send({ type: 'ready', ready: true, drawVote: 3 });
  await white.take('room', message => message.room?.seats.white?.drawVote === 3);
  white.send({ type: 'ready', ready: true, drawVote: 7 });
  assert.match((await white.take('error')).message, /Unlock/);
  black.send({ type: 'ready', ready: true, drawVote: 1 });
  for (const peer of [white, black]) {
    const playing = await peer.take('room', message => message.room?.generation === 1);
    assert.equal(playing.room?.drawEvery, 2);
  }

  white.play(1, 0, { type: 'playCard', card: holyHellCard });
  assert.match((await white.take('error')).message, /illegal/);
  let whiteState = newMatch(undefined, 'random');
  let blackState = newMatch(undefined, 'random');
  const moves = [['e2', 'e4'], ['a7', 'a6'], ['e4', 'e5'], ['d7', 'd5']] as const;
  for (const [index, [from, to]] of moves.entries()) {
    const actor = index % 2 === 0 ? white : black;
    actor.play(1, index, { type: 'move', from, to });
    const whitePacket = await white.take('accepted', message => message.ply === index + 1);
    const blackPacket = await black.take('accepted', message => message.ply === index + 1);
    assert.equal(whitePacket.drawnCard !== undefined, index === 2);
    assert.equal(blackPacket.drawnCard !== undefined, index === 3);
    whiteState = replayTurn(whiteState, whitePacket, { color: 'white', drawEvery: 2 });
    blackState = replayTurn(blackState, blackPacket, { color: 'black', drawEvery: 2 });
  }
  assert.equal(whiteState.hands.white.length, 1);
  assert.equal(blackState.hands.black.length, 1);
  assert.notEqual(whiteState.hands.white[0], blackState.hands.black[0]);
  assert.deepEqual(whiteState.hands.black, []);
  assert.deepEqual(blackState.hands.white, []);

  viewer.send({ type: 'join', roomId: room.id });
  const joined = await viewer.take('room', message => message.room?.generation === 1);
  assert.equal(joined.room?.drawEvery, 2);
  assert.equal((await viewer.take('sync')).ply, 4);
  let view = newMatch(undefined, 'random');
  for (let ply = 1; ply <= 4; ply++) {
    const accepted = await viewer.take('accepted', message => message.ply === ply);
    assert.equal(accepted.drawnCard, undefined);
    view = replayTurn(view, accepted, { color: null, drawEvery: 2 });
  }
  assert.equal(pieceAt(view, 'd5')?.id, pieceAt(whiteState, 'd5')?.id);
  assert.deepEqual(view.hands, { white: [], black: [] });

  white.send({ type: 'sync' });
  assert.equal((await white.take('sync')).ply, 4);
  assert.equal((await white.take('accepted', message => message.ply === 3)).drawnCard, whiteState.hands.white[0]);
  assert.equal((await white.take('accepted', message => message.ply === 4)).drawnCard, undefined);

  const undrawn = whiteState.hands.white[0] === holyHellCard ? boardRotationCard : holyHellCard;
  white.play(1, 4, { type: 'playCard', card: undrawn });
  assert.match((await white.take('error')).message, /illegal/);

});
