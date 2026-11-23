import { isSquare, squareAt, squareCoordinates, squareIndex } from '../engine.ts';
import type { Action, Promotion, Square } from '../engine.ts';
import { gameCards } from './game.ts';

export const socketPath = '/play-socket';
export const socketProtocol = 'random-chess.v1';

type Turn = Readonly<{ generation: number; ply: number; action: Action }>;
export type CommandPacket = Turn & { type: 'command' };
export type AcceptedPacket = Turn & { type: 'accepted'; rolls: readonly number[] };
export type TurnPacket = CommandPacket | AcceptedPacket;

const promotions: readonly Promotion[] = ['queen', 'rook', 'bishop', 'knight'];

function invalid(): never {
  throw new Error('Invalid turn packet');
}

class PacketWriter {
  readonly bytes: number[] = [];

  uint(value: number) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) invalid();
    while (value >= 128) {
      this.bytes.push(value % 128 + 128);
      value = Math.floor(value / 128);
    }
    this.bytes.push(value);
  }

  square(square: Square) {
    const index = squareIndex(square);
    if (index >= 0) {
      this.bytes.push(index);
      return;
    }
    if (!isSquare(square)) invalid();
    this.bytes.push(64);
    for (const coordinate of squareCoordinates(square)) {
      this.uint(coordinate < 0 ? -coordinate * 2 - 1 : coordinate * 2);
    }
  }

  squares(squares: readonly unknown[]) {
    this.uint(squares.length);
    for (const square of squares) {
      if (!isSquare(square)) invalid();
      this.square(square);
    }
  }
}

class PacketReader {
  #offset = 0;
  readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  get remaining() {
    return this.bytes.length - this.#offset;
  }

  byte() {
    if (!this.remaining) invalid();
    return this.bytes[this.#offset++];
  }

  uint() {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = this.byte();
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) {
        if (value > 0xffffffff || (shift > 0 && byte === 0)) invalid();
        return value;
      }
    }
    return invalid();
  }

  square(): Square {
    const index = this.byte();
    if (index < 64) return squareAt(index % 8, Math.floor(index / 8));
    if (index !== 64) invalid();
    const signed = () => {
      const value = this.uint();
      return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
    };
    return squareAt(signed(), signed());
  }

  squares() {
    const count = this.uint();
    if (count > this.remaining) invalid();
    return Array.from({ length: count }, () => this.square());
  }

  float() {
    if (this.remaining < 8) invalid();
    const value = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.#offset, 8).getFloat64(0, true);
    this.#offset += 8;
    if (!(value >= 0 && value < 1)) invalid();
    return value;
  }
}

export function encodeTurn(packet: TurnPacket): Uint8Array {
  const { action } = packet;
  const writer = new PacketWriter();
  const opcode = action.type === 'move' ? (action.promotion ? 2 : 1) : action.type === 'jump' ? 3 : 4;
  writer.bytes.push(opcode | (packet.type === 'accepted' ? 0x80 : 0));
  writer.uint(packet.generation);
  writer.uint(packet.ply);

  if (action.type === 'move') {
    writer.square(action.from);
    writer.square(action.to);
    if (action.promotion) writer.uint(promotions.indexOf(action.promotion));
  } else if (action.type === 'jump') {
    writer.square(action.from);
    if (!action.path.length) invalid();
    writer.squares(action.path);
  } else {
    writer.uint(gameCards.indexOf(action.card));
    writer.bytes.push(action.target ? 1 : 0);
    if (action.target) writer.square(action.target);
    writer.squares(action.choices ?? []);
  }

  if (packet.type === 'accepted' && packet.rolls.length) {
    const data = new DataView(new ArrayBuffer(8));
    for (const value of packet.rolls) {
      if (!(value >= 0 && value < 1)) invalid();
      data.setFloat64(0, value, true);
      for (let index = 0; index < data.byteLength; index++) writer.bytes.push(data.getUint8(index));
    }
  }
  return Uint8Array.from(writer.bytes);
}

export function decodeTurn(bytes: Uint8Array): TurnPacket {
  const reader = new PacketReader(bytes);
  const header = reader.byte();
  const accepted = (header & 0x80) !== 0;
  const opcode = header & 0x7f;
  const generation = reader.uint();
  const ply = reader.uint();
  let action: Action;
  switch (opcode) {
    case 1:
      action = { type: 'move', from: reader.square(), to: reader.square() };
      break;
    case 2: {
      const from = reader.square();
      const to = reader.square();
      const promotion = promotions[reader.byte()];
      if (!promotion) return invalid();
      action = { type: 'move', from, to, promotion };
      break;
    }
    case 3: {
      const from = reader.square();
      const path = reader.squares();
      if (!path.length) return invalid();
      action = { type: 'jump', from, path };
      break;
    }
    case 4: {
      const card = gameCards[reader.uint()];
      const flags = reader.byte();
      if (!card || flags > 1) return invalid();
      const target = flags === 1 ? reader.square() : undefined;
      const choices = reader.squares();
      action = { type: 'playCard', card, ...(target && { target }), ...(choices.length && { choices }) };
      break;
    }
    default:
      return invalid();
  }
  if (!accepted) {
    if (reader.remaining) return invalid();
    return { type: 'command', generation, ply, action };
  }
  if (reader.remaining % 8 !== 0) return invalid();
  const rolls = Array.from({ length: reader.remaining / 8 }, () => reader.float());
  return { type: 'accepted', generation, ply, action, rolls };
}
