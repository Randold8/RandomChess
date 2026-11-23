import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { createGameServer } from '../server.mjs';
import { gameStatus, holyHellCard, pieceAt, squareAt } from '../src/engine.ts';
import type { Action, Square } from '../src/engine.ts';
import { newMatch, replayTurn } from '../src/multiplayer/game.ts';
import { decodeTurn, encodeTurn, socketPath, socketProtocol } from '../src/multiplayer/packets.ts';
import type { AcceptedPacket } from '../src/multiplayer/packets.ts';
import type { RoomCommand, RoomEvent } from '../src/multiplayer/rooms.ts';

test('binary packets keep ordinary moves to five bytes and encode extensions', () => {
  const base = { type: 'command', generation: 3, ply: 42 } as const;
  const move = { ...base, action: { type: 'move', from: 'e2', to: 'e4' } } as const;
  assert.deepEqual([...encodeTurn(move)], [1, 3, 42, 12, 28]);
  const actions: Action[] = [
    move.action,
    { type: 'move', from: 'd7', to: squareAt(3, 8), promotion: 'knight' },
    { type: 'jump', from: squareAt(-2, 3), path: [squareAt(0, 5), squareAt(2, 7), squareAt(4, 9)] },
    { type: 'playCard', card: 'expansion', target: squareAt(-1000, 1500) },
    { type: 'playCard', card: 'telekinesis', target: 'e2', choices: ['e3'] },
    { type: 'playCard', card: 'onslaught', choices: ['a2', 'b2'] },
    { type: 'playCard', card: holyHellCard },
  ];
  for (const action of actions) {
    const packet = { ...base, generation: 300, ply: 130, action };
    assert.deepEqual(decodeTurn(encodeTurn(packet)), packet);
  }
  const accepted = { ...move, type: 'accepted', rolls: [0, 0.99991] } as const;
  assert.deepEqual(decodeTurn(encodeTurn(accepted)), accepted);
  for (const bytes of [[1, 3, 42, 12], [1, 3, 42, 12, 28, 0], [1, 3, 42, 65, 28], [1, 128, 0, 42, 12, 28]]) {
    assert.throws(() => decodeTurn(Uint8Array.from(bytes)), /Invalid turn packet/);
  }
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

test('two players and a late spectator can finish, rematch, and reseat over real WebSockets', { timeout: 15_000 }, async t => {
  const server = createGameServer();
  const peers: Peer[] = [];
  t.after(async () => {
    await Promise.all(peers.map(peer => peer.close()));
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  const home = await fetch('http://127.0.0.1:' + port);
  assert.match(await home.text(), /Random Chess.*<\/title>/);
  assert.equal((await fetch('http://127.0.0.1:' + port + '/ui/lobby.ts')).status, 200);

  async function connect() {
    const peer = new Peer('ws://127.0.0.1:' + port + socketPath);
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
  assert.equal(room.phase, 'waiting');
  const { rooms } = await black.take('rooms', message => message.rooms.some(room => room.id === id));
  assert.equal(rooms[0].passwordRequired, true);
  assert.doesNotMatch(JSON.stringify(rooms), /some password|digest|salt/);
  black.send({ type: 'join', roomId: id, password: 'incorrect' });
  assert.match((await black.take('error')).message, /Incorrect/);
  black.send({ type: 'join', roomId: id, password: 'some password' });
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
      viewer.send({ type: 'join', roomId: id, password: 'some password' });
      await viewer.take('room', message => message.room?.phase === 'playing' && message.room.spectators === 1);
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
  assert.equal(replayTurn(newMatch(), extension).board.hasTile(squareAt(8, 1)), true);
  await black.close();
  const reset = await viewer.take('room', message => message.room?.phase === 'waiting' && message.room.seated === 1 && message.room.spectators === 1);
  assert.equal(reset.room?.seats.white?.ready, false);
  viewer.send({ type: 'seat', color: 'black' });
  await viewer.take('room', message => message.room?.phase === 'waiting' && message.room.seats.black?.yours === true);
  viewer.send({ type: 'leave' });
  await viewer.take('room', message => message.room === null);
});
