import type { Board } from './board.ts';
import type { Piece } from './pieces/piece.ts';

export type Color = 'white' | 'black';
export type PieceColor = Color | 'yellow';
type File = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type Square = `${File}${Rank}` | `${number},${number}`;
export type Promotion = 'queen' | 'rook' | 'bishop' | 'knight' | 'king' | 'crownedJumper';
export type PieceKind = Promotion | 'pawn' | 'jumper';
export type Card = string;
export const bargainPieces = ['rook', 'bishop'] as const;
export type BargainPiece = typeof bargainPieces[number];
export type CastleSide = 'kingSide' | 'queenSide';
export type Hands = Readonly<Record<Color, readonly Card[]>>;
export type Graveyards = Readonly<Record<Color, Readonly<Partial<Record<string, number>>>>>;
export type GraveyardSpend = Readonly<{ color: Color; kind: PieceKind; count: number }>;
export type CastlingRights = Readonly<Record<Color, readonly CastleSide[]>>;

export type RotationDirection = -1 | 1;
type EndRotation = Readonly<{ endRotation?: RotationDirection }>;
export type MoveAction = Readonly<{ type: 'move'; from: Square; to: Square; step?: Square; promotion?: Promotion }> & EndRotation;
export type JumpAction = Readonly<{ type: 'jump'; from: Square; path: readonly Square[] }> & EndRotation;
export type Movement = MoveAction | JumpAction;
export type CardAction = Readonly<{
  type: 'playCard';
  card: Card;
  target?: Square;
  choices?: readonly (string | number | boolean)[];
  move?: Movement;
  summon?: BargainPiece;
}> & EndRotation;
export type PassAction = Readonly<{ type: 'pass' }> & EndRotation;
export type PromoteAction = Readonly<{ type: 'promote'; square: Square; promotion: Promotion }>;
export type ResolveChessdleAction = Readonly<{ type: 'resolveChessdle'; won: boolean }>;
export type StartRotationAction = Readonly<{ type: 'rotateBoard'; direction: RotationDirection }>;
export type Action = MoveAction | JumpAction | CardAction | PassAction | PromoteAction | ResolveChessdleAction | StartRotationAction;

export const jailedEffect = 'jailed';

export type RuleData = string | number | boolean | null | readonly RuleData[]
  | { readonly [key: string]: RuleData };
export type PieceEffect = Readonly<{ kind: string; data?: RuleData }>;
export type EffectRemoval = Readonly<{ effect: string; square: Square; piece: Piece }>;
export type EffectMove = Readonly<{ effect: string; from: Square; to: Square; before: Board }>;
export type EffectBurst = Readonly<{ effect: string; center: Square; before: Board; after: Board }>;
export type ScheduledEffect = Readonly<{ kind: string; afterPly: number; data?: RuleData }>;

export type LandingRestriction = Readonly<{ kind: string; source: Square; tiles: readonly Square[]; blocked: Color }>;

export type Terrain = 'normal' | 'raised' | 'lowered';
export type TerrainChanges = Readonly<Partial<Record<Square, Terrain>>>;

export type BoardChanges = Readonly<Partial<Record<Square, Piece | null>>>;
export type PiecePlan = Readonly<{
  action: Movement;
  changes: BoardChanges;
  intermediate?: BoardChanges;
  enPassant?: Square;
  enPassantCapture?: true;
  castleRookTo?: Square;
}>;

export interface PieceContext {
  readonly board: Board;
  readonly enPassant: Square | null;
  readonly castling: CastlingRights;
  readonly playerEffects?: Readonly<Record<Color, readonly string[]>>;
  isInCheck(board: Board, color: Color): boolean;
  hasSafeKing(board: Board, color: Color): boolean;
  isSquareAttacked(board: Board, square: Square, by: Color): boolean;
}

export type GameStatus =
  | { type: 'playing'; inCheck: boolean }
  | { type: 'checkmate'; winner: PieceColor }
  | { type: 'draw'; reason: 'mutualElimination' };
