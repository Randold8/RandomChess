import { chessdleAttempts, chessdleSlots, chessdleSymbols } from '../src/rules/chessdle.ts';
import type { ChessdleMark, ChessdlePattern, ChessdleSymbol, ChessdleView } from '../src/rules/chessdle.ts';
import type { Color } from '../src/engine.ts';
import type { ChessdleReply } from '../src/multiplayer/rooms.ts';

const glyphs = { white: ['♔', '♕', '♖', '♗', '♘', '♙'], black: ['♚', '♛', '♜', '♝', '♞', '♟︎'] } as const;

type Challenge = {
  sequence: number;
  color: Color;
  view: ChessdleView;
  reply?(command: ChessdleReply): void;
};

function symbol(piece: ChessdleSymbol, color: Color): HTMLSpanElement {
  const element = document.createElement('span');
  element.className = 'piece ' + color;
  element.textContent = glyphs[color][chessdleSymbols.indexOf(piece)];
  element.setAttribute('aria-hidden', 'true');
  return element;
}

export function createChessdleDialog(dialog: HTMLDialogElement) {
  const title = dialog.querySelector<HTMLElement>('#chessdle-title')!;
  const description = dialog.querySelector<HTMLElement>('#chessdle-description')!;
  const timer = dialog.querySelector<HTMLElement>('#chessdle-timer')!;
  const rows = dialog.querySelector<HTMLElement>('#chessdle-rows')!;
  const answer = dialog.querySelector<HTMLElement>('#chessdle-answer')!;
  const input = dialog.querySelector<HTMLElement>('#chessdle-input')!;
  const palette = dialog.querySelector<HTMLElement>('#chessdle-palette')!;
  const cancel = dialog.querySelector<HTMLButtonElement>('#chessdle-cancel')!;
  const forfeit = dialog.querySelector<HTMLButtonElement>('#chessdle-forfeit')!;
  const erase = dialog.querySelector<HTMLButtonElement>('#chessdle-erase')!;
  const primary = dialog.querySelector<HTMLButtonElement>('#chessdle-primary')!;
  let color: Color = 'white';
  let pattern: ChessdleSymbol[] = [];
  let compose: ((pattern: ChessdlePattern) => void) | null = null;
  let challenge: Challenge | null = null;
  let entryRow: HTMLDivElement | null = null;
  let submitting = false;
  let countdown: ReturnType<typeof setInterval> | undefined;

  function tiles(pieces: ChessdlePattern, marks?: readonly ChessdleMark[]) {
    return Array.from({ length: chessdleSlots }, (_, index) => {
      const tile = document.createElement('span');
      const piece = pieces[index];
      const mark = marks?.[index];
      tile.className = 'chessdle-tile';
      if (!piece) tile.setAttribute('aria-label', 'Empty');
      else {
        tile.append(symbol(piece, color));
        tile.setAttribute('aria-label', piece + (mark ? ', ' + (mark === 'present' ? 'wrong slot' : mark) : ''));
      }
      if (mark) tile.dataset.mark = mark;
      return tile;
    });
  }

  function renderDraft() {
    entryRow?.replaceChildren(...tiles(pattern));
    entryRow?.children[pattern.length]?.classList.add('chessdle-next-slot');
    erase.disabled = submitting || pattern.length === 0;
    primary.disabled = submitting || (!input.hidden && pattern.length !== chessdleSlots);
    for (const button of palette.querySelectorAll('button')) {
      button.setAttribute('aria-disabled', String(submitting || pattern.length === chessdleSlots));
    }
  }

  function makeRow(label: string) {
    const row = document.createElement('div');
    row.className = 'chessdle-grid';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    return row;
  }

  function renderPalette() {
    palette.replaceChildren(...chessdleSymbols.map(piece => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button button-outline';
      button.setAttribute('aria-label', piece);
      button.append(symbol(piece, color));
      button.addEventListener('click', () => {
        if (submitting || pattern.length === chessdleSlots) return;
        pattern.push(piece);
        renderDraft();
      });
      return button;
    }));
  }

  function reset() {
    compose = null;
    challenge = null;
    entryRow = null;
    submitting = false;
    pattern = [];
    clearInterval(countdown);
    if (dialog.open) dialog.close();
    dialog.classList.remove('chessdle-watching');
    rows.replaceChildren();
    answer.replaceChildren();
  }

  function edit(owner: Color, target: string, submit: (pattern: ChessdlePattern) => void) {
    reset();
    color = owner;
    compose = submit;
    title.textContent = 'Set a Chessdle pattern';
    description.textContent = 'Targeting ' + target + '.';
    timer.hidden = answer.hidden = true;
    forfeit.hidden = true;
    description.hidden = rows.hidden = input.hidden = cancel.hidden = false;
    rows.setAttribute('aria-label', 'Pattern');
    entryRow = makeRow('Secret pattern');
    rows.replaceChildren(entryRow);
    primary.textContent = 'Send challenge';
    renderPalette();
    renderDraft();
    dialog.showModal();
  }

  function show(next: Challenge | null) {
    if (compose) return;
    if (!next) {
      if (challenge) reset();
      return;
    }
    const watching = !next.reply;
    if (challenge && watching !== !challenge.reply) reset();
    if (next.sequence === challenge?.sequence && next.view === challenge.view) return;
    const { view } = next;
    const guessing = view.phase === 'guessing';
    const enteringGuess = !watching && guessing && (next.sequence !== challenge?.sequence || challenge?.view.phase !== 'guessing');
    if (enteringGuess || view.rows.length !== challenge?.view.rows.length || view.phase !== 'guessing') pattern = [];
    submitting = false;
    color = next.color;
    challenge = next;
    clearInterval(countdown);
    dialog.classList.toggle('chessdle-watching', watching);
    title.textContent = 'Chessdle';
    cancel.hidden = true;
    forfeit.hidden = watching || view.phase === 'revealed';
    input.hidden = watching || !guessing;
    description.hidden = guessing;
    timer.hidden = !guessing;
    rows.hidden = view.phase === 'ready';
    rows.setAttribute('aria-label', 'Attempts');
    answer.hidden = view.phase !== 'revealed';
    entryRow = null;
    rows.replaceChildren(...Array.from({ length: chessdleAttempts }, (_, index) => {
      const label = 'Attempt ' + (index + 1);
      if (!watching && guessing && index === view.rows.length) {
        entryRow = makeRow(label + ', current');
        return entryRow;
      }
      const row = makeRow(label);
      const attempt = view.rows[index];
      row.append(...tiles(attempt?.guess ?? [], attempt?.marks));
      return row;
    }));
    if (view.phase === 'ready') {
      description.textContent = watching ? 'Waiting for your opponent.' : 'Solve the pattern in ' + chessdleAttempts + ' guesses.';
      primary.textContent = 'Start';
    } else if (view.phase === 'guessing') {
      description.textContent = '';
      primary.textContent = 'Guess';
      const deadline = Date.now() + view.remainingMs;
      const displayTime = () => {
        const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1_000));
        timer.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      };
      displayTime();
      countdown = setInterval(displayTime, 200);
    } else {
      const outcomes = { solved: 'Solved!', timeout: 'Time’s up!', attempts: 'Out of guesses!', forfeit: 'Forfeited.' };
      description.textContent = outcomes[view.outcome];
      primary.textContent = 'Return to board';
      const label = document.createElement('strong');
      label.textContent = 'Correct pattern';
      const row = document.createElement('div');
      row.className = 'chessdle-grid';
      row.append(...tiles(view.answer));
      answer.replaceChildren(label, row);
    }
    if (enteringGuess) renderPalette();
    renderDraft();
    if (!dialog.open) {
      if (watching) dialog.show();
      else dialog.showModal();
    }
    if (enteringGuess) palette.querySelector('button')?.focus();
    if (!watching && view.phase === 'revealed') primary.focus();
  }

  cancel.addEventListener('click', reset);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (compose) reset();
  });
  erase.addEventListener('click', () => {
    pattern.pop();
    renderDraft();
  });
  forfeit.addEventListener('click', () => {
    if (challenge?.view.phase === 'ready' || challenge?.view.phase === 'guessing') challenge.reply?.({ type: 'chessdleForfeit' });
  });
  primary.addEventListener('click', () => {
    if (compose && pattern.length === chessdleSlots) {
      const submit = compose;
      const secret = [...pattern];
      reset();
      submit(secret);
      return;
    }
    if (!challenge?.reply) return;
    if (challenge.view.phase === 'ready') challenge.reply({ type: 'chessdleStart' });
    else if (challenge.view.phase === 'revealed') challenge.reply({ type: 'chessdleContinue' });
    else if (!submitting && pattern.length === chessdleSlots) {
      submitting = true;
      renderDraft();
      challenge.reply({ type: 'chessdleGuess', pattern: [...pattern], attempt: challenge.view.rows.length });
    }
  });
  return { edit, show, reset };
}
