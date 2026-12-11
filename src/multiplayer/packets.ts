import { isSquare, promotionKinds, squareAt, squareCoordinates, squareIndex } from '../engine.ts';
import type { Action, Card, Movement, RotationDirection, Square } from '../engine.ts';
import { cardsByWireId } from './game.ts';
import { bargainPieces } from '../rules/types.ts';

export const socketPath = '/play-socket';
export const socketProtocol = 'random-chess.v21';

// The wire ply is the action sequence, including choices that don't advance the game ply.
type Turn = Readonly<{ generation: number; ply: number; action: Action }>;
export type TurnOutcome = 'playing' | 'yellow';
export type CommandPacket = Turn & { type: 'command' };
export type AcceptedPacket = Turn & { type: 'accepted'; rolls: readonly number[]; drawnCard?: Card; outcome?: TurnOutcome };
export type TurnPacket = CommandPacket | AcceptedPacket;

function invalid(): never {
  throw new Error('Invalid turn packet');
}

function rotationByte(direction: RotationDirection): number {
  if (direction === -1) return 0;
  if (direction === 1) return 1;
  return invalid();
}

function readRotation(reader: PacketReader): RotationDirection {
  const value = reader.byte();
  if (value > 1) return invalid();
  return value === 1 ? 1 : -1;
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

function movementOpcode(action: Movement): number {
  if (action.type === 'jump') return 3;
  if (action.step) return 8;
  return action.promotion ? 2 : 1;
}

function writeMovement(writer: PacketWriter, action: Movement) {
  writer.square(action.from);
  if (action.type === 'jump') {
    if (!action.path.length) invalid();
    writer.squares(action.path);
    return;
  }
  writer.square(action.to);
  if (action.step) {
    if (action.promotion) invalid();
    writer.square(action.step);
  } else if (action.promotion) writer.uint(promotionKinds.indexOf(action.promotion));
}

function readMovement(reader: PacketReader, opcode: number): Movement {
  if (opcode !== 1 && opcode !== 2 && opcode !== 3 && opcode !== 8) return invalid();
  const from = reader.square();
  if (opcode === 3) {
    const path = reader.squares();
    if (!path.length) return invalid();
    return { type: 'jump', from, path };
  }
  const to = reader.square();
  if (opcode === 8) return { type: 'move', from, to, step: reader.square() };
  if (opcode === 2) {
    const promotion = promotionKinds[reader.byte()];
    if (!promotion) return invalid();
    return { type: 'move', from, to, promotion };
  }
  return { type: 'move', from, to };
}

export function encodeTurn(packet: TurnPacket): Uint8Array {
  const { action } = packet;
  const writer = new PacketWriter();
  let opcode: number;
  switch (action.type) {
    case 'move':
    case 'jump': opcode = movementOpcode(action); break;
    case 'playCard': opcode = 4; break;
    case 'pass': opcode = 5; break;
    case 'promote': opcode = 6; break;
    case 'resolveChessdle': opcode = 7; break;
    case 'rotateBoard': opcode = 9; break;
  }
  const accepted = packet.type === 'accepted';
  const drawnCard = accepted ? packet.drawnCard : undefined;
  const outcomeBits = accepted && packet.outcome ? (packet.outcome === 'playing' ? 0x10 : 0x20) : 0;
  const endRotation = 'endRotation' in action ? action.endRotation : undefined;
  writer.bytes.push((endRotation === undefined ? opcode : 10) | (accepted ? 0x80 : 0) | (drawnCard !== undefined ? 0x40 : 0) | outcomeBits);
  writer.uint(packet.generation);
  writer.uint(packet.ply);
  if (endRotation !== undefined) writer.bytes.push(opcode, rotationByte(endRotation));

  if (action.type === 'move' || action.type === 'jump') {
    writeMovement(writer, action);
  } else if (action.type === 'playCard') {
    writer.uint(cardsByWireId.indexOf(action.card));
    writer.bytes.push((action.target ? 1 : 0) | (action.move ? 2 : 0) | (action.summon ? 4 : 0));
    if (action.target) writer.square(action.target);
    writer.squares(action.choices ?? []);
    if (action.move) {
      if (action.move.endRotation !== undefined) return invalid();
      writer.bytes.push(movementOpcode(action.move));
      writeMovement(writer, action.move);
    }
    if (action.summon) writer.uint(bargainPieces.indexOf(action.summon));
  } else if (action.type === 'promote') {
    writer.square(action.square);
    writer.uint(promotionKinds.indexOf(action.promotion));
  } else if (action.type === 'resolveChessdle') {
    if (!accepted || typeof action.won !== 'boolean') return invalid();
    writer.bytes.push(action.won ? 1 : 0);
  } else if (action.type === 'rotateBoard') {
    writer.bytes.push(rotationByte(action.direction));
  }

  if (drawnCard !== undefined) writer.uint(cardsByWireId.indexOf(drawnCard));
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
  const hasDraw = (header & 0x40) !== 0;
  const outcomeCode = (header >> 4) & 3;
  let opcode = header & 0x0f;
  if (outcomeCode === 3 || ((hasDraw || outcomeCode !== 0) && !accepted)) return invalid();
  const generation = reader.uint();
  const ply = reader.uint();
  let endRotation: RotationDirection | undefined;
  if (opcode === 10) {
    opcode = reader.byte();
    if (opcode === 6 || opcode === 7 || opcode === 9 || opcode === 10) return invalid();
    endRotation = readRotation(reader);
  }
  let action: Action;
  switch (opcode) {
    case 1:
    case 2:
    case 3:
    case 8:
      action = readMovement(reader, opcode);
      break;
    case 4: {
      const card = cardsByWireId[reader.uint()];
      const flags = reader.byte();
      if (!card || flags > 7) return invalid();
      const target = flags & 1 ? reader.square() : undefined;
      const choices = reader.squares();
      const move = flags & 2 ? readMovement(reader, reader.byte()) : undefined;
      const summon = flags & 4 ? bargainPieces[reader.uint()] : undefined;
      if ((flags & 4) && !summon) return invalid();
      action = { type: 'playCard', card, ...(target && { target }), ...(choices.length && { choices }), ...(move && { move }), ...(summon && { summon }) };
      break;
    }
    case 5:
      action = { type: 'pass' };
      break;
    case 6: {
      const square = reader.square();
      const promotion = promotionKinds[reader.byte()];
      if (!promotion) return invalid();
      action = { type: 'promote', square, promotion };
      break;
    }
    case 7: {
      const won = reader.byte();
      if (!accepted || won > 1) return invalid();
      action = { type: 'resolveChessdle', won: won === 1 };
      break;
    }
    case 9:
      action = { type: 'rotateBoard', direction: readRotation(reader) };
      break;
    default:
      return invalid();
  }
  if (endRotation !== undefined) action = { ...action, endRotation } as Action;
  if (!accepted) {
    if (reader.remaining) return invalid();
    return { type: 'command', generation, ply, action };
  }
  const drawnCard = hasDraw ? cardsByWireId[reader.uint()] : undefined;
  if ((hasDraw && drawnCard === undefined) || reader.remaining % 8 !== 0) return invalid();
  const rolls = Array.from({ length: reader.remaining / 8 }, () => reader.float());
  const outcome = outcomeCode === 1 ? 'playing' : outcomeCode === 2 ? 'yellow' : undefined;
  return {
    type: 'accepted', generation, ply, action, rolls,
    ...(drawnCard !== undefined && { drawnCard }),
    ...(outcome !== undefined && { outcome }),
  };
}
