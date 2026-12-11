type Drawing = readonly [silhouette: string, details: string, tint?: string];

// Ink contours and interior strokes on a 144 by 88 drawing plate.
const cards: Record<string, Drawing> = {
  onslaught: ['M26 66 44 46 58 54 84 27 77 20 107 17 104 47 96 39 68 69 50 60 37 74Z', 'M31 54 48 36M50 32 58 25M73 74 84 64M108 59 120 44', '#9b4c42'],
  polymorph: ['M30 67C28 46 42 32 61 32L59 21 78 29 89 18 94 36C104 38 111 52 116 61L105 72 88 62 82 50 66 67Z', 'M39 63Q43 43 65 39M92 44l6 3m-13 5 11 11M24 36l10 5m77-12 10-4', '#7c719e'],
  bizarreMutation: ['M48 69Q46 60 58 56L58 46Q44 40 48 28 52 18 64 18 77 18 79 31 83 42 69 46L70 54Q98 45 106 58L112 68 94 72 55 74Z', 'M75 58q6-10 18-12m-4 23 8-13M41 25l-10-8m73 23 12-7m-22-8 3-9', '#688968'],
  draught: ['M28 55C29 41 53 35 72 38 104 37 119 44 118 55L117 65C106 81 43 81 29 65Z', 'M29 54c8 17 77 20 89 1M43 53q10-10 29-10 24 0 34 10-12 12-35 12-21 0-28-12Z', '#9a694c'],
  telekinesis: ['M27 66L42 50 52 55 74 42Q82 35 88 41L86 46 104 40Q112 40 111 45L99 53 117 50Q123 51 120 56L104 64 91 75 59 77 48 73 37 82Z', 'M66 21q15-12 32 0M58 19l9-7m29 20 9-6M82 11l4-6M42 68l11-8', '#705780'],
  topsyTurvy: ['M27 32Q55 8 94 25L99 17 115 39 87 45 91 36Q56 27 33 47ZM117 58Q91 81 54 64L49 74 32 51 60 47 57 55Q90 65 111 48Z', 'M42 30l17-6m35 39-15 4M69 38l7 5-2 11m-8-11 7 11', '#64918b'],
  raiseTile: ['M27 57 72 35 116 56 72 79ZM27 57v9l45 18 44-19v-9M62 37V20H51L72 4l20 16H81v12', 'M72 78v6m-25-27 25-12 24 12-24 12Z', '#9c8651'],
  lowerTile: ['M26 45 71 25 118 45 72 67ZM26 45v13l46 23 46-22V45M62 18h19v11h11L72 48 51 29h11Z', 'M31 52l40 20 41-20M72 68v11', '#67828c'],
  matriarchy: ['M40 66 36 39 53 51 72 28 91 51 109 38 103 65ZM39 66h65v9H39Z', 'M43 62h57M72 24v-13m-6 7h12M31 36l-6-6m88 6 6-6M69 57l4-6 5 6-5 5Z', '#a17e42'],
  expansion: ['M20 56 59 38 94 55 56 76ZM62 38 96 22 129 37 95 53ZM59 37 28 22 63 7 95 21Z', 'M40 53l13 5m-3-10 13 5m31-26v17m-9-8h18M58 19l14 4', '#718651'],
  jail: ['M38 72V37q0-24 34-25 33 1 33 25v35ZM36 66h72v10H37Z', 'M49 67V39q1-13 23-17 23 4 23 17v28M61 28v39m12-45v45m12-38v38M48 49h48', '#6d7581'],
  holyHell: ['M67 8 55 32 72 30 46 66 74 52 65 79 101 31 81 35 97 8Z', 'M38 17l7 14m68-13-9 11M30 58l14-5m64-2 13 6M97 65l8 10', '#c99d52'],
  boardRotation: ['M42 37 73 23 105 39 73 57ZM103 21l14 3-6-13M40 62l-15-3 5 13', 'M52 27c12-13 40-16 62-4M94 59C71 74 43 77 28 62M57 44l31-14m-32 1 32 15', '#6d8693'],
  princeAndPauper: ['M29 72v-7l12-5 2-11q-11-7-6-17 8-10 17 0 5 10-5 17l3 11 11 6v6ZM82 73 82 61l10-9-7-20 11 6 11-15 10 15 11-6-8 22 10 7v12Z', 'M83 66h45m-99 2h32M66 32l10 5-10 5m4 6-9 5 9 5', '#a38654'],
  secretHandshake: ['M15 52 35 35 55 41 73 32 91 39 114 35 131 57 111 68 95 65 85 73 66 70 39 58 31 67Z', 'M35 38l-3 25m80-25 7 23M55 41l10 11 10-7 25 17M52 55l17 11m-4-14 19 13', '#9d735c'],
  gutsAndGlory: ['M40 66h63l7 11H33ZM50 63l5-32H42V15h11v8h12v-8h13v8h11v-8h12v16H88l6 32Z', 'M50 32h43M54 58h43M62 36l-3 16m19-9 7 10m-50-6-8 9m79-12 9 8', '#a87747'],
  vowOfAbsolution: ['M71 11v63M53 27h36M26 68q8-17 20-23l7 27-10 6ZM117 68q-8-17-20-23l-7 27 10 6Z', 'M55 17l-10-7m46 7 9-7M59 72l-4 9m30-9 4 9M34 62l6 10m69-10-6 10', '#9c875c'],
  ultimatum: ['M29 59 102 25 95 22 123 16 111 42 108 34 43 70ZM30 32 36 47 54 39 49 21 42 32Z', 'M28 66l15 2m-6 8 25-12m36-19 12 0M63 28l8-9m-8 14 10-3', '#a05047'],
  offWithTheirHeads: ['M28 24C14 26 21 47 35 44L109 70 119 66 51 36C39 27 37 21 28 24ZM29 65C16 61 23 41 37 46L108 20 121 22 50 55C41 65 37 68 29 65Z', 'M31 32q-8 0-4 8 6 4 9-2 0-5-5-6Zm0 26q-8-1-4-8 6-4 9 2 0 5-5 6ZM59 45l6 5', '#a65e57'],
  paintTheRoses: ['M46 41C26 36 30 17 45 18 47 6 68 10 72 19 90 16 96 38 78 43 76 56 50 56 46 41ZM66 47q-3 14-1 30M66 63q20-18 30-7-13 17-31 11M64 70q-19 3-26-13 16-5 26 9', 'M53 36q-9-12 5-15 14-5 16 8-3 14-17 11m0-11q9-6 12 2-3 6-10 3M101 32l15-14 7 8-17 13-10 4Z', '#ab5a62'],
  moveTheGoalpost: ['M30 71V29H22l15-14 15 14h-9v42ZM83 71V29h-8l15-14 15 14h-9v42ZM43 34h40v10H43Z', 'M12 73h117m-76-16 22 0m-7-7 8 7-8 7m38-10 17 0m-6-6 7 6-7 6', '#a58a54'],
  chessdle: ['M30 14h84v61H30Z', 'M30 34h84M30 54h84M51 14v61m21-61v61m21-61v61M35 28l5-6 5 5m10 23 6-10 6 10m10 19 5-8 6 7m9-42 5-5 6 5', '#6b9070'],
  actualZombies: ['M25 73q28-7 46-4l-8-15-12-10q-4-5 1-8 3-2 9 7l5 1-10-21q-3-7 2-9 5 0 7 6l9 20-5-26q0-6 5-6 4 1 5 9l5 20 1-15q0-6 5-5 4 1 4 6l-1 23 7-7q9-3 8 4l-14 20 1 6 29 3Z', 'M28 81l24-5m44 1 22 5M73 52l9 2 6 10m-50-9-8-4', '#789164'],
  threePawnsInATrenchcoat: ['M55 26l-6-15 14 5 9-9 9 9 14-5-6 15ZM38 73l9-35 14-9 11 7 11-7 14 9 9 35-25 6-9-8-9 8Z', 'M62 30l-7 16 12 7-6 16m21-39 7 16-12 7 6 16M72 47v22m-3-18h6m-6 9h6M27 68v-4l5-3 2-5q-5-3-2-7 4-4 8 0 3 4-2 7l2 5 5 3v4Zm72 0v-4l5-3 2-5q-5-3-2-7 4-4 8 0 3 4-2 7l2 5 5 3v4Z', '#9b7c50'],
  graveRobbery: ['M32 65V37q0-15 18-15t18 15v28ZM75 55l27-36-7-6 5-6 18 14-5 6-6-5-24 36ZM76 54l15 11-7 11-19 3-4-14Z', 'M50 33v19m-8-12h16M24 67h38m-27 7 11 4 11-4m33-30 4 3m-3 29 19-5m-3-12 9-2', '#7c8972'],
  preciousSilver: ['M24 53q12-18 34-18t33 18q-11 18-33 18T24 53ZM68 31q9-15 24-14 18 1 24 15-7 16-25 16-13-1-23-17Z', 'M29 51q10-10 29-10 16 0 27 11-11 11-27 11T29 51Zm49-21q11-10 23-4l7 5q-13 11-24 8M41 23l5-9 5 9-5 7Z', '#7b91a2'],
  stars: ['M56 15 63 33 82 35 67 48 72 67 55 57 39 67 43 48 29 35 49 32ZM110 39l4 8 10 2-7 6 2 10-9-5-8 5 2-10-7-6 10-2Z', 'M80 34l31-20m-19 25 28-13M22 55l-7 8m77 4-9 11M67 16l5-6', '#8076a4'],
  mindControl: ['M23 45q22-20 50-21t48 21q-18 22-48 22T23 45Z', 'M61 37c18-11 30 12 14 19-13 4-20-13-8-18 8-1 10 10 2 11M73 13V5M40 20l-7-8m73 8 8-8M39 68l-7 8m75-8 8 8', '#8e6d9d'],
  darkBargain: ['M55 73h36l8 8H44ZM60 72l4-24-12-17 11-12 10 9 10-9 10 12-12 17 5 24Z', 'M73 26V8m-8 7h16M32 70c-12-22 5-40 19-48m61 48c10-21-5-41-19-48M32 70l-8-3m86 4 9-4M58 68h30', '#a87945'],
  piggyback: ['M29 75l6-10 12-5 3-10q-13-13-3-23 12-10 22 1 8 10-3 22l4 10 7 4 16-11-4-15-9 5-7-7 17-18 12-3 3-7 7 11 8 5 7 16-6 14 4 21Z', 'M39 67h35m5 2 15-5m4-31 5 2m15-2q6 10 1 19M33 39l-9-4m44-17 10-7', '#98724d'],
  timewayAid: ['M46 12h52v10H46ZM51 22q0 15 16 22-16 10-17 22h44q-1-12-17-22 16-7 16-22ZM46 66h52v10H46Z', 'M28 42q2-22 24-30m44 60q22-7 22-28M112 49l6-7 7 6M25 35l3 9 8-3M59 60l5-9 8 5 8-5 5 9Z', '#8c72a3'],
  ilVaticano: ['M24 68h22v6H24ZM27 66l3-24q-4-12 5-21 10 9 6 21l3 24ZM98 68h22v6H98ZM101 66l3-24q-4-12 5-21 10 9 6 21l3 24ZM64 36l8 8 8-8 5 5-8 8 8 8-5 5-8-8-8 8-5-5 8-8-8-8Z', 'M35 28v10m-4-5h8M109 28v10m-4-5h8M46 22q26-14 52 0m-7-5 8 5-8 4M98 66q-26 14-52 0m7 5-8-5 8-4', '#9c7b4f'],
  kingMe: ['M34 61C35 49 55 44 72 45 92 44 110 49 110 61v8C99 81 45 81 34 69ZM44 45l-4-22 17 11 15-19 15 19 17-11-4 22Z', 'M35 60c10 13 64 13 74 0M47 41h50M72 11V5M33 21l-8-5m86 5 8-5M56 59q16 7 32 0', '#b08643'],
  suddenlyBishop: ['M32 73v-5l9-4 2-9q-8-6-3-14 7-7 14 0 5 8-3 14l2 9 9 4v5ZM74 73l4-6 9-4 4-19q-11-11-2-25 8-10 13-11 6 1 13 11 9 14-2 25l4 19 9 4 4 6Z', 'M102 18l-8 14m4-5 7 4M78 67h48M33 69h28M65 24l-9-7m6-1 3-9M26 39l-8-3m8 11-9 2', '#6e8c6e'],
  throughTheLookingGlass: ['M56 73h32l4 6H52ZM60 72V32q0-18 12-18t12 18v40ZM18 40h22v-8l14 12-14 12v-8H18ZM92 40h20v-8l14 12-14 12v-8H92Z', 'M65 67V33q0-12 7-12t7 12v34ZM67 36l9-9m-9 20 10-10M72 14V7M48 25q6 19 0 38m48-38q-6 19 0 38', '#6b8fa3'],
  charlieHorse: ['M42 74h54l5 7H37ZM49 73l6-18-13-8 4-9 14 3 4-11-15-4-3-8 18-9 9-6 5 8 12 3-4 9 9 11-7 8-10-4-4 14 13 9-4 8-12-5-4 12Z', 'M76 23l3 2M63 18l-5 8m2 3-6 7M26 34l10 4-7 7 10 4M114 27l-10 6 7 6-11 6M44 70h49', '#a66a46'],
};

const images = new Map<string, string>();

function plate(drawing: Drawing, ink: string, tint: string, fill: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 288;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.scale(2, 2);
  const wash = ctx.createRadialGradient(71, 44, 4, 71, 44, 75);
  wash.addColorStop(0, tint + '7d');
  wash.addColorStop(1, tint + '00');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 144, 88);
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.23;
  ctx.lineWidth = 0.6;
  for (let index = 0; index < 25; index++) {
    const x = 17 + index * 4.6;
    const y = 67 + Math.sin(index * 2.5) * 6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 12, y + 10);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const silhouette = new Path2D(drawing[0]);
  ctx.fillStyle = fill;
  ctx.fill(silhouette);
  ctx.lineWidth = 1.8;
  ctx.stroke(silhouette);
  ctx.lineWidth = 1.15;
  ctx.stroke(new Path2D(drawing[1]));
  return canvas.toDataURL('image/png');
}

export function illustration(kind: string): HTMLImageElement {
  let source = images.get(kind);
  if (!source) {
    const drawing = Object.hasOwn(cards, kind) ? cards[kind] : cards.chessdle;
    source = plate(drawing, '#38342a', drawing[2] ?? '#a38654', '#f1e4c8');
    images.set(kind, source);
  }
  const image = document.createElement('img');
  if (source) image.src = source;
  image.alt = '';
  image.draggable = false;
  image.width = 144;
  image.height = 88;
  return image;
}
