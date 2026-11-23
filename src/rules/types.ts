import type { Board } from './board.ts';
import type { Piece } from './pieces/piece.ts';

export type Color = 'white' | 'black';
type File = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type Square = `${File}${Rank}` | `${number},${number}`;
export type Promotion = 'queen' | 'rook' | 'bishop' | 'knight';
export type PieceKind = Promotion | 'king' | 'pawn' | 'jumper' | 'crownedJumper';
export type Card = string;
export type CastleSide = 'kingSide' | 'queenSide';
export type Hands = Readonly<Record<Color, readonly Card[]>>;
export type CastlingRights = Readonly<Record<Color, readonly CastleSide[]>>;

export type MoveAction = Readonly<{ type: 'move'; from: Square; to: Square; promotion?: Promotion }>;
export type JumpAction = Readonly<{ type: 'jump'; from: Square; path: readonly Square[] }>;
export type CardAction = Readonly<{
  type: 'playCard';
  card: Card;
  target?: Square;
  choices?: readonly (string | number | boolean)[];
}>;
export type Action = MoveAction | JumpAction | CardAction;

export type RuleData = string | number | boolean | null | readonly RuleData[]
  | { readonly [key: string]: RuleData };
export type PieceEffect = Readonly<{ kind: string; data?: RuleData }>;
export type EffectRemoval = Readonly<{ effect: string; square: Square; piece: Piece }>;
export type ScheduledEffect = Readonly<{ kind: string; afterPly: number; data?: RuleData }>;

export type Terrain = 'normal' | 'raised' | 'lowered';
export type TerrainChanges = Readonly<Partial<Record<Square, Terrain>>>;

export type BoardChanges = Readonly<Partial<Record<Square, Piece | null>>>;
export type PiecePlan = Readonly<{
  action: MoveAction | JumpAction;
  changes: BoardChanges;
  enPassant?: Square;
  enPassantCapture?: true;
}>;

export interface PieceContext {
  readonly board: Board;
  readonly enPassant: Square | null;
  readonly castling: CastlingRights;
  isInCheck(board: Board, color: Color): boolean;
  hasSafeKing(board: Board, color: Color): boolean;
  isSquareAttacked(board: Board, square: Square, by: Color): boolean;
}

export type GameStatus =
  | { type: 'playing'; inCheck: boolean }
  | { type: 'checkmate'; winner: Color }
  | { type: 'stalemate' }
  | { type: 'draw'; reason: 'mutualElimination' };
