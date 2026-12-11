import { closeOnlineMatch, openOnlineMatch, refreshOnlineControls, showChessdle, showOnlineTurn } from './app.ts';
import type { Action, Color, PieceColor, RotationDirection, Square } from '../src/engine.ts';
import type { ChessdlePattern } from '../src/rules/chessdle.ts';
import { decodeTurn, encodeTurn, socketPath, socketProtocol } from '../src/multiplayer/packets.ts';
import type { AcceptedPacket } from '../src/multiplayer/packets.ts';
import { roomCodeFromHash } from '../src/multiplayer/rooms.ts';
import type { ChessdleReply, GameMode, RoomCommand, RoomEvent, RoomSummary, RoomView } from '../src/multiplayer/rooms.ts';

function byId<Element extends HTMLElement = HTMLElement>(id: string): Element {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element: ' + id);
  return element as Element;
}

const title = byId('title-screen');
const browser = byId('room-browser');
const waiting = byId('waiting-room');
const game = byId('game');
const masthead = byId('masthead');
const notice = byId('network-notice');
const roomDialog = byId<HTMLDialogElement>('room-dialog');
const roomForm = byId<HTMLFormElement>('room-form');
const nameInput = byId<HTMLInputElement>('room-name');
const modeInput = byId<HTMLSelectElement>('room-mode');
const drawVote = byId<HTMLInputElement>('draw-vote');
const passwordInput = byId<HTMLInputElement>('room-password');
const listStatus = byId('room-list-status');
const createRoom = byId<HTMLButtonElement>('create-room');
const roomList = byId('room-list');
const lockSeat = byId<HTMLButtonElement>('lock-seat');
const releaseSeat = byId<HTMLButtonElement>('release-seat');
const voteRematch = byId<HTMLButtonElement>('rematch');
const resultPanel = byId('match-result');
const gameBase = new URL('../', import.meta.url);
const local = location.pathname === new URL('local', gameBase).pathname;

let socket: WebSocket | null = null;
let screen: 'title' | 'browser' = 'title';
let rooms: RoomSummary[] = [];
let pendingRoomCode: string | null = null;
let room: RoomView | null = null;
let joining: RoomSummary | null = null;
let joiningFromLink = false;
let boardOpen = false;
let receivedPly = 0;
let pendingMove = false;
let presentingTurn = false;
let waitingForSync = false;
let replay: { ply: number; turns: AcceptedPacket[] } | null = null;
const queue: AcceptedPacket[] = [];

function connected() {
  return socket?.readyState === WebSocket.OPEN;
}

function ownColor(): Color | null {
  if (room?.seats.white?.yours) return 'white';
  if (room?.seats.black?.yours) return 'black';
  return null;
}

function nameOf(color: PieceColor): string {
  return color[0].toUpperCase() + color.slice(1);
}

function modeName(mode: GameMode) {
  return mode === 'random' ? 'Random' : 'Testing';
}

function setNotice(message = '') {
  notice.textContent = message;
  notice.hidden = !message;
}

function setRoomHash(code: string | null) {
  const url = new URL(location.href);
  url.hash = code ?? '';
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

function joinRoomFromLink() {
  if (!pendingRoomCode || !connected()) return;
  const roomId = pendingRoomCode;
  pendingRoomCode = null;
  send({ type: 'join', roomId, switchRoom: true });
}

function followRoomLink() {
  if (local) return;
  const code = roomCodeFromHash(location.hash);
  pendingRoomCode = null;
  if (!location.hash || code === room?.id) return;
  if (!code) {
    setNotice('Room links use a four-character code.');
    if (room) setRoomHash(room.id);
    return;
  }

  pendingRoomCode = code;
  screen = 'browser';
  if (roomDialog.open) roomDialog.close();
  connect();
  joinRoomFromLink();
  render();
}

function send(command: RoomCommand) {
  if (!connected() || !socket) {
    setNotice('The connection is unavailable.');
    return;
  }
  setNotice();
  socket.send(JSON.stringify(command));
}

function submit(action: Action) {
  if (!canSubmit() || !socket || room?.generation == null) return;
  try {
    const bytes = encodeTurn({ type: 'command', generation: room.generation, ply: receivedPly, action });
    socket.send(bytes);
    pendingMove = true;
    setNotice();
  } catch {
    setNotice('The turn could not be sent.');
  }
}

function canSubmit() {
  return connected() && room?.phase === 'playing' && !pendingMove && !presentingTurn && !waitingForSync;
}

function createChessdle(target: Square, pattern: ChessdlePattern, endRotation?: RotationDirection) {
  if (!canSubmit() || room?.generation == null) return;
  send({ type: 'chessdleCreate', generation: room.generation, sequence: receivedPly, target, pattern, endRotation });
  pendingMove = true;
}

function replyChessdle(sequence: number, command: ChessdleReply) {
  if (!canSubmit() || room?.generation == null || sequence !== receivedPly) return;
  send({ ...command, generation: room.generation, sequence });
}

function clearBoardStream() {
  if (boardOpen) closeOnlineMatch();
  boardOpen = false;
  receivedPly = 0;
  pendingMove = false;
  presentingTurn = false;
  waitingForSync = false;
  replay = null;
  queue.length = 0;
}

function installBoard(turns: readonly AcceptedPacket[]) {
  receivedPly = turns.length;
  replay = null;
  waitingForSync = false;
  boardOpen = true;
  render();
  try {
    if (!room) throw new Error('Missing room');
    const color = ownColor();
    const draw = room.drawEvery === null ? undefined : { color, drawEvery: room.drawEvery };
    if (room.mode === 'random' && !draw) throw new Error('Missing draw interval');
    const matchSeed = room.id + ':' + room.generation;
    openOnlineMatch({ color, draw, matchSeed, canSubmit, submit, createChessdle, replyChessdle }, turns);
  } catch {
    clearBoardStream();
    setNotice('The match could not be loaded. Exit the room and rejoin to try again.');
    render();
  }
}

function acceptRoom(next: RoomView | null) {
  const previousColor = ownColor();
  const changedRoom = next?.id !== room?.id;
  const changedMatch = next?.generation !== room?.generation;
  room = next;
  if (next) screen = 'browser';
  if (changedRoom) setRoomHash(next?.id ?? null);
  const nextColor = ownColor();
  if (changedRoom || previousColor !== nextColor) {
    drawVote.value = String((nextColor && next?.seats[nextColor]?.drawVote) || drawVote.defaultValue);
  }
  if (changedRoom || changedMatch) {
    clearBoardStream();
    setNotice();
    if (roomDialog.open) roomDialog.close();
    if (next?.generation != null) {
      if (!next.ply) installBoard([]);
      else waitingForSync = true;
    }
  }
  render();
}

function requestSync() {
  if (waitingForSync || !room?.generation) return;
  clearBoardStream();
  waitingForSync = true;
  send({ type: 'sync' });
  render();
}

function drainTurns() {
  if (presentingTurn || !boardOpen || !queue.length) return;
  const turn = queue.shift()!;
  presentingTurn = true;
  try {
    showOnlineTurn(turn, () => {
      presentingTurn = false;
      pendingMove = false;
      if (queue.length) drainTurns();
      else {
        refreshOnlineControls();
        renderResult();
      }
    });
  } catch {
    requestSync();
  }
}

function receiveTurn(bytes: ArrayBuffer) {
  const turn = decodeTurn(new Uint8Array(bytes));
  if (turn.type !== 'accepted' || !room || turn.generation !== room.generation) return;
  if (replay) {
    if (turn.ply !== replay.turns.length + 1) throw new Error('Incomplete replay');
    replay.turns.push(turn);
    if (turn.ply === replay.ply) installBoard(replay.turns);
    return;
  }
  if (waitingForSync) return;
  if (!boardOpen || turn.ply !== receivedPly + 1) {
    requestSync();
    return;
  }
  receivedPly = turn.ply;
  queue.push(turn);
  drainTurns();
}

function receiveEvent(event: RoomEvent) {
  switch (event.type) {
    case 'rooms':
      rooms = event.rooms;
      if (!browser.hidden) renderRooms();
      break;
    case 'room':
      acceptRoom(event.room);
      break;
    case 'roomPasswordRequired':
      if (roomCodeFromHash(location.hash) === event.room.id) promptRoom(event.room, true);
      break;
    case 'sync':
      if (event.generation !== room?.generation) break;
      if (!event.ply && boardOpen && receivedPly === 0) break;
      clearBoardStream();
      if (event.ply) {
        waitingForSync = true;
        replay = { ply: event.ply, turns: [] };
        render();
      } else installBoard([]);
      break;
    case 'chessdle':
      if (boardOpen && event.generation === room?.generation) showChessdle(event.sequence, event.view);
      break;
    case 'error':
      if (event.scope === 'turn') {
        pendingMove = false;
        if (boardOpen) refreshOnlineControls();
      } else if (room) setRoomHash(room.id);
      setNotice(event.message);
      break;
  }
}

function connect() {
  if (socket && socket.readyState !== WebSocket.CLOSED) return;
  const url = new URL('.' + socketPath, gameBase);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const connection = new WebSocket(url, socketProtocol);
  connection.binaryType = 'arraybuffer';
  socket = connection;
  connection.addEventListener('open', () => {
    setNotice();
    render();
    joinRoomFromLink();
  });
  connection.addEventListener('message', event => {
    try {
      if (typeof event.data === 'string') receiveEvent(JSON.parse(event.data));
      else receiveTurn(event.data);
    } catch {
      if (replay) {
        clearBoardStream();
        render();
        setNotice('The match history could not be loaded.');
      } else if (room?.generation) requestSync();
      else setNotice('The server sent an unreadable message.');
    }
  });
  connection.addEventListener('close', () => {
    if (socket !== connection) return;
    socket = null;
    rooms = [];
    acceptRoom(null);
    if (roomDialog.open) roomDialog.close();
    if (screen === 'browser') {
      setNotice('Disconnected from the server. Reconnecting…');
      window.setTimeout(() => { if (screen === 'browser') connect(); }, 1500);
    }
  });
}

function detail(text: string) {
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  return paragraph;
}

function button(label: string, action: () => void) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'button button-outline';
  element.textContent = label;
  element.addEventListener('click', action);
  return element;
}

function renderRooms() {
  createRoom.disabled = !connected();
  listStatus.hidden = connected() && rooms.length > 0;
  listStatus.textContent = connected() ? 'No public rooms yet.' : 'Connecting…';
  roomList.replaceChildren(...rooms.map(summary => {
    const item = document.createElement('li');
    const content = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = summary.name;
    const state = summary.phase === 'waiting' ? summary.seated + '/2 seats taken'
      : summary.phase === 'playing' ? 'Match in progress' : 'Match finished';
    content.append(name, detail(modeName(summary.mode) + ' · ' + state + (summary.passwordRequired ? ' · Password required' : '')));
    const label = summary.phase === 'waiting' && summary.seated < 2 ? 'Join' : 'Spectate';
    item.append(content, button(label, () => {
      if (summary.passwordRequired) promptRoom(summary);
      else send({ type: 'join', roomId: summary.id });
    }));
    return item;
  }));
}

function renderWaiting(current: RoomView) {
  const color = ownColor();
  const mySeat = color && current.seats[color];
  byId('waiting-title').textContent = current.name;
  const message = current.phase !== 'waiting' ? 'Loading the match…'
    : current.seated + current.spectators === 1 ? 'Waiting for another player.'
    : current.mode === 'random' ? 'Vote on the draw interval when you lock in.' : 'Waiting for both players to lock in.';
  byId('waiting-status').textContent = modeName(current.mode) + ' · ' + message;
  byId('draw-vote-label').hidden = current.mode !== 'random' || !mySeat;
  drawVote.disabled = Boolean(mySeat && mySeat.ready);
  byId('seat-actions').hidden = current.phase !== 'waiting' || !mySeat;
  lockSeat.textContent = mySeat && mySeat.ready ? 'Unlock' : 'Lock in';
  releaseSeat.disabled = Boolean(mySeat && mySeat.ready);
  byId('seats').replaceChildren(...(['white', 'black'] as const).map(side => {
    const seat = current.seats[side];
    const panel = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = nameOf(side);
    panel.className = 'seat';
    const state = seat ? (seat.yours ? 'You' : 'Player') + (seat.ready ? ' · Locked in' : ' · Choosing') : 'Open seat';
    const vote = seat?.drawVote;
    panel.append(heading, detail(vote == null ? state : state + ' · ' + vote + (vote === 1 ? ' turn per card' : ' turns per card')));
    if (!seat && current.phase === 'waiting' && !(mySeat && mySeat.ready)) {
      panel.append(button('Play ' + nameOf(side), () => send({ type: 'seat', color: side })));
    }
    return panel;
  }));
}

function renderResult() {
  const result = room?.result;
  resultPanel.hidden = !result || !boardOpen || presentingTurn || queue.length > 0;
  if (resultPanel.hidden || !room || !result) return;
  const color = ownColor();
  const mine = color ? room.seats[color] : null;
  byId('result-title').textContent = result.type === 'checkmate' ? nameOf(result.winner) + ' wins' : 'Draw';
  byId('result-detail').textContent = result.type === 'checkmate' ? 'Checkmate' : 'Both players lost their last king';
  byId('result-actions').hidden = !mine;
  const opponent = color === 'white' ? room.seats.black : room.seats.white;
  voteRematch.disabled = Boolean(mine?.rematch);
  voteRematch.textContent = mine?.rematch ? 'Waiting for opponent' : opponent?.rematch ? 'Accept rematch' : 'Rematch';
}

function render() {
  title.hidden = local || screen !== 'title';
  masthead.hidden = !title.hidden;
  browser.hidden = local || screen !== 'browser' || room !== null;
  waiting.hidden = local || !room || boardOpen;
  game.hidden = !local && !boardOpen;
  byId('local-setup').hidden = !local;
  byId('online-room-actions').hidden = local || !room;
  byId('match-exit').hidden = local || !boardOpen;
  const subtitle = byId('site-subtitle');
  subtitle.hidden = !local && !boardOpen;
  const color = ownColor();
  const interval = room?.drawEvery;
  const matchDetails = interval == null ? '' : ' · Draw every ' + interval + (interval === 1 ? ' turn' : ' turns');
  subtitle.textContent = local ? 'Local two-player match'
    : room ? room.name + ' · ' + modeName(room.mode) + matchDetails + (color ? ' · You play ' + nameOf(color) : ' · Spectating') : '';
  if (!browser.hidden) renderRooms();
  if (!waiting.hidden && room) renderWaiting(room);
  renderResult();
}

function promptRoom(join: RoomSummary | null, fromLink = false) {
  joining = join;
  joiningFromLink = fromLink;
  roomForm.reset();
  byId('room-dialog-title').textContent = join ? 'Join ' + join.name : 'Create room';
  byId('room-name-label').hidden = join !== null;
  byId('room-mode-label').hidden = join !== null;
  nameInput.required = join === null;
  passwordInput.required = join !== null;
  byId('password-label').textContent = join ? 'Password' : 'Password (optional)';
  byId('room-dialog-submit').textContent = join ? 'Join room' : 'Create room';
  roomDialog.showModal();
  (join ? passwordInput : nameInput).focus();
}

byId('open-browser').addEventListener('click', () => {
  screen = 'browser';
  connect();
  render();
  createRoom.focus();
});
byId('browser-back').addEventListener('click', () => {
  pendingRoomCode = null;
  setRoomHash(null);
  screen = 'title';
  setNotice();
  render();
  byId('open-browser').focus();
});
createRoom.addEventListener('click', () => promptRoom(null));
function cancelRoomPrompt() {
  if (joiningFromLink && room) setRoomHash(room.id);
}
roomDialog.addEventListener('cancel', cancelRoomPrompt);
byId('room-dialog-cancel').addEventListener('click', () => {
  cancelRoomPrompt();
  roomDialog.close();
});
roomForm.addEventListener('submit', event => {
  event.preventDefault();
  const password = passwordInput.value;
  const command: RoomCommand = joining ? {
    type: 'join', roomId: joining.id, password, ...(joiningFromLink && { switchRoom: true }),
  }
    : { type: 'create', name: nameInput.value, mode: modeInput.value as GameMode, password };
  roomDialog.close();
  send(command);
});
lockSeat.addEventListener('click', () => {
  const color = ownColor();
  const seat = color && room?.seats[color];
  if (!seat) return;
  if (!seat.ready && room?.mode === 'random') {
    if (drawVote.reportValidity()) send({ type: 'ready', ready: true, drawVote: drawVote.valueAsNumber });
  } else send({ type: 'ready', ready: !seat.ready });
});
releaseSeat.addEventListener('click', () => send({ type: 'seat', color: null }));
byId('copy-room-link').addEventListener('click', async () => {
  if (!room) return;
  const url = new URL(gameBase);
  url.hash = room.id;
  try {
    await navigator.clipboard.writeText(url.href);
    setNotice('Room link copied.');
  } catch {
    if (room) setRoomHash(room.id);
    setNotice('Copy the room link from your address bar.');
  }
});
for (const id of ['match-exit', 'waiting-exit', 'result-exit']) {
  byId(id).addEventListener('click', () => send({ type: 'leave' }));
}
voteRematch.addEventListener('click', () => {
  if (room?.generation != null) send({ type: 'rematch', generation: room.generation });
});
byId('end-match').addEventListener('click', () => {
  if (room?.generation != null) send({ type: 'end', generation: room.generation });
});
window.addEventListener('hashchange', followRoomLink);
render();
followRoomLink();
