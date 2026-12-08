import { randomInt } from 'node:crypto';
import type { Card, Color } from '../engine.ts';
import { gameCards } from './game.ts';

export function isDrawVote(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

export function resolveDrawInterval(white: number, black: number, roundUp = () => randomInt(2) === 1): number {
  if (!isDrawVote(white) || !isDrawVote(black)) throw new Error('Invalid draw interval vote');
  const halves = Math.floor(white / 2) + Math.floor(black / 2);
  const remainder = white % 2 + black % 2;
  return halves + (remainder === 2 || (remainder === 1 && roundUp()) ? 1 : 0);
}

type DrawPiles = Record<Color, Card[]>;

export class RandomDeck {
  readonly #catalog: readonly Card[];
  readonly #randomIndex: (size: number) => number;
  #shared: Card[];
  #dealt: DrawPiles = { white: [], black: [] };
  #swapped: DrawPiles | null = null;

  constructor(catalog: readonly Card[] = gameCards, randomIndex: (size: number) => number = randomInt) {
    if (!catalog.length || new Set(catalog).size !== catalog.length) throw new Error('Expected one copy of each card');
    this.#catalog = [...catalog];
    this.#shared = [...catalog];
    this.#randomIndex = randomIndex;
  }

  draw(color: Color): Card {
    // Equal cadence alternates recipients, so swapped pools also line up for an odd catalog.
    if (!this.#shared.length && !this.#swapped) {
      this.#swapped = { white: this.#dealt.black, black: this.#dealt.white };
    } else if (this.#swapped && !this.#swapped.white.length && !this.#swapped.black.length) {
      this.#shared = [...this.#catalog];
      this.#dealt = { white: [], black: [] };
      this.#swapped = null;
    }

    const pool = this.#swapped ? this.#swapped[color] : this.#shared;
    if (!pool.length) throw new Error('No cards left for this side before the next refill');
    const [card] = pool.splice(this.#randomIndex(pool.length), 1);
    if (!this.#swapped) this.#dealt[color].push(card);
    return card;
  }
}
