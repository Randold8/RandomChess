import {
  actualZombiesCard, applyAction, boardRotationCard, charlieHorseCard, chessdleCard, createGame, darkBargainCard, expansionCard, gameStatus, graveRobberyCard, gutsAndGloryCard, holyHellCard, ilVaticanoCard, jailCard, kingMeCard, legacyCardIds,
  lowerTileCard, matriarchyCard, mindControlCard, moveTheGoalpostCard, offWithTheirHeadsCard, paintTheRosesCard, piggybackCard, preciousSilverCard, princeAndPauperCard, raiseTileCard,
  secretHandshakeCard, starsCard, suddenlyBishopCard, threePawnsInATrenchcoatCard, throughTheLookingGlassCard, timewayAidCard, ultimatumCard, vowOfAbsolutionCard, withTurnOutcome,
} from '../engine.ts';
import type { Card, Color, GameState, TerrainChanges } from '../engine.ts';
import type { AcceptedPacket } from './packets.ts';
import type { GameMode } from './rooms.ts';

// Leave removed card IDs empty and append new cards at the end.
export const cardsByWireId: readonly (Card | undefined)[] = Object.freeze([
  ...legacyCardIds, raiseTileCard, lowerTileCard, matriarchyCard, expansionCard, jailCard, holyHellCard, boardRotationCard,
  princeAndPauperCard, secretHandshakeCard, gutsAndGloryCard, vowOfAbsolutionCard,
  ultimatumCard, offWithTheirHeadsCard, paintTheRosesCard, undefined, moveTheGoalpostCard, chessdleCard, actualZombiesCard,
  preciousSilverCard, starsCard, mindControlCard, darkBargainCard, piggybackCard, timewayAidCard,
  ilVaticanoCard, kingMeCard, suddenlyBishopCard, throughTheLookingGlassCard, charlieHorseCard,
  threePawnsInATrenchcoatCard, graveRobberyCard,
]);
export const gameCards: readonly Card[] = Object.freeze(cardsByWireId.filter(card => card !== undefined));

export function newMatch(terrain?: TerrainChanges, mode: GameMode = 'testing') {
  return createGame(mode === 'testing' ? { white: gameCards, black: gameCards } : {}, undefined, terrain);
}

export function turnsUntilDraw(ply: number, color: Color, interval: number): number {
  const completed = Math.floor((ply + (color === 'white' ? 1 : 0)) / 2);
  return interval - completed % interval;
}

export function addCardToHand(state: GameState, color: Color, card: Card): GameState {
  return Object.freeze({ ...state, hands: Object.freeze({
    ...state.hands, [color]: Object.freeze([...state.hands[color], card]),
  }) });
}

export type RandomMatchView = Readonly<{ color: Color | null; drawEvery: number }>;

export function replayTurn(state: GameState, turn: AcceptedPacket, randomView?: RandomMatchView) {
  if (turn.ply !== state.sequence + 1) throw new Error('Action is out of sequence');
  const actor = state.turn;
  const privateHand = randomView && randomView.color !== actor;
  // A confirmed card play reveals the card even when this viewer cannot see its owner's hand.
  const before = privateHand && turn.action.type === 'playCard' ? addCardToHand(state, actor, turn.action.card) : state;
  let index = 0;
  let next = applyAction(before, turn.action, () => {
    const roll = turn.rolls[index++];
    if (roll === undefined) throw new Error('Missing random result');
    return roll;
  });
  if (index !== turn.rolls.length) throw new Error('Unexpected random result');
  if (turn.outcome) next = withTurnOutcome(next, turn.outcome);
  const expectsDraw = Boolean(next.ply !== state.ply && randomView && randomView.color === actor
    && turnsUntilDraw(state.ply, actor, randomView.drawEvery) === 1 && gameStatus(next).type === 'playing');
  if (expectsDraw !== (turn.drawnCard !== undefined)) throw new Error('Unexpected draw result');
  return turn.drawnCard === undefined ? next : addCardToHand(next, actor, turn.drawnCard);
}
