import type { Color, GameStatus } from '../engine.ts';

export type RoomPhase = 'waiting' | 'playing' | 'finished';

export type RoomSummary = Readonly<{
  id: string;
  name: string;
  passwordRequired: boolean;
  phase: RoomPhase;
  seated: number;
  spectators: number;
}>;

type SeatView = Readonly<{ yours: boolean; ready: boolean; rematch: boolean }>;
export type RoomView = RoomSummary & Readonly<{
  seats: Readonly<Record<Color, SeatView | null>>;
  generation: number | null;
  ply: number;
  result: Exclude<GameStatus, { type: 'playing' }> | null;
}>;

export type RoomCommand =
  | { type: 'create'; name: string; password?: string }
  | { type: 'join'; roomId: string; password?: string }
  | { type: 'seat'; color: Color | null }
  | { type: 'ready'; ready: boolean }
  | { type: 'leave' }
  | { type: 'rematch' | 'end'; generation: number }
  | { type: 'sync' };

export type RoomEvent =
  | { type: 'rooms'; rooms: RoomSummary[] }
  | { type: 'room'; room: RoomView | null }
  | { type: 'sync'; generation: number; ply: number }
  | { type: 'error'; scope: 'room' | 'turn'; message: string };
