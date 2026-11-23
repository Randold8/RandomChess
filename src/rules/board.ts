import type { Piece } from './pieces/piece.ts';
import type { BoardChanges, CastleSide, Color, RuleData, Square, Terrain, TerrainChanges } from './types.ts';

const files = 'abcdefgh';
export const squares: readonly Square[] = Object.freeze(Array.from({ length: 64 }, (_, index) =>
  (files[index % 8] + (Math.floor(index / 8) + 1)) as Square,
));

export type Direction = readonly [file: number, rank: number];
export const diagonals = [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
export const orthogonals = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export const adjacent = [...diagonals, ...orthogonals];

export function squareIndex(square: Square): number {
  if (typeof square !== 'string' || square.length !== 2) return -1;
  const file = files.indexOf(square[0]);
  const rank = Number(square[1]) - 1;
  return file < 0 || !(rank >= 0 && rank < 8) ? -1 : rank * 8 + file;
}

export function squareAt(file: number, rank: number): Square {
  return (file >= 0 && file < 8 && rank >= 0 && rank < 8)
    ? squares[rank * 8 + file]
    : `${file},${rank}`;
}

export function isSquare(value: unknown): value is Square {
  if (typeof value !== 'string') return false;
  if (squareIndex(value as Square) >= 0) return true;
  if (!/^-?\d+,-?\d+$/.test(value)) return false;
  const [file, rank] = value.split(',').map(Number);
  return Number.isSafeInteger(file) && Number.isSafeInteger(rank) && squareAt(file, rank) === value;
}

export function squareCoordinates(square: Square): Direction {
  const index = squareIndex(square);
  if (index >= 0) return [index % 8, Math.floor(index / 8)];
  const [file, rank] = square.split(',').map(Number);
  return [file, rank];
}

export function rotateSquare(square: Square, clockwiseQuarterTurns: number): Square {
  let [file, rank] = squareCoordinates(square);
  const turns = normalizeRotation(clockwiseQuarterTurns);
  for (let turn = 0; turn < turns; turn++) [file, rank] = [rank, 7 - file];
  return squareAt(file, rank);
}

function normalizeRotation(turns: number): number {
  if (!Number.isSafeInteger(turns)) throw new Error('Board rotation must be a whole number of quarter-turns');
  return (turns % 4 + 4) % 4;
}

function offsetSquare(square: Square, dx: number, dy: number): Square {
  const [file, rank] = squareCoordinates(square);
  return squareAt(file + dx, rank + dy);
}

export function offset(square: Square, fileDelta: number, rankDelta: number): Square | undefined {
  const to = offsetSquare(square, fileDelta, rankDelta);
  return squareIndex(to) >= 0 ? to : undefined;
}

export function areAdjacent(from: Square, to: Square): boolean {
  const [fromFile, fromRank] = squareCoordinates(from);
  const [toFile, toRank] = squareCoordinates(to);
  return Math.max(Math.abs(fromFile - toFile), Math.abs(fromRank - toRank)) === 1;
}

export function forward(color: Color): number {
  return color === 'white' ? 1 : -1;
}

export function opponent(color: Color): Color {
  return color === 'white' ? 'black' : 'white';
}

export function castleLayout(color: Color, side: CastleSide) {
  const rank = color === 'white' ? '1' : '8';
  const king = ('e' + rank) as Square;
  const kingSide = side === 'kingSide';
  return {
    king,
    rook: ((kingSide ? 'h' : 'a') + rank) as Square,
    through: ((kingSide ? 'f' : 'd') + rank) as Square,
    destination: ((kingSide ? 'g' : 'c') + rank) as Square,
    extraEmpty: kingSide ? undefined : ('b' + rank) as Square,
  };
}

function freezeData(data: RuleData): RuleData {
  if (data !== null && typeof data === 'object') {
    Object.values(data).forEach(freezeData);
    Object.freeze(data);
  }
  return data;
}

export function copyRuleData(data: RuleData): RuleData {
  return freezeData(structuredClone(data));
}

const flatTerrain: TerrainChanges = Object.freeze({});

type Layout = { tiles: readonly Square[]; lookup: ReadonlySet<Square> };
const standardLayout: Layout = { tiles: squares, lookup: new Set(squares) };

function layoutOf(tiles: Square[]): Layout {
  tiles.sort((a, b) => {
    const [fileA, rankA] = squareCoordinates(a);
    const [fileB, rankB] = squareCoordinates(b);
    return rankA - rankB || fileA - fileB;
  });
  return { tiles: Object.freeze(tiles), lookup: new Set(tiles) };
}

export class Board {
  readonly #cells: ReadonlyMap<Square, Piece>;
  readonly #layout: Layout;
  readonly #locations = new Map<string, Square>();
  readonly #kings: Readonly<Record<Color, readonly Square[]>>;
  readonly #movedIds: ReadonlySet<string>;
  readonly #turnPieceIds: ReadonlySet<string>;
  readonly orientation: number;
  readonly terrain: TerrainChanges;

  private constructor(
    cells: ReadonlyMap<Square, Piece>, layout: Layout, orientation: number, terrain: TerrainChanges,
    movedIds: ReadonlySet<string>, turnPieceIds: ReadonlySet<string>,
  ) {
    this.#cells = cells;
    this.#layout = layout;
    this.#movedIds = movedIds;
    this.#turnPieceIds = turnPieceIds;
    this.orientation = orientation;
    this.terrain = terrain;
    const kings: Record<Color, Square[]> = { white: [], black: [] };
    for (const [square, piece] of this.entries()) {
      if (this.#locations.has(piece.id)) throw new Error('Duplicate piece ID: ' + piece.id);
      this.#locations.set(piece.id, square);
      if (piece.kind === 'king') kings[piece.color].push(square);
      if (!Object.isFrozen(piece)) Object.freeze(piece);
    }
    this.#kings = { white: Object.freeze(kings.white), black: Object.freeze(kings.black) };
    Object.freeze(this);
  }

  static empty(): Board {
    return new Board(new Map(), standardLayout, 0, flatTerrain, new Set(), new Set());
  }

  get tiles(): readonly Square[] {
    return this.#layout.tiles;
  }

  hasTile(square: Square): boolean {
    return this.#layout.lookup.has(square);
  }

  offset(square: Square, fileDelta: number, rankDelta: number): Square | undefined {
    const to = offsetSquare(square, fileDelta, rankDelta);
    return this.hasTile(to) ? to : undefined;
  }

  reachesFarRank(square: Square, color: Color): boolean {
    return !this.offset(square, 0, forward(color));
  }

  *expansionTargets(): IterableIterator<Square> {
    const targets = new Set<Square>();
    for (const square of this.tiles) {
      for (const [dx, dy] of orthogonals) {
        const neighbor = offsetSquare(square, dx, dy);
        if (!this.hasTile(neighbor) && !targets.has(neighbor)) {
          targets.add(neighbor);
          yield neighbor;
        }
      }
    }
  }

  withTiles(added: readonly Square[]): Board {
    if (!added.length) return this;
    const tiles = new Set(this.tiles);
    for (const square of added) {
      if (!isSquare(square) || tiles.has(square)) throw new Error('Invalid new tile: ' + square);
      tiles.add(square);
    }
    return new Board(this.#cells, layoutOf([...tiles]), this.orientation, this.terrain, this.#movedIds, this.#turnPieceIds);
  }

  at(square: Square): Piece | null {
    return this.#cells.get(square) ?? null;
  }

  *entries(): IterableIterator<readonly [Square, Piece]> {
    for (const square of this.tiles) {
      const piece = this.#cells.get(square);
      if (piece) yield [square, piece];
    }
  }

  squareOf(pieceId: string): Square | undefined {
    return this.#locations.get(pieceId);
  }

  hasMoved(pieceId: string): boolean {
    return this.#movedIds.has(pieceId);
  }

  hasTakenTurn(pieceId: string): boolean {
    return this.#turnPieceIds.has(pieceId);
  }

  kingSquare(color: Color): Square | undefined {
    const kings = this.kingSquares(color);
    return kings.length === 1 ? kings[0] : undefined;
  }

  kingSquares(color: Color): readonly Square[] {
    return this.#kings[color];
  }

  get hasTerrain(): boolean {
    return this.terrain !== flatTerrain;
  }

  terrainAt(square: Square): Terrain {
    return this.terrain[square] ?? 'normal';
  }

  canLand(from: Square, to: Square): boolean {
    if (!this.hasTile(to)) return false;
    if (this.terrainAt(from) === 'lowered' || this.terrainAt(to) === 'raised') return areAdjacent(from, to);
    return true;
  }

  blocksTravel(from: Square, through: Square): boolean {
    return !this.hasTile(through) || (this.terrainAt(through) === 'raised' && this.terrainAt(from) !== 'raised');
  }

  withTerrain(changes: TerrainChanges): Board {
    const terrain: Partial<Record<Square, Terrain>> = { ...this.terrain };
    let changed = false;
    for (const [key, kind] of Object.entries(changes)) {
      const square = key as Square;
      if (!this.hasTile(square)) throw new Error('Invalid square: ' + key);
      if (kind === undefined || kind === this.terrainAt(square)) continue;
      if (kind === 'normal') delete terrain[square];
      else if (kind === 'raised' || kind === 'lowered') terrain[square] = kind;
      else throw new Error('Invalid terrain: ' + kind);
      changed = true;
    }
    if (!changed) return this;
    const next = Object.keys(terrain).length ? Object.freeze(terrain) : flatTerrain;
    return new Board(this.#cells, this.#layout, this.orientation, next, this.#movedIds, this.#turnPieceIds);
  }

  rotated(clockwiseQuarterTurns: number): Board {
    const turns = normalizeRotation(clockwiseQuarterTurns);
    if (turns === 0) return this;
    const cells = new Map<Square, Piece>();
    for (const [square, piece] of this.#cells) cells.set(rotateSquare(square, turns), piece);
    const layout = this.#layout === standardLayout
      ? standardLayout : layoutOf(this.tiles.map(square => rotateSquare(square, turns)));
    const terrain = this.hasTerrain ? Object.freeze(Object.fromEntries(
      Object.entries(this.terrain).map(([square, tile]) => [rotateSquare(square as Square, turns), tile]),
    )) : flatTerrain;
    // The board carries tiles and pieces. Rotation does not use up a piece’s first move.
    return new Board(cells, layout, normalizeRotation(this.orientation + turns), terrain, this.#movedIds, this.#turnPieceIds);
  }

  withChanges(changes: BoardChanges, turnPieceId?: string): Board {
    const cells = new Map(this.#cells);
    const movedIds = new Set(this.#movedIds);
    for (const [key, piece] of Object.entries(changes)) {
      const square = key as Square;
      if (!this.hasTile(square)) throw new Error('Invalid square: ' + square);
      if (piece === undefined) continue;
      if (piece) {
        const previous = this.squareOf(piece.id);
        if (previous && previous !== square) movedIds.add(piece.id);
        cells.set(square, piece);
      } else cells.delete(square);
    }
    const turnPieceIds = turnPieceId !== undefined && !this.#turnPieceIds.has(turnPieceId)
      ? new Set([...this.#turnPieceIds, turnPieceId])
      : this.#turnPieceIds;
    return new Board(cells, this.#layout, this.orientation, this.terrain, movedIds, turnPieceIds);
  }
}
