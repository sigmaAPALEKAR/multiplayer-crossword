import type { Direction, Puzzle, PuzzleClue } from './types';

const FALLBACK_GRID = ['SATOR', 'AREPO', 'TENET', 'OPERA', 'ROTAS'];

const fallbackAcross: PuzzleClue[] = [
  { number: 1, direction: 'across', text: "an old palindrome's first word", cells: [0, 1, 2, 3, 4], answer: 'SATOR' },
  { number: 6, direction: 'across', text: 'a word in the famous latin square', cells: [5, 6, 7, 8, 9], answer: 'AREPO' },
  { number: 11, direction: 'across', text: 'the center of a five-word palindrome', cells: [10, 11, 12, 13, 14], answer: 'TENET' },
  { number: 16, direction: 'across', text: 'a latin word from the square', cells: [15, 16, 17, 18, 19], answer: 'OPERA' },
  { number: 21, direction: 'across', text: "the palindrome's last word", cells: [20, 21, 22, 23, 24], answer: 'ROTAS' },
];

const fallbackDown: PuzzleClue[] = [
  { number: 1, direction: 'down', text: 'what the square reads in column one', cells: [0, 5, 10, 15, 20], answer: 'SATOR' },
  { number: 2, direction: 'down', text: 'what the square reads in column two', cells: [1, 6, 11, 16, 21], answer: 'AREPO' },
  { number: 3, direction: 'down', text: 'what the square reads in column three', cells: [2, 7, 12, 17, 22], answer: 'TENET' },
  { number: 4, direction: 'down', text: 'what the square reads in column four', cells: [3, 8, 13, 18, 23], answer: 'OPERA' },
  { number: 5, direction: 'down', text: 'what the square reads in column five', cells: [4, 9, 14, 19, 24], answer: 'ROTAS' },
];

export const fallbackPuzzle: Puzzle = {
  id: 'club-warmup',
  title: 'the club warmup',
  date: new Date().toISOString().slice(0, 10),
  author: 'crossword club',
  source: 'club archive',
  width: 5,
  height: 5,
  grid: FALLBACK_GRID,
  clues: { across: fallbackAcross, down: fallbackDown },
};

export function normalizePuzzle(value: unknown): Puzzle | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<Puzzle>;
  if (!Array.isArray(candidate.grid) || !candidate.width || !candidate.height || !candidate.clues) return null;
  const across = Array.isArray(candidate.clues.across) ? candidate.clues.across : [];
  const down = Array.isArray(candidate.clues.down) ? candidate.clues.down : [];
  if (candidate.grid.length !== candidate.height || across.length === 0 || down.length === 0) return null;
  return {
    id: String(candidate.id || 'daily-puzzle'),
    title: String(candidate.title || 'the daily crossword'),
    date: String(candidate.date || new Date().toISOString().slice(0, 10)),
    author: candidate.author ? String(candidate.author) : undefined,
    source: String(candidate.source || 'daily puzzle source'),
    sourceUrl: candidate.sourceUrl ? String(candidate.sourceUrl) : undefined,
    width: Number(candidate.width),
    height: Number(candidate.height),
    grid: candidate.grid.map((row) => String(row).toUpperCase()),
    clues: {
      across: across.map((clue) => normalizeClue(clue, 'across')).filter(Boolean) as PuzzleClue[],
      down: down.map((clue) => normalizeClue(clue, 'down')).filter(Boolean) as PuzzleClue[],
    },
  };
}

function normalizeClue(value: unknown, direction: Direction): PuzzleClue | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<PuzzleClue>;
  if (!Array.isArray(candidate.cells) || !candidate.text) return null;
  return {
    number: Number(candidate.number || 0),
    direction,
    text: String(candidate.text),
    cells: candidate.cells.map(Number),
    answer: String(candidate.answer || '').toUpperCase(),
  };
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store', headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`puzzle source returned ${response.status}`);
  return response.json();
}

export async function loadPuzzle(): Promise<{ puzzle: Puzzle; live: boolean }> {
  const base = import.meta.env.BASE_URL || './';
  const staticUrl = `${base.replace(/\/$/, '')}/puzzle.json?day=${new Date().toISOString().slice(0, 10)}`;
  try {
    const puzzle = normalizePuzzle(await fetchJson(staticUrl));
    if (puzzle) return { puzzle, live: true };
  } catch {
    // the deploy-time snapshot is optional during local development
  }

  const directUrl = import.meta.env.VITE_CROSSWORD_API_URL;
  const endpoints = directUrl
    ? [directUrl]
    : [
        'https://www.nytimes.com/svc/crosswords/v6/puzzle/daily.json',
        'https://api.allorigins.win/raw?url=https%3A%2F%2Fwww.nytimes.com%2Fsvc%2Fcrosswords%2Fv6%2Fpuzzle%2Fdaily.json',
      ];
  for (const endpoint of endpoints) {
    try {
      const raw = await fetchJson(endpoint);
      const puzzle = normalizePuzzle(raw) || normalizeNytPayload(raw);
      if (puzzle) return { puzzle, live: true };
    } catch {
      // one source failing should never block the local warmup puzzle
    }
  }

  return { puzzle: fallbackPuzzle, live: false };
}

function normalizeNytPayload(payload: unknown): Puzzle | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = payload as {
    body?: Array<{
      title?: string;
      dimensions?: { width?: number; height?: number };
      cells?: Array<{ answer?: string }>;
      clues?: Array<{ label?: string; direction?: string; text?: Array<{ plain?: string }>; cells?: number[] }>;
    }>;
    id?: number;
    publicationDate?: string;
    constructors?: string[];
  };
  const body = data.body?.[0];
  const width = body?.dimensions?.width;
  const height = body?.dimensions?.height;
  if (!body || !width || !height || !body.cells || !body.clues) return null;
  const grid = Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_, column) => body.cells?.[row * width + column]?.answer || '#').join(''),
  );
  const clues = body.clues.map((clue) => ({
    number: Number(clue.label || 0),
    direction: clue.direction?.toLowerCase() === 'down' ? 'down' : 'across',
    text: clue.text?.[0]?.plain || '',
    cells: clue.cells || [],
    answer: (clue.cells || []).map((index) => body.cells?.[index]?.answer || '').join(''),
  })) as PuzzleClue[];
  return {
    id: `daily-${data.publicationDate || data.id || 'today'}`,
    title: body.title || 'the daily crossword',
    date: data.publicationDate || new Date().toISOString().slice(0, 10),
    author: data.constructors?.join(' & '),
    source: 'daily puzzle source',
    width,
    height,
    grid,
    clues: {
      across: clues.filter((clue) => clue.direction === 'across'),
      down: clues.filter((clue) => clue.direction === 'down'),
    },
  };
}

export function getOpenCells(puzzle: Puzzle): number[] {
  return puzzle.grid.flatMap((row, rowIndex) =>
    [...row].map((cell, columnIndex) => ({ cell, index: rowIndex * puzzle.width + columnIndex }))
      .filter(({ cell }) => cell !== '#')
      .map(({ index }) => index),
  );
}

export function getNumberMap(puzzle: Puzzle): Map<number, number> {
  const map = new Map<number, number>();
  [...puzzle.clues.across, ...puzzle.clues.down].forEach((clue) => map.set(clue.cells[0], clue.number));
  return map;
}

export function getClueForCell(puzzle: Puzzle, index: number, direction: Direction): PuzzleClue | null {
  return puzzle.clues[direction].find((clue) => clue.cells.includes(index)) || null;
}

export function getNextCell(puzzle: Puzzle, clue: PuzzleClue | null, index: number, step = 1): number {
  if (!clue) return index;
  const currentIndex = clue.cells.indexOf(index);
  const nextIndex = Math.min(Math.max(currentIndex + step, 0), clue.cells.length - 1);
  return clue.cells[nextIndex] ?? index;
}

export function getAdjacentCell(puzzle: Puzzle, index: number, direction: Direction, delta: 1 | -1): number | null {
  const row = Math.floor(index / puzzle.width);
  const column = index % puzzle.width;
  const nextRow = direction === 'down' ? row + delta : row;
  const nextColumn = direction === 'across' ? column + delta : column;
  if (nextRow < 0 || nextRow >= puzzle.height || nextColumn < 0 || nextColumn >= puzzle.width) return null;
  const nextIndex = nextRow * puzzle.width + nextColumn;
  return puzzle.grid[nextRow][nextColumn] === '#' ? null : nextIndex;
}

