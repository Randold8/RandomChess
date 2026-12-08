import { squareCoordinates } from '../src/engine.ts';
import type { Board, Piece, Square } from '../src/engine.ts';

// Pawns draw from the list for the file they were born on.
const pawnNames = {
  a: ['Ada', 'Alice', 'Arthur', 'Amelia', 'August', 'Anya'],
  b: ['Bea', 'Ben', 'Bianca', 'Boris', 'Bruno', 'Blythe'],
  c: ['Clara', 'Caleb', 'Cecilia', 'Colin', 'Cleo', 'Cora'],
  d: ['Dara', 'Daniel', 'Daphne', 'Diana', 'Dmitri', 'Dorian'],
  e: ['Edith', 'Elias', 'Emil', 'Eva', 'Esther', 'Elena'],
  f: ['Felix', 'Faye', 'Flora', 'Freddie', 'Frida', 'Finn'],
  g: ['Grace', 'Greta', 'Gideon', 'Graham', 'Gia', 'Gina'],
  h: ['Hazel', 'Hugo', 'Hannah', 'Henry', 'Heidi', 'Hector'],
  i: ['Ida', 'Iris', 'Ilya'], j: ['Jane', 'Jasper', 'June'],
  k: ['Kate', 'Kai', 'Kira'], l: ['Leo', 'Lena', 'Lucy'],
  m: ['Maya', 'Max', 'Mina'], n: ['Nina', 'Noah', 'Nora'],
  o: ['Olive', 'Omar', 'Oscar'], p: ['Pearl', 'Pavel', 'Pippa'],
  q: ['Quentin', 'Quinn', 'Quincy'], r: ['Rosa', 'Ravi', 'Ruth'],
  s: ['Sam', 'Sasha', 'Sofia'], t: ['Tess', 'Theo', 'Tara'],
  u: ['Uma', 'Uri', 'Ursula'], v: ['Vera', 'Victor', 'Violet'],
  w: ['Willa', 'Walter', 'Wendy'], x: ['Xavier', 'Xenia', 'Ximena'],
  y: ['Yara', 'Yuri', 'Yvette'], z: ['Zara', 'Zeno', 'Zoe'],
} satisfies Record<string, readonly string[]>;

const titles: Readonly<Partial<Record<string, readonly string[]>>> = {
  bishop: ['Saint Anselm', 'Sister Petronella', 'Abbot Clemens', 'Prior Ambrose', 'Canon Beatrice', 'Mother Agnes', 'Brother Ivo', 'Saint Sabina'],
  rook: ['The Iron Bastion', 'Siege Engine', 'The Watchtower', 'The Gatehouse', 'Stone Ram', 'The Redoubt', 'The Bulwark', 'The Keep'],
  king: ['King Alaric', 'King Edmund', 'King Leontes', 'King Casimir', 'King Osric', 'King Aurelius'],
  queen: ['Queen Eleanor', 'Queen Isolde', 'Queen Sabine', 'Queen Matilda', 'Queen Theodora', 'Queen Adelina'],
  knight: [
    'Sugarcube', 'Butterscotch', 'Cinnamon', 'Ginger', 'Clover', 'Honey', 'Maple', 'Nutmeg', 'Pepper', 'Toffee',
    'Biscuit', 'Oatmeal', 'Applejack', 'Peaches', 'Muffin', 'Caramel', 'Snickers', 'Pumpernickel', 'Molasses', 'Barley', 'Evil and Intimidating Horse', 'Special Week', 'Gold Ship', 'Vodka',
  ],
  jumper: ['Pip', 'Hopper', 'Skip', 'Tumble', 'Flick', 'Spring'],
  crownedJumper: ['The Golden Hare', 'Jack of Hills', 'The Leaping Crown', 'The Silver Hare'],
};
const yellowTitles = ['The Hollow King', 'The Golden Wanderer', 'The King From Below', 'King of Burning Light', 'Amber Crown', 'Hidden King', 'Merciless King'];

function namesFor(piece: Piece, square: Square): readonly string[] {
  if (piece.color === 'yellow') return yellowTitles;
  if (piece.kind === 'pawn') {
    const [file] = squareCoordinates(square);
    let column = file < 0 ? -file - 1 : file;
    while (column >= 26) column = Math.floor(column / 26) - 1;
    const letter = 'abcdefghijklmnopqrstuvwxyz'[column] as keyof typeof pawnNames;
    return pawnNames[letter];
  }
  return Object.hasOwn(titles, piece.kind) ? titles[piece.kind] ?? [] : [];
}

export function assignPieceNames(names: Map<string, string>, board: Board, seed: string): void {
  const used = new Set(names.values());
  for (const [square, piece] of board.entries()) {
    if (names.has(piece.id)) continue;
    const pool = namesFor(piece, square);
    if (!pool.length) continue;
    const available = pool.filter(name => !used.has(name));
    const candidates = available.length ? available : pool;
    let hash = 2166136261;
    for (const character of seed + ':' + piece.id) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
    const name = candidates[(hash >>> 0) % candidates.length];
    used.add(name);
    names.set(piece.id, name);
  }
}
