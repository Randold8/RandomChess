import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { WebSocket, WebSocketServer } from 'ws';
import { applyAction, chessdleCard, gameStatus, isSquare, publicGameStatus } from './src/engine.ts';
import { ChessdleRound, isChessdlePattern } from './src/rules/chessdle.ts';
import { addCardToHand, newMatch, turnsUntilDraw } from './src/multiplayer/game.ts';
import { isDrawVote, RandomDeck, resolveDrawInterval } from './src/multiplayer/random-deck.ts';
import { decodeTurn, encodeTurn, socketPath, socketProtocol } from './src/multiplayer/packets.ts';

const derivePassword = promisify(scrypt);
const colors = ['white', 'black'];

class RequestError extends Error {}

function requireCondition(condition, message) {
  if (!condition) throw new RequestError(message);
}

function readPassword(value) {
  const password = value ?? '';
  requireCondition(typeof password === 'string' && password.length <= 128, 'Passwords can contain up to 128 characters.');
  return password;
}

function permitUpgrade(request, endpoint) {
  if (request.url !== endpoint) return false;
  if (!request.headers['sec-websocket-protocol']?.split(',').some(value => value.trim() === socketProtocol)) return false;
  if (!request.headers.origin) return true;
  try {
    const { host, protocol } = new URL(request.headers.origin);
    return host === request.headers.host && (protocol === 'https:' || protocol === 'http:');
  } catch {
    return false;
  }
}

export function attachMultiplayer(server, basePath = '') {
  const endpoint = basePath + socketPath;
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024,
    handleProtocols: protocols => protocols.has(socketProtocol) ? socketProtocol : false,
  });
  const rooms = new Map();
  const clients = new Set();

  server.on('upgrade', (request, socket, head) => {
    if (!permitUpgrade(request, endpoint)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws));
  });

  function send(client, message) {
    if (client.socket.readyState !== WebSocket.OPEN) return;
    if (client.socket.bufferedAmount > 1024 * 1024) {
      client.socket.terminate();
      return;
    }
    client.socket.send(message instanceof Uint8Array ? message : JSON.stringify(message));
  }

  function phases(room) {
    if (!room.match) return 'waiting';
    return room.match.result ? 'finished' : 'playing';
  }

  function summary(room) {
    const seated = colors.filter(color => room.seats[color]).length;
    return {
      id: room.id, name: room.name, mode: room.mode, passwordRequired: Boolean(room.password), phase: phases(room),
      seated, spectators: room.members.size - seated,
    };
  }

  function roomUpdate(room, client) {
    const seat = color => {
      const entry = room.seats[color];
      return entry ? { yours: entry.client === client, ready: entry.ready, rematch: entry.rematch, drawVote: entry.ready ? entry.drawVote : null } : null;
    };
    send(client, {
      type: 'room',
      room: {
        ...summary(room),
        seats: { white: seat('white'), black: seat('black') },
        generation: room.match?.generation ?? null,
        drawEvery: room.match?.draw?.interval ?? null,
        ply: room.match?.state.sequence ?? 0,
        result: room.match?.result ?? null,
      },
    });
  }

  function sendRoomList(recipients) {
    const message = { type: 'rooms', rooms: [...rooms.values()].map(summary) };
    for (const client of recipients) {
      if (!client.room) send(client, message);
    }
  }

  function publish(room) {
    for (const client of room.members) roomUpdate(room, client);
    sendRoomList(clients);
  }

  function seating(room, client) {
    return colors.find(color => room.seats[color]?.client === client);
  }

  function wait(room) {
    room.match?.chessdle?.close();
    room.match = null;
    for (const seat of Object.values(room.seats)) {
      if (seat) {
        seat.ready = false;
        seat.rematch = false;
      }
    }
  }

  function leave(client, notify = true) {
    const room = client.room;
    if (!room) return;
    room.members.delete(client);
    client.room = null;
    const color = seating(room, client);
    if (color) {
      room.seats[color] = null;
      wait(room);
    }
    if (notify) send(client, { type: 'room', room: null });
    if (room.members.size) publish(room);
    else {
      rooms.delete(room.id);
      sendRoomList(clients);
    }
  }

  function sendTurn(record, color, client) {
    const draw = record.privateDraw;
    send(client, draw && draw.color === color ? draw.bytes : record.publicBytes);
  }

  function replay(room, client) {
    const match = room.match;
    if (!match) return;
    send(client, { type: 'sync', generation: match.generation, ply: match.state.sequence });
    const color = seating(room, client);
    for (const record of match.packets) sendTurn(record, color, client);
    sendChessdle(match, [client]);
  }

  function sendChessdle(match, recipients) {
    if (!match.chessdle || !match.state.chessdle) return;
    const message = { type: 'chessdle', generation: match.generation, sequence: match.state.chessdle.sequence, view: match.chessdle.view() };
    for (const client of recipients) send(client, message);
  }

  function join(room, client) {
    client.room = room;
    room.members.add(client);
    publish(room);
    replay(room, client);
  }

  function start(room) {
    for (const seat of Object.values(room.seats)) seat.rematch = false;
    const draw = room.mode === 'random' ? {
      interval: resolveDrawInterval(room.seats.white.drawVote, room.seats.black.drawVote),
      deck: new RandomDeck(),
    } : null;
    room.match = { generation: ++room.generation, state: newMatch(undefined, room.mode), packets: [], result: null, draw, chessdle: null };
  }

  async function roomCommand(client, message) {
    const room = client.room;
    if (message?.type === 'create') {
      requireCondition(!room, 'Leave your current room first.');
      const name = typeof message.name === 'string' ? message.name.trim() : '';
      requireCondition(name.length > 0 && name.length <= 60, 'Enter a room name between 1 and 60 characters.');
      const mode = message.mode === undefined ? 'testing' : message.mode;
      requireCondition(mode === 'random' || mode === 'testing', 'Choose Random or Testing mode.');
      const password = readPassword(message.password);
      const salt = password ? randomBytes(16) : null;
      const digest = salt ? await derivePassword(password, salt, 32) : null;
      if (!clients.has(client)) return;
      let id;
      do {
        id = randomBytes(3).toString('base64url');
      } while (rooms.has(id));
      const created = {
        id, name, mode, password: salt ? { salt, digest } : null, generation: 0, match: null,
        members: new Set(), seats: { white: null, black: null },
      };
      rooms.set(created.id, created);
      join(created, client);
      return;
    }
    if (message?.type === 'join') {
      const switching = message.switchRoom === true;
      requireCondition(!room || switching, 'Leave your current room first.');
      const destination = rooms.get(message.roomId);
      requireCondition(destination, 'This room is no longer open.');
      if (destination === room) return;
      const password = readPassword(message.password);
      if (destination.password) {
        if (!password && switching) {
          send(client, { type: 'roomPasswordRequired', room: summary(destination) });
          return;
        }
        const { salt, digest } = destination.password;
        requireCondition(password, 'Enter the room password.');
        requireCondition(timingSafeEqual(await derivePassword(password, salt, 32), digest), 'Incorrect room password.');
      }
      if (!clients.has(client)) return;
      requireCondition(rooms.get(destination.id) === destination, 'This room is no longer open.');
      if (room) leave(client, false);
      join(destination, client);
      return;
    }

    requireCondition(room, 'Join a room first.');
    const color = seating(room, client);
    const seat = color ? room.seats[color] : null;
    switch (message?.type) {
      case 'chessdleCreate':
      case 'chessdleStart':
      case 'chessdleGuess':
      case 'chessdleForfeit':
      case 'chessdleContinue':
        chessdleCommand(room, color, message);
        return;
      case 'leave':
        leave(client);
        return;
      case 'sync':
        roomUpdate(room, client);
        replay(room, client);
        return;
      case 'seat': {
        const next = message.color;
        requireCondition(next === null || colors.includes(next), 'Choose White or Black.');
        requireCondition(!room.match && !seat?.ready, 'Unlock your seat first.');
        if (next === color || (next === null && !color)) return;
        requireCondition(next === null || !room.seats[next], 'That color already has a player.');
        if (color) room.seats[color] = null;
        if (next) room.seats[next] = { client, ready: false, rematch: false, drawVote: null };
        break;
      }
      case 'ready':
        requireCondition(!room.match && seat && typeof message.ready === 'boolean', 'Choose a color before locking in.');
        if (message.ready && room.mode === 'random') {
          requireCondition(!seat.ready, 'Unlock your seat before changing your vote.');
          requireCondition(isDrawVote(message.drawVote), 'Vote for a positive whole number of turns.');
          seat.drawVote = message.drawVote;
        }
        seat.ready = message.ready;
        if (room.seats.white?.ready && room.seats.black?.ready) start(room);
        break;
      case 'rematch':
      case 'end':
        requireCondition(seat && room.match?.result && room.match.generation === message.generation, 'There is no finished match to vote on.');
        if (message.type === 'end') wait(room);
        else {
          seat.rematch = true;
          if (room.seats.white.rematch && room.seats.black.rematch) start(room);
        }
        break;
      default:
        throw new RequestError('Unknown room command.');
    }
    publish(room);
  }

  function turnCommand(client, bytes) {
    let packet;
    try {
      packet = decodeTurn(bytes);
    } catch {
      throw new RequestError('Invalid turn packet.');
    }
    const room = client.room;
    const match = room?.match;
    requireCondition(packet.type === 'command' && match && !match.result, 'There is no active match.');
    requireCondition(packet.generation === match.generation && packet.ply === match.state.sequence, 'That action is out of date.');
    requireCondition(seating(room, client) === match.state.turn, 'It is not your turn.');
    requireCondition(packet.action.type !== 'playCard' || packet.action.card !== chessdleCard, 'Enter a Chessdle pattern first.');
    acceptAction(room, packet.action);
  }

  function chessdleCommand(room, color, message) {
    const { match } = room;
    requireCondition(match && !match.result && message.generation === match.generation
      && message.sequence === match.state.sequence, 'That Chessdle action is out of date.');
    requireCondition(color === match.state.turn, 'It is not your turn.');
    if (message.type === 'chessdleCreate') {
      requireCondition(isSquare(message.target) && isChessdlePattern(message.pattern), 'Choose a piece and five Chessdle symbols.');
      acceptAction(room, { type: 'playCard', card: chessdleCard, target: message.target, endRotation: message.endRotation }, message.pattern);
      return;
    }
    const round = match.chessdle;
    requireCondition(round, 'There is no active Chessdle challenge.');
    let accepted;
    switch (message.type) {
      case 'chessdleStart': accepted = round.start(); break;
      case 'chessdleGuess': accepted = round.guess(message.pattern, message.attempt); break;
      case 'chessdleForfeit': accepted = round.forfeit(); break;
      case 'chessdleContinue': accepted = round.continue(); break;
    }
    if (!accepted) sendChessdle(match, room.members);
  }

  function acceptAction(room, action, pattern) {
    const { match } = room;
    const rolls = [];
    let next;
    try {
      next = applyAction(match.state, action, () => {
        const value = Math.random();
        rolls.push(value);
        return value;
      });
    } catch (error) {
      if (error.message === 'Illegal action for ' + match.state.turn) throw new RequestError('That action is illegal.');
      throw error;
    }
    const status = gameStatus(next);
    const color = match.state.turn;
    const outcome = !match.draw ? undefined
      : status.type === 'checkmate' && status.winner === 'yellow' ? 'yellow'
      : status.type === 'playing' && publicGameStatus(next).type !== 'playing' ? 'playing'
      : undefined;
    const accepted = {
      type: 'accepted', generation: match.generation, action, ply: next.sequence, rolls,
      ...(outcome && { outcome }),
    };
    const record = { publicBytes: encodeTurn(accepted) };
    if (next.ply !== match.state.ply && status.type === 'playing' && match.draw && turnsUntilDraw(match.state.ply, color, match.draw.interval) === 1) {
      const card = match.draw.deck.draw(color);
      next = addCardToHand(next, color, card);
      record.privateDraw = { color, bytes: encodeTurn({ ...accepted, drawnCard: card }) };
    }
    match.state = next;
    if (pattern && next.chessdle) {
      const round = new ChessdleRound(pattern, () => sendChessdle(match, room.members), won => {
        if (room.match !== match || match.chessdle !== round) return;
        match.chessdle = null;
        acceptAction(room, { type: 'resolveChessdle', won });
      });
      match.chessdle = round;
    }
    match.packets.push(record);
    if (status.type !== 'playing') match.result = status;
    for (const member of room.members) sendTurn(record, seating(room, member), member);
    if (pattern) sendChessdle(match, room.members);
    if (match.result) publish(room);
  }

  sockets.on('connection', socket => {
    const client = { socket, room: null, alive: true, working: false, window: Date.now(), messages: 0 };
    clients.add(client);
    socket.on('error', () => socket.terminate());
    socket.on('pong', () => { client.alive = true; });
    socket.on('close', () => {
      clients.delete(client);
      leave(client);
    });
    socket.on('message', async (data, binary) => {
      if (Date.now() - client.window >= 10_000) {
        client.window = Date.now();
        client.messages = 0;
      }
      if (++client.messages > 60) {
        socket.close(1008, 'Too many requests');
        return;
      }
      let scope = binary ? 'turn' : 'room';
      if (client.working) {
        send(client, { type: 'error', scope, message: 'Wait for your previous request to finish.' });
        return;
      }
      client.working = true;
      try {
        if (binary) turnCommand(client, data);
        else {
          let message;
          try {
            message = JSON.parse(data.toString());
          } catch {
            throw new RequestError('Invalid room message.');
          }
          if (message?.type === 'chessdleCreate') scope = 'turn';
          await roomCommand(client, message);
        }
      } catch (error) {
        if (!(error instanceof RequestError)) console.error(error);
        send(client, { type: 'error', scope, message: error instanceof RequestError ? error.message : 'The request failed.' });
      } finally {
        client.working = false;
      }
    });
    sendRoomList([client]);
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) client.socket.terminate();
      else if (client.socket.readyState === WebSocket.OPEN) {
        client.alive = false;
        client.socket.ping();
      }
    }
  }, 25_000);
  heartbeat.unref();
  server.on('close', () => {
    clearInterval(heartbeat);
    for (const room of rooms.values()) room.match?.chessdle?.close();
    sockets.close();
  });
}
