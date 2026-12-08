export const chessdleCard = 'chessdle';
export const chessdleSymbols = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'] as const;
export const chessdleSlots = 5;
export const chessdleAttempts = 6;
export const chessdleTimeMs = 120_000;
export const chessdleRevealMs = 8_000;

export type ChessdleSymbol = typeof chessdleSymbols[number];
export type ChessdlePattern = readonly ChessdleSymbol[];
export type ChessdleMark = 'correct' | 'present' | 'absent';
type ChessdleRow = Readonly<{ guess: ChessdlePattern; marks: readonly ChessdleMark[] }>;
type ChessdleOutcome = 'solved' | 'attempts' | 'timeout' | 'forfeit';
export type ChessdleView = Readonly<{ rows: readonly ChessdleRow[] } & (
  { phase: 'ready' } | { phase: 'guessing'; remainingMs: number } | { phase: 'revealed'; outcome: ChessdleOutcome; answer: ChessdlePattern }
)>;

export function isChessdlePattern(value: unknown): value is ChessdlePattern {
  return Array.isArray(value) && value.length === chessdleSlots
    && Array.from(value).every(symbol => chessdleSymbols.some(allowed => allowed === symbol));
}

export function scoreChessdle(answer: ChessdlePattern, guess: ChessdlePattern): ChessdleMark[] {
  const marks = guess.map<ChessdleMark>((symbol, index) => symbol === answer[index] ? 'correct' : 'absent');
  const remaining = answer.filter((_, index) => marks[index] !== 'correct');
  for (const [index, symbol] of guess.entries()) {
    if (marks[index] === 'correct') continue;
    const match = remaining.indexOf(symbol);
    if (match < 0) continue;
    remaining.splice(match, 1);
    marks[index] = 'present';
  }
  return marks;
}

export class ChessdleRound {
  readonly #answer: ChessdlePattern;
  readonly #update: () => void;
  readonly #resolve: (won: boolean) => void;
  #rows: readonly ChessdleRow[] = [];
  #deadline: number | null = null;
  #outcome: ChessdleOutcome | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #closed = false;

  constructor(answer: ChessdlePattern, update: () => void, resolve: (won: boolean) => void) {
    if (!isChessdlePattern(answer)) throw new Error('Invalid Chessdle pattern');
    this.#answer = Object.freeze([...answer]);
    this.#update = update;
    this.#resolve = resolve;
  }

  view(): ChessdleView {
    const rows = this.#rows;
    if (this.#outcome) return { phase: 'revealed', rows, outcome: this.#outcome, answer: this.#answer };
    if (this.#deadline === null) return { phase: 'ready', rows };
    return { phase: 'guessing', rows, remainingMs: Math.max(0, this.#deadline - Date.now()) };
  }

  start(): boolean {
    if (this.#closed || this.#outcome || this.#deadline !== null) return false;
    this.#deadline = Date.now() + chessdleTimeMs;
    this.#timer = setTimeout(() => this.#reveal('timeout'), chessdleTimeMs);
    this.#update();
    return true;
  }

  guess(pattern: unknown, attempt: number): boolean {
    if (this.#closed || this.#deadline === null || this.#outcome) return false;
    if (Date.now() >= this.#deadline) {
      this.#reveal('timeout');
      return true;
    }
    if (attempt !== this.#rows.length || !isChessdlePattern(pattern)) return false;
    const marks = scoreChessdle(this.#answer, pattern);
    this.#rows = Object.freeze([...this.#rows, Object.freeze({ guess: Object.freeze([...pattern]), marks: Object.freeze(marks) })]);
    if (marks.every(mark => mark === 'correct')) this.#reveal('solved');
    else if (this.#rows.length === chessdleAttempts) this.#reveal('attempts');
    else this.#update();
    return true;
  }

  forfeit(): boolean {
    if (this.#closed || this.#outcome) return false;
    this.#reveal(this.#deadline !== null && Date.now() >= this.#deadline ? 'timeout' : 'forfeit');
    return true;
  }

  continue(): boolean {
    if (!this.#outcome || this.#closed) return false;
    this.close();
    this.#resolve(this.#outcome === 'solved');
    return true;
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
  }

  #reveal(outcome: ChessdleOutcome) {
    if (this.#closed || this.#outcome) return;
    clearTimeout(this.#timer);
    this.#outcome = outcome;
    this.#timer = setTimeout(() => this.continue(), chessdleRevealMs);
    this.#update();
  }
}
