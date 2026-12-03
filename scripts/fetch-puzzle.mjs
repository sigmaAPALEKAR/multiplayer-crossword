import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const outputPath = new URL('../public/puzzle.json', import.meta.url);
const sourceUrl = process.env.CROSSWORD_API_URL || 'https://www.nytimes.com/svc/crosswords/v6/puzzle/daily.json';

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function readPuzString(bytes, cursor) {
  const end = bytes.indexOf(0, cursor);
  if (end === -1) return { value: '', next: bytes.length };
  return { value: Buffer.from(bytes.slice(cursor, end)).toString('utf8'), next: end + 1 };
}

function normalizePuz(bytes, sourcePath) {
  const width = bytes[0x2c];
  const height = bytes[0x2d];
  const clueCount = bytes.readUInt16LE(0x2e);
  if (!width || !height || !clueCount) throw new Error('the .puz file has no recognizable dimensions');

  const squareCount = width * height;
  const solutionStart = 0x34;
  const solution = Buffer.from(bytes.slice(solutionStart, solutionStart + squareCount)).toString('utf8');
  if (solution.length !== squareCount) throw new Error('the .puz file is truncated');

  let cursor = solutionStart + squareCount * 2;
  const metadata = [];
  for (let index = 0; index < 3 + clueCount; index += 1) {
    const result = readPuzString(bytes, cursor);
    metadata.push(result.value);
    cursor = result.next;
  }

  const title = metadata[0] || 'the washington post daily';
  const author = metadata[1] || '';
  const copyright = metadata[2] || '';
  const clueTexts = metadata.slice(3);
  const grid = Array.from({ length: height }, (_, row) => solution.slice(row * width, (row + 1) * width));
  const clues = { across: [], down: [] };
  let clueNumber = 0;
  const cellNumber = new Map();
  for (let index = 0; index < squareCount; index += 1) {
    const row = Math.floor(index / width);
    const column = index % width;
    if (solution[index] === '.') continue;
    const startsAcross = column === 0 || solution[index - 1] === '.';
    const startsDown = row === 0 || solution[index - width] === '.';
    if ((startsAcross && column + 1 < width && solution[index + 1] !== '.') || (startsDown && row + 1 < height && solution[index + width] !== '.')) {
      clueNumber += 1;
      cellNumber.set(index, clueNumber);
    }
  }

  for (let index = 0; index < squareCount; index += 1) {
    const row = Math.floor(index / width);
    const column = index % width;
    if (solution[index] === '.') continue;
    const number = cellNumber.get(index);
    if (!number) continue;
    const startsAcross = column === 0 || solution[index - 1] === '.';
    const startsDown = row === 0 || solution[index - width] === '.';
    if (startsAcross && column + 1 < width && solution[index + 1] !== '.') {
      const cells = [];
      for (let current = index; current < row * width + width && solution[current] !== '.'; current += 1) cells.push(current);
      clues.across.push({ number, direction: 'across', text: clueTexts[clues.across.length] || 'across clue', cells, answer: cells.map((cell) => solution[cell]).join('') });
    }
    if (startsDown && row + 1 < height && solution[index + width] !== '.') {
      const cells = [];
      for (let current = index; current < squareCount && solution[current] !== '.'; current += width) cells.push(current);
      clues.down.push({ number, direction: 'down', text: clueTexts[clues.across.length + clues.down.length] || 'down clue', cells, answer: cells.map((cell) => solution[cell]).join('') });
    }
  }

  const dateMatch = copyright.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}/i);
  const date = dateMatch ? new Date(dateMatch[0]).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
  return {
    id: `wapo-${date}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`,
    title,
    date,
    author,
    source: 'the washington post',
    sourceUrl: 'https://www.washingtonpost.com/games/',
    width,
    height,
    grid: grid.map((row) => row.replaceAll('.', '#')),
    clues,
    sourcePath,
  };
}

function normalizeNyt(payload) {
  const body = payload?.body?.[0];
  if (!body?.dimensions || !Array.isArray(body.cells) || !Array.isArray(body.clues)) {
    throw new Error('the daily source did not return a recognized crossword payload');
  }

  const width = Number(body.dimensions.width);
  const height = Number(body.dimensions.height);
  const cells = body.cells;
  const grid = [];
  for (let row = 0; row < height; row += 1) {
    const line = [];
    for (let column = 0; column < width; column += 1) {
      const cell = cells[row * width + column];
      line.push(cell?.answer ? cell.answer : '#');
    }
    grid.push(line.join(''));
  }

  const clues = body.clues.map((clue) => ({
    number: Number(clue.label),
    direction: clue.direction.toLowerCase(),
    text: clue.text?.[0]?.plain || clue.text?.[0]?.text || '',
    cells: clue.cells,
    answer: clue.cells.map((index) => cells[index]?.answer || '').join(''),
  }));

  return {
    id: `daily-${payload.publicationDate || new Date().toISOString().slice(0, 10)}`,
    title: body.title || 'the daily crossword',
    date: payload.publicationDate || new Date().toISOString().slice(0, 10),
    author: Array.isArray(payload.constructors) ? payload.constructors.join(' & ') : '',
    source: 'daily puzzle source',
    sourceUrl,
    width,
    height,
    grid,
    clues: {
      across: clues.filter((clue) => clue.direction === 'across'),
      down: clues.filter((clue) => clue.direction === 'down'),
    },
  };
}

try {
  let normalized;
  const wapoPath = process.env.WAPO_PUZ_PATH;
  if (wapoPath && await fileExists(wapoPath)) {
    normalized = normalizePuz(await readFile(wapoPath), wapoPath);
    console.log(`washington post puzzle ready: ${normalized.title} (${normalized.width}x${normalized.height})`);
  } else {
    const response = await fetch(sourceUrl, {
      headers: {
        accept: 'application/json',
        'user-agent': 'crossword-club/1.0 (+https://github.com/sigmaapalekar)',
      },
    });
    if (!response.ok) throw new Error(`daily source returned ${response.status}`);
    const payload = await response.json();
    normalized = normalizeNyt(payload);
  }
  await mkdir(new URL('../public/', import.meta.url), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  if (!wapoPath) console.log(`daily puzzle ready: ${normalized.title} (${normalized.width}x${normalized.height})`);
} catch (error) {
  await rm(outputPath, { force: true });
  console.warn(`daily puzzle fetch skipped: ${error instanceof Error ? error.message : String(error)}`);
}
