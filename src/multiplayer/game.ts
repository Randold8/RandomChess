import {
  applyAction, boardRotationCard, createGame, expansionCard, holyHellCard, jailCard, legacyCardIds,
  lowerTileCard, matriarchyCard, raiseTileCard,
} from '../engine.ts';
import type { GameState, TerrainChanges } from '../engine.ts';
import type { AcceptedPacket } from './packets.ts';

// Keep IDs in this order for the lifetime of protocol v1. Append new cards at the end.
export const gameCards: readonly string[] = Object.freeze([
  ...legacyCardIds, raiseTileCard, lowerTileCard, matriarchyCard, expansionCard, jailCard, holyHellCard, boardRotationCard,
]);

export function newMatch(terrain?: TerrainChanges) {
  return createGame({ white: gameCards, black: gameCards }, undefined, terrain);
}

export function replayTurn(state: GameState, turn: AcceptedPacket) {
  if (turn.ply !== state.ply + 1) throw new Error('Turn is out of sequence');
  let index = 0;
  const next = applyAction(state, turn.action, () => {
    const roll = turn.rolls[index++];
    if (roll === undefined) throw new Error('Missing random result');
    return roll;
  });
  if (index !== turn.rolls.length) throw new Error('Unexpected random result');
  return next;
}
