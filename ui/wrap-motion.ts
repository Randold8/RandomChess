import { adjacent, ilVaticanoCard, ilVaticanoPath, Jumper, squareCoordinates } from '../src/engine.ts';
import type { Board, Card, Piece, Square } from '../src/engine.ts';
import { knightTurnEnd, knightTurnStart } from './knight-motion.ts';
import type { KnightRoute } from './knight-motion.ts';

export type TravelPoint = Readonly<{ file: number; rank: number; y: number }>;
export type TravelSegment = Readonly<{ from: TravelPoint; to: TravelPoint; length: number }>;
export type TravelLeg = Readonly<{ segments: readonly TravelSegment[]; length: number }>;
export type TrailInterval = Readonly<{ tail: TravelPoint; head: TravelPoint }>;
export type FlatKeyframePoint = Readonly<{ file: number; rank: number; offset: number; easing?: string }>;

function makeSegment(from: TravelPoint, to: TravelPoint): TravelSegment {
  return { from, to, length: Math.hypot(to.file - from.file, to.rank - from.rank) };
}

function buildLegFromSquares(squares: readonly Square[], heightAt: (square: Square) => number): TravelLeg {
  if (squares.length < 2) {
    const [file, rank] = squareCoordinates(squares[0]);
    const point = { file, rank, y: heightAt(squares[0]) };
    return { segments: [{ from: point, to: point, length: 0 }], length: 0 };
  }
  // Group contiguous unwrapped steps into single runs, splitting only where a step wraps across the board edge.
  type Run = { start: TravelPoint; end: TravelPoint };
  const runs: Run[] = [];
  let [prevFile, prevRank] = squareCoordinates(squares[0]);
  let prevY = heightAt(squares[0]);
  let runStart: TravelPoint = { file: prevFile, rank: prevRank, y: prevY };

  for (let index = 1; index < squares.length; index++) {
    const square = squares[index];
    const [file, rank] = squareCoordinates(square);
    const y = heightAt(square);
    if (Math.abs(file - prevFile) > 1) {
      // Wrapped horizontally: step left (dir = -1) jumps from low file to high file; step right (dir = +1) jumps high to low.
      const dir = file > prevFile ? -1 : 1;
      const midRank = (prevRank + rank) / 2;
      const exitPoint: TravelPoint = { file: prevFile + 0.5 * dir, rank: midRank, y: prevY };
      const entryPoint: TravelPoint = { file: file - 0.5 * dir, rank: midRank, y };
      runs.push({ start: runStart, end: exitPoint });
      runStart = entryPoint;
    }
    prevFile = file;
    prevRank = rank;
    prevY = y;
  }
  runs.push({ start: runStart, end: { file: prevFile, rank: prevRank, y: prevY } });

  const segments = runs.map(run => makeSegment(run.start, run.end));
  const length = segments.reduce((sum, segment) => sum + segment.length, 0);
  return { segments, length };
}

export function unwrappedLegs(path: readonly Square[], heightAt: (square: Square) => number): TravelLeg[] {
  const legs: TravelLeg[] = [];
  for (let index = 0; index < path.length - 1; index++) {
    const [fromFile, fromRank] = squareCoordinates(path[index]);
    const [toFile, toRank] = squareCoordinates(path[index + 1]);
    const segment = makeSegment(
      { file: fromFile, rank: fromRank, y: heightAt(path[index]) },
      { file: toFile, rank: toRank, y: heightAt(path[index + 1]) },
    );
    legs.push({ segments: [segment], length: segment.length });
  }
  return legs;
}

export function buildKnightLegs(
  view: Board, from: Square, to: Square, route: KnightRoute, heightAt: (square: Square) => number,
): readonly [TravelLeg, TravelLeg] {
  const [fromFile, fromRank] = squareCoordinates(from);
  const [toFile, toRank] = squareCoordinates(to);
  const [dx, dr] = route.step ?? [toFile - fromFile, toRank - fromRank];
  if (Math.abs(toFile - fromFile) === Math.abs(dx)) {
    const legs = unwrappedLegs(route.path, heightAt);
    return [legs[0], legs[1]];
  }
  const dir = Math.sign(dx);
  const startY = heightAt(from);
  const cornerSquare = route.path[1];
  const cornerY = view.hasTile(cornerSquare) ? heightAt(cornerSquare) : (startY + heightAt(to)) / 2;
  const endY = heightAt(to);

  if (Math.abs(dx) === 2) {
    // Horizontal 2-square first leg wraps across the edge; second leg is 1 square vertical.
    const step1 = view.offset(from, dir, 0);
    const wrapsOnFirstStep = !step1 || Math.abs(squareCoordinates(step1)[0] - fromFile) > 1;
    const preDistance = wrapsOnFirstStep ? 0.5 : 1.5;
    const postDistance = 2 - preDistance;
    const exitEdge: TravelPoint = { file: fromFile + preDistance * dir, rank: fromRank, y: startY };
    const entryEdge: TravelPoint = { file: toFile - postDistance * dir, rank: fromRank, y: cornerY };
    const cornerPoint: TravelPoint = { file: toFile, rank: fromRank, y: cornerY };
    const segA = makeSegment({ file: fromFile, rank: fromRank, y: startY }, exitEdge);
    const segB = makeSegment(entryEdge, cornerPoint);
    const leg0: TravelLeg = { segments: [segA, segB], length: segA.length + segB.length };
    const seg1 = makeSegment(cornerPoint, { file: toFile, rank: toRank, y: endY });
    const leg1: TravelLeg = { segments: [seg1], length: seg1.length };
    return [leg0, leg1];
  }

  // Vertical 2-square first leg stays on file; horizontal 1-square second leg wraps across the edge.
  const cornerPoint: TravelPoint = { file: fromFile, rank: toRank, y: cornerY };
  const seg0 = makeSegment({ file: fromFile, rank: fromRank, y: startY }, cornerPoint);
  const leg0: TravelLeg = { segments: [seg0], length: seg0.length };
  const segA = makeSegment(cornerPoint, { file: fromFile + 0.5 * dir, rank: toRank, y: cornerY });
  const segB = makeSegment({ file: toFile - 0.5 * dir, rank: toRank, y: endY }, { file: toFile, rank: toRank, y: endY });
  const leg1: TravelLeg = { segments: [segA, segB], length: segA.length + segB.length };
  return [leg0, leg1];
}

function findRaySquares(
  view: Board, from: Square, to: Square, ignoreSquare?: Square,
): readonly Square[] | undefined {
  if (!view.wraps || from === to) return;
  const lowered = view.terrainAt(from) === 'lowered';
  let best: { squares: Square[]; unwrapped: boolean } | undefined;

  for (const [dx, dy] of adjacent) {
    const squares: Square[] = [from];
    const visited = new Set<Square>([from]);
    let unwrapped = true;
    let cur: Square | undefined = from;
    while (cur) {
      const next = view.offset(cur, dx, dy);
      if (!next || visited.has(next)) break;
      visited.add(next);
      if (Math.abs(squareCoordinates(next)[0] - squareCoordinates(cur)[0]) > 1) unwrapped = false;
      squares.push(next);
      if (next === to) {
        if (view.canLand(from, to)) {
          if (!best || squares.length < best.squares.length
            || (squares.length === best.squares.length && unwrapped && !best.unwrapped)) {
            best = { squares: [...squares], unwrapped };
          }
        }
        break;
      }
      const occupied = next !== ignoreSquare && view.at(next) !== null;
      if (occupied || view.blocksTravel(from, next) || lowered) break;
      cur = next;
    }
  }
  return best?.squares;
}

export function buildTravelLegs(
  view: Board,
  piece: Piece,
  waypoints: readonly Square[],
  heightAt: (square: Square) => number,
  options?: { card?: Card; vaticanoTarget?: Square; jump?: boolean; knight?: KnightRoute },
): readonly TravelLeg[] {
  if (options?.knight && waypoints.length === 3) {
    return buildKnightLegs(view, waypoints[0], waypoints[2], options.knight, heightAt);
  }
  if (!view.wraps) return unwrappedLegs(waypoints, heightAt);

  if (options?.card === ilVaticanoCard && waypoints.length === 2) {
    const [from, to] = waypoints;
    const reverse = options.vaticanoTarget === to;
    const path = reverse ? ilVaticanoPath(view, to, from) : ilVaticanoPath(view, from, to);
    if (path) return [buildLegFromSquares(reverse ? [...path].reverse() : path, heightAt)];
  }

  if (options?.jump && piece instanceof Jumper) {
    const route = piece.jumpRoute(view, waypoints[0], waypoints.slice(1));
    return route?.map(squares => buildLegFromSquares(squares, heightAt)) ?? unwrappedLegs(waypoints, heightAt);
  }

  const origin = waypoints[0];
  const legs: TravelLeg[] = [];
  for (let index = 0; index < waypoints.length - 1; index++) {
    const from = waypoints[index];
    const to = waypoints[index + 1];
    const squares = findRaySquares(view, from, to, index > 0 ? origin : undefined);
    legs.push(squares ? buildLegFromSquares(squares, heightAt) : unwrappedLegs([from, to], heightAt)[0]);
  }
  return legs;
}

export function buildStrikeLeg(
  view: Board,
  from: Square,
  to: Square,
  heightAt: (square: Square) => number,
  strikeRay?: readonly Square[],
): TravelLeg {
  if (strikeRay && strikeRay.length >= 2) return buildLegFromSquares(strikeRay, heightAt);
  const squares = findRaySquares(view, from, to);
  return squares ? buildLegFromSquares(squares, heightAt) : unwrappedLegs([from, to], heightAt)[0];
}

export function sampleLeg(leg: TravelLeg, progress: number): TravelPoint {
  const { segments, length } = leg;
  if (!segments.length) return { file: 0, rank: 0, y: 0 };
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped >= 1 || length <= 0) return segments[segments.length - 1].to;
  const target = clamped * length;
  let elapsed = 0;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    const nextElapsed = elapsed + segment.length;
    if (target < nextElapsed || index === segments.length - 1) {
      const local = segment.length > 0 ? (target - elapsed) / segment.length : 0;
      return {
        file: segment.from.file + (segment.to.file - segment.from.file) * local,
        rank: segment.from.rank + (segment.to.rank - segment.from.rank) * local,
        y: segment.from.y + (segment.to.y - segment.from.y) * local,
      };
    }
    elapsed = nextElapsed;
  }
  return segments[segments.length - 1].to;
}

export function sampleLegIntervals(leg: TravelLeg, startProgress: number, endProgress: number): TrailInterval[] {
  const { segments, length } = leg;
  if (!segments.length || length <= 0) return [];
  const start = Math.max(0, Math.min(1, startProgress)) * length;
  const end = Math.max(0, Math.min(1, endProgress)) * length;
  if (end <= start) return [];

  const intervals: TrailInterval[] = [];
  let elapsed = 0;
  for (const segment of segments) {
    const segStart = elapsed;
    const segEnd = elapsed + segment.length;
    elapsed = segEnd;
    const overlapStart = Math.max(start, segStart);
    const overlapEnd = Math.min(end, segEnd);
    if (overlapEnd <= overlapStart || segment.length <= 0) continue;
    const pointAt = (dist: number): TravelPoint => {
      const local = (dist - segStart) / segment.length;
      return {
        file: segment.from.file + (segment.to.file - segment.from.file) * local,
        rank: segment.from.rank + (segment.to.rank - segment.from.rank) * local,
        y: segment.from.y + (segment.to.y - segment.from.y) * local,
      };
    };
    intervals.push({ tail: pointAt(overlapStart), head: pointAt(overlapEnd) });
  }
  return intervals;
}

function smooth(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function inverseSmooth(target: number): number {
  const clamped = Math.max(0, Math.min(1, target));
  let low = 0;
  let high = 1;
  for (let step = 0; step < 20; step++) {
    const mid = (low + high) / 2;
    if (smooth(mid) < clamped) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

function appendLegKeyframes(
  out: FlatKeyframePoint[], leg: TravelLeg, offsetStart: number, offsetEnd: number,
) {
  if (leg.segments.length <= 1) {
    const seg = leg.segments[0];
    if (!seg) return;
    if (!out.length || out[out.length - 1].offset < offsetStart) {
      out.push({ file: seg.from.file, rank: seg.from.rank, offset: offsetStart, easing: 'ease-in-out' });
    } else {
      out[out.length - 1] = { ...out[out.length - 1], easing: 'ease-in-out' };
    }
    out.push({ file: seg.to.file, rank: seg.to.rank, offset: offsetEnd });
    return;
  }

  // Wrapped leg: sample smooth ease curve and emit an instantaneous pair of keyframes at each seam crossing.
  const span = offsetEnd - offsetStart;
  let acc = 0;
  for (let segIndex = 0; segIndex < leg.segments.length; segIndex++) {
    const seg = leg.segments[segIndex];
    const s0 = acc / leg.length;
    const s1 = (acc + seg.length) / leg.length;
    acc += seg.length;
    const u0 = segIndex === 0 ? 0 : inverseSmooth(s0);
    const u1 = segIndex === leg.segments.length - 1 ? 1 : inverseSmooth(s1);
    const samples = 8;
    for (let i = 0; i <= samples; i++) {
      const u = u0 + (u1 - u0) * (i / samples);
      const s = i === 0 ? s0 : i === samples ? s1 : smooth(u);
      const local = seg.length > 0 ? Math.max(0, Math.min(1, (s * leg.length - (acc - seg.length)) / seg.length)) : 0;
      out.push({
        file: seg.from.file + (seg.to.file - seg.from.file) * local,
        rank: seg.from.rank + (seg.to.rank - seg.from.rank) * local,
        offset: offsetStart + span * u,
        easing: 'linear',
      });
    }
  }
}

export function flatTravelKeyframes(legs: readonly TravelLeg[], isKnight: boolean): FlatKeyframePoint[] {
  const out: FlatKeyframePoint[] = [];
  if (!legs.length) return out;
  if (isKnight && legs.length === 2) {
    appendLegKeyframes(out, legs[0], 0, knightTurnStart);
    const corner = legs[0].segments[legs[0].segments.length - 1].to;
    out.push({ file: corner.file, rank: corner.rank, offset: knightTurnEnd, easing: 'linear' });
    appendLegKeyframes(out, legs[1], knightTurnEnd, 1);
    return out;
  }
  for (let index = 0; index < legs.length; index++) {
    appendLegKeyframes(out, legs[index], index / legs.length, (index + 1) / legs.length);
  }
  return out;
}
