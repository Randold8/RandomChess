import type { Piece } from './pieces/piece.ts';
import type { BoardChanges, CastleSide, Color, LandingRestriction, PieceColor, RuleData, Square, Terrain, TerrainChanges } from './types.ts';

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

export type TileProperties = Readonly<{ promotes: Readonly<Record<Color, boolean>> }>;
export type ExpansionRow = Readonly<{ tiles: readonly Square[]; missing: readonly Square[]; horizontal: boolean }>;
type PromotionLines = Readonly<Record<Color, number>>;
type Bounds = Readonly<{ left: number; right: number; bottom: number; top: number }>;
const standardBounds: Bounds = { left: 0, right: 7, bottom: 0, top: 7 };

function expansionStrips(bounds: Bounds) {
  const { left, right, bottom, top } = bounds;
  const column = (file: number) => Array.from({ length: top - bottom + 1 }, (_, i) => squareAt(file, bottom + i));
  const row = (rank: number) => Array.from({ length: right - left + 1 }, (_, i) => squareAt(left + i, rank));
  return [
    { tiles: column(left - 1), horizontal: false, bounds: { ...bounds, left: left - 1 } },
    { tiles: column(right + 1), horizontal: false, bounds: { ...bounds, right: right + 1 } },
    { tiles: row(bottom - 1), horizontal: true, bounds: { ...bounds, bottom: bottom - 1 } },
    { tiles: row(top + 1), horizontal: true, bounds: { ...bounds, top: top + 1 } },
  ];
}

type Layout = {
  tiles: readonly Square[];
  properties: ReadonlyMap<Square, TileProperties>;
  promotionLines: PromotionLines;
  bounds: Bounds;
};

function layoutOf(tiles: Iterable<Square>, promotionLines: PromotionLines, bounds = standardBounds): Layout {
  const ordered = Array.from(tiles).sort((a, b) => {
    const [fileA, rankA] = squareCoordinates(a);
    const [fileB, rankB] = squareCoordinates(b);
    return rankA - rankB || fileA - fileB;
  });
  const properties = new Map<Square, TileProperties>();
  for (const square of ordered) {
    const [, rank] = squareCoordinates(square);
    properties.set(square, Object.freeze({ promotes: Object.freeze({
      white: rank >= promotionLines.white,
      black: rank <= promotionLines.black,
    }) }));
  }
  return { tiles: Object.freeze(ordered), properties, promotionLines, bounds };
}

const standardLayout = layoutOf(squares, { white: 7, black: 0 });

type MoveHistory = Readonly<{
  moved: ReadonlySet<string>;
  takenTurn: ReadonlySet<string>;
  captured: ReadonlySet<string>;
}>;
const emptyHistory: MoveHistory = { moved: new Set(), takenTurn: new Set(), captured: new Set() };

type AnchoredRestriction = LandingRestriction & Readonly<{ pieceId: string; pieceKind: string }>;
const noRestrictions: readonly AnchoredRestriction[] = Object.freeze([]);

export class Board {
  readonly #cells: ReadonlyMap<Square, Piece>;
  readonly #layout: Layout;
  readonly #locations = new Map<string, Square>();
  readonly #kings: Readonly<Record<PieceColor, readonly Square[]>>;
  readonly #history: MoveHistory;
  readonly orientation: number;
  readonly terrain: TerrainChanges;
  readonly #landingRestrictions: readonly AnchoredRestriction[];
  readonly #wrap: boolean;
  readonly hasJailedPieces: boolean;

  private constructor(
    cells: ReadonlyMap<Square, Piece>, layout: Layout, orientation: number, terrain: TerrainChanges,
    history: MoveHistory, restrictions = noRestrictions, wrap = false,
  ) {
    this.#cells = cells;
    this.#layout = layout;
    this.#history = history;
    this.orientation = orientation;
    this.terrain = terrain;
    this.#landingRestrictions = restrictions;
    this.#wrap = wrap;
    let hasJailedPieces = false;
    const kings: Record<PieceColor, Square[]> = { white: [], black: [], yellow: [] };
    for (const [square, piece] of this.entries()) {
      if (this.#locations.has(piece.id)) throw new Error('Duplicate piece ID: ' + piece.id);
      this.#locations.set(piece.id, square);
      if (piece.isKing) kings[piece.color].push(square);
      if (piece.isJailed) hasJailedPieces = true;
      if (!Object.isFrozen(piece)) Object.freeze(piece);
    }
    this.hasJailedPieces = hasJailedPieces;
    this.#kings = { white: Object.freeze(kings.white), black: Object.freeze(kings.black), yellow: Object.freeze(kings.yellow) };
    Object.freeze(this);
  }

  static empty(): Board {
    return new Board(new Map(), standardLayout, 0, flatTerrain, emptyHistory);
  }

  get tiles(): readonly Square[] {
    return this.#layout.tiles;
  }

  hasTile(square: Square): boolean {
    return this.#layout.properties.has(square);
  }

  tileAt(square: Square): TileProperties | undefined {
    return this.#layout.properties.get(square);
  }

  get wraps(): boolean {
    return this.#wrap;
  }

  withWrap(wrap = true): Board {
    return this.#wrap === wrap ? this
      : new Board(this.#cells, this.#layout, this.orientation, this.terrain, this.#history, this.#landingRestrictions, wrap);
  }

  offset(square: Square, fileDelta: number, rankDelta: number): Square | undefined {
    const to = offsetSquare(square, fileDelta, rankDelta);
    if (this.hasTile(to)) return to;
    if (!this.#wrap || fileDelta === 0 || !this.hasTile(square)) return undefined;
    const [file, rank] = squareCoordinates(square);
    let srcMin = file;
    while (this.hasTile(squareAt(srcMin - 1, rank))) srcMin--;
    let srcMax = file;
    while (this.hasTile(squareAt(srcMax + 1, rank))) srcMax++;
    if (srcMin === srcMax) return undefined;

    const targetRank = rank + rankDelta;
    let anchor: number | undefined;
    if (this.hasTile(squareAt(file, targetRank))) anchor = file;
    else {
      for (let candidate = srcMin; candidate <= srcMax; candidate++) {
        if (this.hasTile(squareAt(candidate, targetRank))) {
          anchor = candidate;
          break;
        }
      }
    }
    if (anchor === undefined) return undefined;
    let dstMin = anchor;
    while (this.hasTile(squareAt(dstMin - 1, targetRank))) dstMin--;
    let dstMax = anchor;
    while (this.hasTile(squareAt(dstMax + 1, targetRank))) dstMax++;
    if (dstMin === dstMax) return undefined;

    const destinationHasOriginFile = anchor === file;
    const min = destinationHasOriginFile ? dstMin : srcMin;
    const max = destinationHasOriginFile ? dstMax : srcMax;
    const rawFile = file + fileDelta;
    // A missing tile is a seam crossing only when the step goes out through the edge it faces.
    const pastEdge = fileDelta > 0 ? rawFile - max - 1 : rawFile - min;
    if (fileDelta > 0 ? pastEdge < 0 : pastEdge >= 0) return undefined;
    const width = dstMax - dstMin + 1;
    const wrappedFile = dstMin + ((pastEdge % width) + width) % width;
    const wrapped = squareAt(wrappedFile, targetRank);
    return wrapped !== square && this.hasTile(wrapped) ? wrapped : undefined;
  }

  areAdjacent(from: Square, to: Square): boolean {
    if (areAdjacent(from, to)) return true;
    if (!this.#wrap || from === to) return false;
    return adjacent.some(([dx, dy]) => this.offset(from, dx, dy) === to);
  }

  isPromotionTile(square: Square, color: Color): boolean {
    return this.tileAt(square)?.promotes[color] ?? false;
  }

  isPromotionLine(square: Square, color: Color): boolean {
    return this.hasTile(square) && squareCoordinates(square)[1] === this.#layout.promotionLines[color];
  }

  withExtendedPromotionLine(color: Color): Board {
    const lines = this.#layout.promotionLines;
    const layout = layoutOf(this.tiles, { ...lines, [color]: lines[color] - forward(color) }, this.#layout.bounds);
    return new Board(this.#cells, layout, this.orientation, this.terrain, this.#history, this.#landingRestrictions, this.#wrap);
  }

  expansionRows(): readonly ExpansionRow[] {
    return expansionStrips(this.#layout.bounds).flatMap(({ tiles, horizontal }) => {
      const missing = tiles.filter(square => !this.hasTile(square));
      return missing.length ? [{ tiles, missing, horizontal }] : [];
    });
  }

  withTiles(added: readonly Square[]): Board {
    if (!added.length) return this;
    const tiles = new Set(this.tiles);
    for (const square of added) {
      if (!isSquare(square) || tiles.has(square)) throw new Error('Invalid new tile: ' + square);
      tiles.add(square);
    }
    // Only complete strips advance the perimeter. Keep it when terrain later removes tiles.
    let bounds = this.#layout.bounds;
    for (let complete = expansionStrips(bounds).find(strip => strip.tiles.every(tile => tiles.has(tile)));
      complete; complete = expansionStrips(bounds).find(strip => strip.tiles.every(tile => tiles.has(tile)))) {
      bounds = complete.bounds;
    }
    const layout = layoutOf(tiles, this.#layout.promotionLines, bounds);
    return new Board(this.#cells, layout, this.orientation, this.terrain, this.#history, this.#landingRestrictions, this.#wrap);
  }

  withoutTiles(removed: readonly Square[]): Board {
    if (!removed.length) return this;
    const missing = new Set(removed);
    for (const square of missing) {
      if (!this.hasTile(square) || this.at(square)) throw new Error('Cannot remove tile: ' + square);
    }
    const layout = layoutOf(this.tiles.filter(square => !missing.has(square)), this.#layout.promotionLines, this.#layout.bounds);
    const elevations = Object.entries(this.terrain).filter(([square]) => !missing.has(square as Square));
    const terrain = elevations.length ? Object.freeze(Object.fromEntries(elevations)) : flatTerrain;
    const restrictions = Object.freeze(this.#landingRestrictions.map(mark => Object.freeze({
      ...mark, tiles: Object.freeze(mark.tiles.filter(square => !missing.has(square))),
    })).filter(mark => mark.tiles.length));
    return new Board(this.#cells, layout, this.orientation, terrain, this.#history, restrictions, this.#wrap);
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
    return this.#history.moved.has(pieceId);
  }

  hasTakenTurn(pieceId: string): boolean {
    return this.#history.takenTurn.has(pieceId);
  }

  hasCaptured(pieceId: string): boolean {
    return this.#history.captured.has(pieceId);
  }

  capturesOpponent(changes: BoardChanges, color: PieceColor): boolean {
    return Object.entries(changes).some(([square, replacement]) => {
      if (replacement === undefined) return false;
      const occupant = this.at(square as Square);
      return occupant && occupant.color !== color && replacement?.id !== occupant.id
        && !Object.values(changes).some(piece => piece?.id === occupant.id);
    });
  }

  kingSquare(color: PieceColor): Square | undefined {
    const kings = this.kingSquares(color);
    return kings.length === 1 ? kings[0] : undefined;
  }

  kingSquares(color: PieceColor): readonly Square[] {
    return this.#kings[color];
  }

  get hasTerrain(): boolean {
    return this.terrain !== flatTerrain;
  }

  terrainAt(square: Square): Terrain {
    return this.terrain[square] ?? 'normal';
  }

  get landingRestrictions(): readonly LandingRestriction[] {
    return this.#landingRestrictions;
  }

  canStop(color: PieceColor, square: Square): boolean {
    return !this.#landingRestrictions.some(mark => mark.blocked === color && mark.tiles.includes(square));
  }

  nearestEmptyTiles(origin: Square, color: Color, accepts: (square: Square) => boolean = () => true): Square[] {
    // Rank and file in the starting orientation break ties consistently through rotation.
    const [file, rank] = squareCoordinates(rotateSquare(origin, -this.orientation));
    const candidates = this.tiles.filter(square => !this.at(square) && this.canStop(color, square) && accepts(square))
      .map(square => {
        const [x, y] = squareCoordinates(rotateSquare(square, -this.orientation));
        return { square, distance: (x - file) ** 2 + (y - rank) ** 2, x, y };
      });
    candidates.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x);
    return candidates.map(({ square }) => square);
  }

  allowsLandings(changes: BoardChanges, releasedPrisoner?: string): boolean {
    if (this.#kings.yellow.some(square => changes[square] !== undefined && changes[square] !== this.at(square))) return false;
    if (this.hasJailedPieces && Object.entries(changes).some(([square, replacement]) => {
      const occupant = this.at(square as Square);
      return occupant?.isJailed && occupant.id !== releasedPrisoner && replacement !== undefined && replacement !== occupant;
    })) return false;
    if (!this.#landingRestrictions.length) return true;
    return Object.entries(changes).every(([square, piece]) =>
      !piece || this.at(square as Square)?.id === piece.id || this.canStop(piece.color, square as Square));
  }

  withLandingRestriction(restriction: LandingRestriction): Board {
    const piece = this.at(restriction.source);
    if (!piece || !restriction.tiles.every(tile => this.hasTile(tile))) throw new Error('Invalid landing restriction');
    const previous = this.#landingRestrictions.filter(mark => mark.kind !== restriction.kind || mark.pieceId !== piece.id);
    const next = Object.freeze([...previous, Object.freeze({
      ...restriction, pieceId: piece.id, pieceKind: piece.kind, tiles: Object.freeze([...restriction.tiles]),
    })]);
    return new Board(this.#cells, this.#layout, this.orientation, this.terrain, this.#history, next, this.#wrap);
  }

  canLand(from: Square, to: Square): boolean {
    if (!this.hasTile(to)) return false;
    if (this.terrainAt(from) === 'lowered' || this.terrainAt(to) === 'raised') return this.areAdjacent(from, to);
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
    return new Board(this.#cells, this.#layout, this.orientation, next, this.#history, this.#landingRestrictions, this.#wrap);
  }

  rotated(clockwiseQuarterTurns: number): Board {
    const turns = normalizeRotation(clockwiseQuarterTurns);
    if (turns === 0) return this;
    const cells = new Map<Square, Piece>();
    for (const [square, piece] of this.#cells) cells.set(rotateSquare(square, turns), piece);
    const { left, right, bottom, top } = this.#layout.bounds;
    const [a, b] = [squareAt(left, bottom), squareAt(right, top)]
      .map(square => squareCoordinates(rotateSquare(square, turns)));
    const layout = this.#layout === standardLayout ? standardLayout
      : layoutOf(this.tiles.map(square => rotateSquare(square, turns)), this.#layout.promotionLines, {
        left: Math.min(a[0], b[0]), right: Math.max(a[0], b[0]), bottom: Math.min(a[1], b[1]), top: Math.max(a[1], b[1]),
      });
    const terrain = this.hasTerrain ? Object.freeze(Object.fromEntries(
      Object.entries(this.terrain).map(([square, tile]) => [rotateSquare(square as Square, turns), tile]),
    )) : flatTerrain;
    const restrictions = this.#landingRestrictions.length ? Object.freeze(this.#landingRestrictions.map(mark => Object.freeze({
      ...mark, source: rotateSquare(mark.source, turns), tiles: Object.freeze(mark.tiles.map(tile => rotateSquare(tile, turns))),
    }))) : noRestrictions;
    // The board carries tiles and pieces. Rotation does not use up a piece’s first move.
    return new Board(cells, layout, normalizeRotation(this.orientation + turns), terrain, this.#history, restrictions, this.#wrap);
  }

  withChanges(changes: BoardChanges, turnPieceId?: string): Board {
    const cells = new Map(this.#cells);
    const moved = new Set(this.#history.moved);
    for (const [key, piece] of Object.entries(changes)) {
      const square = key as Square;
      if (!this.hasTile(square)) throw new Error('Invalid square: ' + square);
      if (piece === undefined) continue;
      if (piece) {
        const previous = this.squareOf(piece.id);
        if (previous && previous !== square) moved.add(piece.id);
        cells.set(square, piece);
      } else cells.delete(square);
    }
    let { takenTurn, captured } = this.#history;
    if (turnPieceId !== undefined) {
      if (!takenTurn.has(turnPieceId)) takenTurn = new Set([...takenTurn, turnPieceId]);
      const origin = this.squareOf(turnPieceId);
      const mover = origin && this.at(origin);
      if (mover && !captured.has(turnPieceId) && this.capturesOpponent(changes, mover.color)) {
        moved.add(turnPieceId);
        captured = new Set([...captured, turnPieceId]);
      }
    }
    const restrictions = this.#landingRestrictions.length ? Object.freeze(this.#landingRestrictions.flatMap(mark => {
      const piece = cells.get(mark.source);
      if (piece?.id !== mark.pieceId || piece.kind !== mark.pieceKind) return [];
      const previous = this.at(mark.source);
      return [previous?.color === piece.color ? mark : Object.freeze({ ...mark, blocked: opponent(mark.blocked) })];
    })) : noRestrictions;
    return new Board(cells, this.#layout, this.orientation, this.terrain, { moved, takenTurn, captured }, restrictions, this.#wrap);
  }
}
