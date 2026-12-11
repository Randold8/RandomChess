import type { Color, GameStatus, RotationDirection, Square } from '../engine.ts';
import type { ChessdlePattern, ChessdleView } from '../rules/chessdle.ts';

export function roomCodeFromHash(hash: string): string | null {
  return /^#([A-Za-z0-9_-]{4})$/.exec(hash)?.[1] ?? null;
}

export type GameMode = 'testing' | 'random';
export type RoomPhase = 'waiting' | 'playing' | 'finished';

export type RoomSummary = Readonly<{
  id: string;
  name: string;
  mode: GameMode;
  passwordRequired: boolean;
  phase: RoomPhase;
  seated: number;
  spectators: number;
}>;

type SeatView = Readonly<{ yours: boolean; ready: boolean; rematch: boolean; drawVote: number | null }>;
export type RoomView = RoomSummary & Readonly<{
  seats: Readonly<Record<Color, SeatView | null>>;
  generation: number | null;
  drawEvery: number | null;
  ply: number;
  result: Exclude<GameStatus, { type: 'playing' }> | null;
}>;

export type ChessdleReply = { type: 'chessdleStart' | 'chessdleContinue' | 'chessdleForfeit' }
  | { type: 'chessdleGuess'; pattern: ChessdlePattern; attempt: number };

export type RoomCommand =
  | { type: 'create'; name: string; mode?: GameMode; password?: string }
  | { type: 'join'; roomId: string; password?: string; switchRoom?: true }
  | { type: 'seat'; color: Color | null }
  | { type: 'ready'; ready: boolean; drawVote?: number }
  | { type: 'leave' }
  | { type: 'rematch' | 'end'; generation: number }
  | { type: 'sync' }
  | ({ type: 'chessdleCreate'; target: Square; pattern: ChessdlePattern; endRotation?: RotationDirection } & { generation: number; sequence: number })
  | (ChessdleReply & { generation: number; sequence: number });

export type RoomEvent =
  | { type: 'rooms'; rooms: RoomSummary[] }
  | { type: 'room'; room: RoomView | null }
  | { type: 'roomPasswordRequired'; room: RoomSummary }
  | { type: 'sync'; generation: number; ply: number }
  | { type: 'chessdle'; generation: number; sequence: number; view: ChessdleView }
  | { type: 'error'; scope: 'room' | 'turn'; message: string };
