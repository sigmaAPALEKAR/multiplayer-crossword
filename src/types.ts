export type Direction = 'across' | 'down';

export type PuzzleClue = {
  number: number;
  direction: Direction;
  text: string;
  cells: number[];
  answer: string;
};

export type Puzzle = {
  id: string;
  title: string;
  date: string;
  author?: string;
  source: string;
  sourceUrl?: string;
  width: number;
  height: number;
  grid: string[];
  clues: {
    across: PuzzleClue[];
    down: PuzzleClue[];
  };
};

export type Player = {
  id: string;
  name: string;
  color: string;
  cursor: number;
  direction: Direction;
  isHost?: boolean;
  connected?: boolean;
};

export type RoomState = {
  answers: string[];
  cursor: number;
  direction: Direction;
  elapsedSeconds: number;
  startedAt: number;
  players: Player[];
};

export type RoomLink = {
  url: string;
  roomCode: string;
};
