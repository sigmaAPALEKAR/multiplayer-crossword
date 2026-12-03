import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Clock3,
  Copy,
  Crown,
  Eye,
  Flag,
  Keyboard,
  Link2,
  LoaderCircle,
  Menu,
  MessageCircle,
  MoreHorizontal,
  MousePointer2,
  Pencil,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  TimerReset,
  UserPlus,
  Users,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { MultiplayerSession } from './multiplayer';
import {
  fallbackPuzzle,
  getAdjacentCell,
  getClueForCell,
  getNextCell,
  getNumberMap,
  getOpenCells,
  loadPuzzle,
} from './puzzle';
import type { Direction, Player, Puzzle, PuzzleClue, RoomLink, RoomState } from './types';

type Screen = 'home' | 'play';
type RoomMode = 'solo' | 'host' | 'join';
type ModalMode = 'host' | 'join' | null;

const INVITE_PARAMS = new URLSearchParams(window.location.search);
const INVITE_HOST = INVITE_PARAMS.get('host');
const INVITE_ROOM = INVITE_PARAMS.get('room');

const PLAYER_COLORS = ['#e46d5d', '#3b82f6', '#a577da', '#e4a83c', '#2c9c87'];

function makeInitialState(puzzle: Puzzle, name: string, id = 'solo', isHost = false): RoomState {
  const firstOpenCell = getOpenCells(puzzle)[0] ?? 0;
  const stored = readProgress(puzzle.id);
  const player: Player = {
    id,
    name,
    color: PLAYER_COLORS[0],
    cursor: stored?.cursor ?? firstOpenCell,
    direction: stored?.direction ?? 'across',
    isHost,
    connected: true,
  };
  return {
    answers: stored?.answers?.length === puzzle.width * puzzle.height ? stored.answers : Array(puzzle.width * puzzle.height).fill(''),
    cursor: player.cursor,
    direction: player.direction,
    elapsedSeconds: stored?.elapsedSeconds ?? 0,
    startedAt: Date.now(),
    players: [player],
  };
}

function readProgress(puzzleId: string): Partial<RoomState> | null {
  try {
    const raw = localStorage.getItem(`crossword-progress:${puzzleId}`);
    return raw ? JSON.parse(raw) as Partial<RoomState> : null;
  } catch {
    return null;
  }
}

function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function formatPuzzleDate(date: string) {
  try {
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T12:00:00`)).toLowerCase();
  } catch {
    return 'today';
  }
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, ' ').slice(0, 18);
}

function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [roomMode, setRoomMode] = useState<RoomMode>('solo');
  const [modalMode, setModalMode] = useState<ModalMode>(INVITE_HOST ? 'join' : null);
  const [name, setName] = useState(() => localStorage.getItem('crossword-club-name') || '');
  const [draftName, setDraftName] = useState(() => localStorage.getItem('crossword-club-name') || '');
  const [puzzle, setPuzzle] = useState<Puzzle>(fallbackPuzzle);
  const [puzzleIsLive, setPuzzleIsLive] = useState(false);
  const [puzzleLoading, setPuzzleLoading] = useState(true);
  const [gameState, setGameState] = useState<RoomState>(() => makeInitialState(fallbackPuzzle, 'you'));
  const [playerId, setPlayerId] = useState('solo');
  const [roomLink, setRoomLink] = useState<RoomLink | null>(null);
  const [roomStatus, setRoomStatus] = useState('solo mode');
  const [toast, setToast] = useState('');
  const [checkMode, setCheckMode] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [showReveal, setShowReveal] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'clues' | 'room' | null>(null);
  const sessionRef = useRef<MultiplayerSession | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const toastTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    loadPuzzle().then(({ puzzle: loadedPuzzle, live }) => {
      if (!active) return;
      setPuzzle(loadedPuzzle);
      setPuzzleIsLive(live);
      setGameState(makeInitialState(loadedPuzzle, name || 'you'));
      setPuzzleLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (screen !== 'play' || completed) return;
    const timer = window.setInterval(() => {
      setGameState((current) => ({ ...current, elapsedSeconds: current.elapsedSeconds + 1 }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [screen, completed]);

  useEffect(() => {
    if (roomMode !== 'solo' || screen !== 'play') return;
    localStorage.setItem(`crossword-progress:${puzzle.id}`, JSON.stringify({
      answers: gameState.answers,
      cursor: gameState.cursor,
      direction: gameState.direction,
      elapsedSeconds: gameState.elapsedSeconds,
    }));
  }, [gameState, puzzle.id, roomMode, screen]);

  useEffect(() => {
    if (screen !== 'play' || completed) return;
    const openCells = getOpenCells(puzzle);
    const isSolved = openCells.length > 0 && openCells.every((index) => gameState.answers[index] === puzzle.grid[Math.floor(index / puzzle.width)][index % puzzle.width]);
    if (isSolved) {
      setCompleted(true);
      setToast('you solved it — beautifully done');
      if (toastTimeoutRef.current) window.clearTimeout(toastTimeoutRef.current);
      toastTimeoutRef.current = window.setTimeout(() => setToast(''), 3600);
    }
  }, [gameState.answers, puzzle, screen, completed]);

  useEffect(() => () => {
    sessionRef.current?.destroy();
    if (toastTimeoutRef.current) window.clearTimeout(toastTimeoutRef.current);
  }, []);

  const numberMap = useMemo(() => getNumberMap(puzzle), [puzzle]);
  const activeClue = useMemo(() => getClueForCell(puzzle, gameState.cursor, gameState.direction), [gameState.cursor, gameState.direction, puzzle]);
  const currentPlayer = gameState.players.find((player) => player.id === playerId) || gameState.players[0];
  const remotePlayers = gameState.players.filter((player) => player.id !== playerId);
  const activeCells = useMemo(() => new Set(activeClue?.cells || []), [activeClue]);
  const completedCount = getOpenCells(puzzle).filter((index) => Boolean(gameState.answers[index])).length;
  const completionPercent = Math.round((completedCount / Math.max(getOpenCells(puzzle).length, 1)) * 100);

  function showToast(message: string) {
    setToast(message);
    if (toastTimeoutRef.current) window.clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = window.setTimeout(() => setToast(''), 2800);
  }

  function startSolo() {
    sessionRef.current?.destroy();
    sessionRef.current = null;
    const nextName = normalizeName(name) || 'you';
    localStorage.setItem('crossword-club-name', nextName);
    setName(nextName);
    setRoomMode('solo');
    setPlayerId('solo');
    setRoomLink(null);
    setRoomStatus('solo mode');
    setCompleted(false);
    setRevealed(false);
    setGameState(makeInitialState(puzzle, nextName, 'solo'));
    setScreen('play');
  }

  function openHostModal() {
    setRoomMode('host');
    setDraftName(name);
    setModalMode('host');
  }

  function openJoinModal() {
    setRoomMode('join');
    setDraftName(name);
    setModalMode('join');
  }

  function startRoom() {
    const nextName = normalizeName(draftName) || 'you';
    localStorage.setItem('crossword-club-name', nextName);
    setName(nextName);
    setModalMode(null);
    sessionRef.current?.destroy();
    setCompleted(false);
    setRevealed(false);
    const isHost = roomMode === 'host';
    const initialState = makeInitialState(puzzle, nextName, 'pending', isHost);
    const session = new MultiplayerSession(puzzle, initialState, {
      onReady: (link) => {
        setRoomLink(link);
        setRoomStatus('room is live');
      },
      onPuzzle: (nextPuzzle) => {
        setPuzzle(nextPuzzle);
        setPuzzleIsLive(true);
      },
      onState: (nextState) => setGameState(nextState),
      onStatus: (status) => setRoomStatus(status),
    });
    sessionRef.current = session;
    if (isHost) session.createRoom(nextName);
    else if (INVITE_HOST) session.joinRoom(nextName, INVITE_HOST);
    else {
      setRoomStatus('paste a room link to join');
      showToast('open a friend invite link to join a room');
      return;
    }
    const id = session.getPlayerId();
    setPlayerId(id);
    setGameState({ ...initialState, players: [{ ...initialState.players[0], id }] });
    setRoomMode(isHost ? 'host' : 'join');
    setScreen('play');
  }

  function leaveGame() {
    sessionRef.current?.destroy();
    sessionRef.current = null;
    setScreen('home');
    setRoomMode('solo');
    setRoomLink(null);
    setRoomStatus('solo mode');
    setMobilePanel(null);
    window.history.replaceState({}, '', window.location.pathname);
  }

  function commitState(nextState: RoomState) {
    setGameState(nextState);
    if (roomMode !== 'solo') sessionRef.current?.updateState(nextState);
  }

  function selectCell(index: number) {
    if (puzzle.grid[Math.floor(index / puzzle.width)][index % puzzle.width] === '#') return;
    const nextDirection = index === gameState.cursor
      ? (gameState.direction === 'across' ? 'down' : 'across')
      : gameState.direction;
    const nextState = { ...gameState, cursor: index, direction: nextDirection as Direction };
    commitState(nextState);
    boardRef.current?.focus();
  }

  function selectClue(clue: PuzzleClue) {
    const nextState = { ...gameState, cursor: clue.cells[0], direction: clue.direction };
    commitState(nextState);
    setMobilePanel(null);
    boardRef.current?.focus();
  }

  function changeAnswer(letter: string) {
    const row = Math.floor(gameState.cursor / puzzle.width);
    const column = gameState.cursor % puzzle.width;
    if (puzzle.grid[row][column] === '#') return;
    const clue = getClueForCell(puzzle, gameState.cursor, gameState.direction);
    const answers = [...gameState.answers];
    answers[gameState.cursor] = letter;
    const nextCursor = getNextCell(puzzle, clue, gameState.cursor, 1);
    commitState({ ...gameState, answers, cursor: nextCursor });
  }

  function clearAnswer() {
    const answers = [...gameState.answers];
    answers[gameState.cursor] = '';
    commitState({ ...gameState, answers });
  }

  function moveWithinClue(step: 1 | -1) {
    const clue = getClueForCell(puzzle, gameState.cursor, gameState.direction);
    if (!clue) return;
    const nextCursor = getNextCell(puzzle, clue, gameState.cursor, step);
    commitState({ ...gameState, cursor: nextCursor });
  }

  function moveToAdjacent(direction: Direction, delta: 1 | -1) {
    const nextCursor = getAdjacentCell(puzzle, gameState.cursor, direction, delta);
    if (nextCursor !== null) commitState({ ...gameState, cursor: nextCursor, direction });
  }

  function handleBoardKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const key = event.key;
    if (/^[a-zA-Z]$/.test(key)) {
      event.preventDefault();
      changeAnswer(key.toUpperCase());
      return;
    }
    if (key === 'Backspace' || key === 'Delete') {
      event.preventDefault();
      if (key === 'Backspace' && !gameState.answers[gameState.cursor]) moveWithinClue(-1);
      clearAnswer();
      return;
    }
    if (key === 'ArrowLeft') { event.preventDefault(); moveToAdjacent('across', -1); return; }
    if (key === 'ArrowRight') { event.preventDefault(); moveToAdjacent('across', 1); return; }
    if (key === 'ArrowUp') { event.preventDefault(); moveToAdjacent('down', -1); return; }
    if (key === 'ArrowDown') { event.preventDefault(); moveToAdjacent('down', 1); return; }
    if (key === 'Tab') { event.preventDefault(); moveToNextClue(event.shiftKey ? -1 : 1); }
    if (key === ' ') { event.preventDefault(); commitState({ ...gameState, direction: gameState.direction === 'across' ? 'down' : 'across' }); }
  }

  function moveToNextClue(step: 1 | -1) {
    const clues = puzzle.clues[gameState.direction];
    const currentIndex = Math.max(0, clues.findIndex((clue) => clue.cells.includes(gameState.cursor)));
    const nextIndex = (currentIndex + step + clues.length) % clues.length;
    selectClue(clues[nextIndex]);
  }

  function revealPuzzle() {
    const answers = puzzle.grid.flatMap((row) => [...row].map((cell) => cell === '#' ? '' : cell));
    commitState({ ...gameState, answers });
    setRevealed(true);
    setShowReveal(false);
    setCompleted(true);
    showToast('the grid is yours — take a look around');
  }

  function resetPuzzle() {
    const firstOpenCell = getOpenCells(puzzle)[0] ?? 0;
    commitState({ ...gameState, answers: Array(puzzle.width * puzzle.height).fill(''), cursor: firstOpenCell, direction: 'across', elapsedSeconds: 0 });
    setCompleted(false);
    setRevealed(false);
    setCheckMode(false);
    setShowReset(false);
  }

  async function copyInvite() {
    if (!roomLink) return;
    try {
      await navigator.clipboard.writeText(roomLink.url);
      showToast('invite link copied');
    } catch {
      showToast(roomLink.url);
    }
  }

  if (screen === 'home') {
    return (
      <main className="site-shell home-shell">
        <HomeHeader onJoin={INVITE_HOST ? openJoinModal : undefined} />
        <HomeHero
          puzzle={puzzle}
          live={puzzleIsLive}
          loading={puzzleLoading}
          onSolo={startSolo}
          onFriends={openHostModal}
          invite={Boolean(INVITE_HOST)}
          onJoin={openJoinModal}
        />
        <HomeFooter />
        {modalMode && <NameModal mode={modalMode} draftName={draftName} roomCode={INVITE_ROOM} onChange={setDraftName} onClose={() => setModalMode(null)} onSubmit={startRoom} />}
        {toast && <Toast message={toast} />}
      </main>
    );
  }

  return (
    <main className="site-shell play-shell">
      <header className="play-header">
        <button className="brand-button" onClick={leaveGame} aria-label="back to home">
          <span className="brand-mark"><span /><span /><span /><span /></span>
          <span>crossword club</span>
        </button>
        <div className="play-header-center">
          <span className="eyebrow">{puzzleIsLive ? 'today’s daily' : 'club warmup'}</span>
          <h1>{puzzle.title.toLowerCase()}</h1>
        </div>
        <div className="play-header-actions">
          <div className={`connection-pill ${roomMode === 'solo' ? 'solo-pill' : ''}`}><span className="status-dot" />{roomStatus}</div>
          <button className="icon-button ghost-on-mobile" aria-label="open room panel" onClick={() => setMobilePanel('room')}><Users size={18} /></button>
          <button className="icon-button" aria-label="more options" onClick={() => setShowReset(true)}><MoreHorizontal size={19} /></button>
        </div>
      </header>

      <div className="play-layout">
        <section className="game-column">
          <div className="game-meta-row">
            <button className="quiet-button" onClick={() => setMobilePanel('clues')}><Menu size={16} /> clues</button>
            <div className="active-clue-short"><span>{activeClue?.number || '—'} {gameState.direction === 'across' ? 'a' : 'd'}</span><strong>{activeClue?.text || 'select a clue to begin'}</strong></div>
            <div className="timer-lockup"><Clock3 size={15} /><span>{formatTime(gameState.elapsedSeconds)}</span></div>
          </div>

          <div className="board-stage">
            {puzzleLoading && <div className="board-loading"><LoaderCircle className="spin" size={28} /><span>opening today’s grid</span></div>}
            <CrosswordGrid puzzle={puzzle} state={gameState} playerId={playerId} numberMap={numberMap} activeCells={activeCells} checkMode={checkMode} onCellClick={selectCell} boardRef={boardRef} onKeyDown={handleBoardKeyDown} />
            <div className="board-caption"><span>{puzzle.width} × {puzzle.height}</span><span>tab between clues · space to turn</span></div>
          </div>

          <div className="game-toolbar">
            <div className="toolbar-group">
              <button className={`tool-button ${checkMode ? 'active' : ''}`} onClick={() => setCheckMode((value) => !value)}><CheckCircle2 size={16} /> check</button>
              <button className="tool-button" onClick={() => setShowReveal(true)}><Eye size={16} /> reveal</button>
              <button className="tool-button desktop-only" onClick={() => setShowReset(true)}><RotateCcw size={16} /> reset</button>
            </div>
            <div className="progress-lockup"><span>progress</span><strong>{completionPercent}%</strong></div>
          </div>

          <div className="mobile-clue-strip">
            <button onClick={() => moveToNextClue(-1)} aria-label="previous clue"><ChevronLeft size={17} /></button>
            <div><span>{activeClue?.number || '—'} {gameState.direction}</span><strong>{activeClue?.text || 'select a clue'}</strong></div>
            <button onClick={() => moveToNextClue(1)} aria-label="next clue"><ChevronRight size={17} /></button>
          </div>
        </section>

        <aside className={`clue-panel ${mobilePanel === 'clues' ? 'mobile-open' : ''}`}>
          <div className="mobile-panel-header"><span>clues</span><button onClick={() => setMobilePanel(null)} aria-label="close clues"><X size={18} /></button></div>
          <div className="clue-panel-heading">
            <div><span className="eyebrow">{formatPuzzleDate(puzzle.date)}</span><h2>solve together,<br />think separately.</h2></div>
            <button className="clue-direction-toggle" onClick={() => commitState({ ...gameState, direction: gameState.direction === 'across' ? 'down' : 'across' })}>{gameState.direction}<ChevronDown size={14} /></button>
          </div>
          <div className="clue-list-wrap">
            <ClueList title="across" clues={puzzle.clues.across} activeClue={activeClue} onSelect={selectClue} answers={gameState.answers} />
            <ClueList title="down" clues={puzzle.clues.down} activeClue={activeClue} onSelect={selectClue} answers={gameState.answers} />
          </div>
          <div className="clue-panel-tip"><Keyboard size={16} /><span>type to fill · arrows to move · tab to jump</span></div>
        </aside>

        <aside className={`room-panel ${mobilePanel === 'room' ? 'mobile-open' : ''}`}>
          <div className="mobile-panel-header"><span>room</span><button onClick={() => setMobilePanel(null)} aria-label="close room"><X size={18} /></button></div>
          <RoomCard mode={roomMode} state={gameState} currentPlayer={currentPlayer} roomLink={roomLink} roomCode={roomLink?.roomCode || INVITE_ROOM} roomStatus={roomStatus} onCopy={copyInvite} onShare={copyInvite} onInvite={openHostModal} />
          <div className="room-note"><Sparkles size={16} /><span>everyone edits the same grid. watch their cursors glide in real time.</span></div>
          <div className="support-card"><div className="support-card-icon"><MessageCircle size={17} /></div><div><strong>keep it light</strong><span>no accounts, no leaderboard, no pressure.</span></div></div>
        </aside>
      </div>

      {completed && <CompletionBanner time={formatTime(gameState.elapsedSeconds)} revealed={revealed} onClose={() => setCompleted(false)} />}
      {showReveal && <ConfirmModal title="reveal this grid?" body="you can still keep playing after you peek. your time will stay on the clock." confirmLabel="reveal puzzle" onClose={() => setShowReveal(false)} onConfirm={revealPuzzle} />}
      {showReset && <ConfirmModal title="start this puzzle over?" body="this clears the letters on your screen. your room stays open for everyone else." confirmLabel="reset grid" onClose={() => setShowReset(false)} onConfirm={resetPuzzle} />}
      {toast && <Toast message={toast} />}
    </main>
  );
}

function HomeHeader({ onJoin }: { onJoin?: () => void }) {
  return (
    <header className="home-header">
      <button className="brand-button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
        <span className="brand-mark"><span /><span /><span /><span /></span>
        <span>crossword club</span>
      </button>
      <nav><a href="#how-it-works">how it works</a><a href="#about">about</a>{onJoin && <button onClick={onJoin}>join invite <ArrowRight size={14} /></button>}</nav>
    </header>
  );
}

function HomeHero({ puzzle, live, loading, onSolo, onFriends, invite, onJoin }: { puzzle: Puzzle; live: boolean; loading: boolean; onSolo: () => void; onFriends: () => void; invite: boolean; onJoin: () => void }) {
  return (
    <section className="home-hero">
      <div className="hero-copy">
        <div className="hero-kicker"><span className="kicker-line" /><span>{live ? 'the daily, together' : 'a tiny warmup for big thoughts'}</span></div>
        <h1>good puzzles<br /><em>are better shared.</em></h1>
        <p className="hero-subcopy">a considered crossword room for slow mornings, fast friends, and the satisfying little click of a letter landing in the right place.</p>
        <div className="hero-actions">
          <button className="primary-button" onClick={onSolo}><span>play solo</span><ArrowUpRight size={18} /></button>
          <button className="secondary-button" onClick={onFriends}><Users size={17} /><span>play with friends</span></button>
        </div>
        {invite && <button className="invite-detected" onClick={onJoin}><Link2 size={15} /><span>you’ve been invited to a room</span><ArrowRight size={15} /></button>}
        <div className="hero-footnote"><span className="tiny-avatars"><span>m</span><span>j</span><span>s</span></span><span>made for the people you’d text a clue to</span></div>
      </div>
      <div className="hero-visual">
        <div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" />
        <div className="hero-grid-card">
          <div className="grid-card-top"><span className="grid-card-label"><span className="live-dot" />{loading ? 'loading today’s grid' : live ? 'today’s daily' : 'club warmup'}</span><span className="grid-card-date">{formatPuzzleDate(puzzle.date)}</span></div>
          <MiniGrid puzzle={puzzle} />
          <div className="grid-card-bottom"><span>one grid · many minds</span><span><TimerReset size={14} /> 00:42:18</span></div>
        </div>
        <div className="floating-note note-top"><Sparkles size={15} /><span>same grid,<br />different brains</span></div>
        <div className="floating-note note-bottom"><span className="cursor-swatch" /><span>maya is in<br />the room</span></div>
      </div>
    </section>
  );
}

function MiniGrid({ puzzle }: { puzzle: Puzzle }) {
  const limit = puzzle.width > 10 ? 10 : puzzle.width;
  return (
    <div className="mini-grid" style={{ '--grid-size': limit } as CSSProperties}>
      {Array.from({ length: limit * limit }, (_, index) => {
        const row = Math.floor(index / limit);
        const column = index % limit;
        const sourceRow = Math.min(Math.floor(row * puzzle.height / limit), puzzle.height - 1);
        const sourceColumn = Math.min(Math.floor(column * puzzle.width / limit), puzzle.width - 1);
        const cell = puzzle.grid[sourceRow]?.[sourceColumn] || '#';
        return <span key={index} className={cell === '#' ? 'mini-block' : index % 9 === 0 ? 'mini-filled' : ''}>{cell === '#' ? '' : index % 9 === 0 ? 'a' : ''}</span>;
      })}
    </div>
  );
}

function HomeFooter() {
  return (
    <footer className="home-footer" id="how-it-works">
      <div className="footer-stat"><span>01</span><strong>open a room</strong><p>start the daily in one click, or make a private invite for your people.</p></div>
      <div className="footer-stat"><span>02</span><strong>fill the quiet bits</strong><p>see names and cursors move across one shared grid, like a little map of thought.</p></div>
      <div className="footer-stat"><span>03</span><strong>finish together</strong><p>the clock stays honest, the grid stays yours, and the win feels communal.</p></div>
      <div className="footer-signoff" id="about"><span>crossword club</span><span>made for the in-between moments.</span></div>
    </footer>
  );
}

function NameModal({ mode, draftName, roomCode, onChange, onClose, onSubmit }: { mode: 'host' | 'join'; draftName: string; roomCode: string | null; onChange: (value: string) => void; onClose: () => void; onSubmit: () => void }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="name-modal-title">
      <div className="name-modal">
        <button className="modal-close" onClick={onClose} aria-label="close"><X size={18} /></button>
        <div className="modal-icon">{mode === 'host' ? <Users size={21} /> : <Link2 size={21} />}</div>
        <span className="eyebrow">{mode === 'host' ? 'new room' : 'you’re invited'}</span>
        <h2 id="name-modal-title">{mode === 'host' ? 'who’s solving?' : 'what should we call you?'}</h2>
        <p>{mode === 'host' ? 'make a room, then send the link to the people who make clues fun.' : `enter your name and you’ll drop right into ${roomCode ? `room ${roomCode}` : 'the shared grid'}.`}</p>
        <label className="input-label" htmlFor="player-name">your name</label>
        <input id="player-name" autoFocus value={draftName} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') onSubmit(); }} placeholder="e.g. maya" maxLength={18} />
        <button className="primary-button wide-button" onClick={onSubmit}><span>{mode === 'host' ? 'make the room' : 'join the room'}</span><ArrowRight size={18} /></button>
        <span className="privacy-note"><Zap size={13} /> no account needed</span>
      </div>
    </div>
  );
}

function CrosswordGrid({ puzzle, state, playerId, numberMap, activeCells, checkMode, onCellClick, boardRef, onKeyDown }: { puzzle: Puzzle; state: RoomState; playerId: string; numberMap: Map<number, number>; activeCells: Set<number>; checkMode: boolean; onCellClick: (index: number) => void; boardRef: React.RefObject<HTMLDivElement | null>; onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void }) {
  const remoteByCell = useMemo(() => {
    const map = new Map<number, Player[]>();
    state.players.filter((player) => player.id !== playerId && player.connected !== false).forEach((player) => {
      const current = map.get(player.cursor) || [];
      current.push(player);
      map.set(player.cursor, current);
    });
    return map;
  }, [playerId, state.players]);
  return (
    <div className="crossword-board-wrap" onClick={() => boardRef.current?.focus()}>
      <div className="crossword-board" ref={boardRef} tabIndex={0} role="grid" aria-label="crossword grid" onKeyDown={onKeyDown} style={{ '--grid-size': puzzle.width } as CSSProperties}>
        {puzzle.grid.flatMap((row, rowIndex) => [...row].map((cell, columnIndex) => {
          const index = rowIndex * puzzle.width + columnIndex;
          if (cell === '#') return <div className="crossword-cell block" key={index} role="gridcell" />;
          const remotePlayers = remoteByCell.get(index) || [];
          const isWrong = checkMode && Boolean(state.answers[index]) && state.answers[index] !== cell;
          const cellStyle = remotePlayers[0] ? { '--remote-color': remotePlayers[0].color } as CSSProperties : undefined;
          return (
            <button key={index} className={`crossword-cell ${activeCells.has(index) ? 'in-entry' : ''} ${state.cursor === index ? 'selected' : ''} ${isWrong ? 'wrong' : ''} ${remotePlayers.length ? 'remote-selected' : ''}`} style={cellStyle} onClick={() => onCellClick(index)} aria-label={`cell ${index + 1}`} role="gridcell">
              {numberMap.has(index) && <span className="cell-number">{numberMap.get(index)}</span>}
              {state.answers[index] && <span className="cell-letter">{state.answers[index]}</span>}
              {remotePlayers.length > 0 && <span className="presence-tag" style={{ backgroundColor: remotePlayers[0].color }}>{remotePlayers[0].name.toLowerCase()}</span>}
            </button>
          );
        }))}
      </div>
    </div>
  );
}

function ClueList({ title, clues, activeClue, onSelect, answers }: { title: string; clues: PuzzleClue[]; activeClue: PuzzleClue | null; onSelect: (clue: PuzzleClue) => void; answers: string[] }) {
  return (
    <section className="clue-group">
      <div className="clue-group-title"><span>{title}</span><span>{clues.length}</span></div>
      <div className="clue-items">
        {clues.map((clue) => {
          const isActive = activeClue?.number === clue.number && activeClue.direction === clue.direction;
          const filled = clue.cells.filter((cell) => answers[cell]).length;
          return <button key={`${title}-${clue.number}`} className={`clue-item ${isActive ? 'active' : ''}`} onClick={() => onSelect(clue)}><span className="clue-number">{clue.number}</span><span className="clue-text">{clue.text}</span>{filled === clue.cells.length && <Check size={14} className="clue-complete" />}</button>;
        })}
      </div>
    </section>
  );
}

function RoomCard({ mode, state, currentPlayer, roomLink, roomCode, roomStatus, onCopy, onShare, onInvite }: { mode: RoomMode; state: RoomState; currentPlayer?: Player; roomLink: RoomLink | null; roomCode: string | null; roomStatus: string; onCopy: () => void; onShare: () => void; onInvite: () => void }) {
  const friends = state.players.filter((player) => player.id !== currentPlayer?.id);
  return (
    <div className="room-card">
      <div className="room-card-head"><div><span className="eyebrow">{mode === 'solo' ? 'your desk' : 'live room'}</span><h2>{mode === 'solo' ? 'just you, for now.' : roomCode || 'opening room…'}</h2></div><span className={`room-status-icon ${mode !== 'solo' ? 'is-live' : ''}`}>{mode === 'solo' ? <MousePointer2 size={17} /> : <Wifi size={17} />}</span></div>
      {mode === 'solo' ? (
        <div className="solo-room-copy"><p>solve at your own pace, then open a room whenever a clue needs a second brain.</p><button className="outline-button" onClick={onInvite}><UserPlus size={16} /> invite friends</button></div>
      ) : (
        <>
          <div className="room-people"><div className="avatar-stack">{state.players.slice(0, 4).map((player) => <span key={player.id} className="avatar" style={{ background: player.color }}>{player.name.slice(0, 1).toLowerCase()}</span>)}<button className="avatar add-avatar" onClick={onShare}><UserPlus size={14} /></button></div><div><strong>{state.players.length} {state.players.length === 1 ? 'solver' : 'solvers'}</strong><span>{roomStatus}</span></div></div>
          <button className="share-link-button" onClick={onCopy}><span className="share-link-icon"><Link2 size={16} /></span><span><small>invite link</small><strong>copy and send to a friend</strong></span><Copy size={16} /></button>
          <div className="room-card-foot"><span><span className="live-dot" /> changes sync instantly</span><button onClick={onShare} aria-label="share room"><Share2 size={15} /></button></div>
        </>
      )}
    </div>
  );
}

function CompletionBanner({ time, revealed, onClose }: { time: string; revealed: boolean; onClose: () => void }) {
  return <div className="completion-banner"><div className="completion-icon"><Flag size={18} /></div><div><span>{revealed ? 'a little peek never hurt' : 'that’s a wrap'}</span><strong>{revealed ? 'grid revealed' : 'puzzle complete'} <small>in {time}</small></strong></div><button onClick={onClose} aria-label="close completion"><X size={17} /></button></div>;
}

function ConfirmModal({ title, body, confirmLabel, onClose, onConfirm }: { title: string; body: string; confirmLabel: string; onClose: () => void; onConfirm: () => void }) {
  return <div className="modal-backdrop" role="dialog" aria-modal="true"><div className="confirm-modal"><button className="modal-close" onClick={onClose} aria-label="close"><X size={18} /></button><div className="modal-icon"><CircleHelp size={21} /></div><h2>{title}</h2><p>{body}</p><div className="confirm-actions"><button className="secondary-button" onClick={onClose}>keep playing</button><button className="primary-button" onClick={onConfirm}>{confirmLabel}<ArrowRight size={17} /></button></div></div></div>;
}

function Toast({ message }: { message: string }) {
  return <div className="toast"><Check size={15} /><span>{message}</span></div>;
}

export default App;
