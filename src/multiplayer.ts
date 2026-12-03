import Peer, { type DataConnection } from 'peerjs';
import type { Direction, Player, Puzzle, RoomLink, RoomState } from './types';

type RoomMessage =
  | { type: 'join'; player: Player }
  | { type: 'change'; playerId: string; answers: string[]; cursor: number; direction: Direction; elapsedSeconds: number }
  | { type: 'state'; puzzle: Puzzle; state: RoomState }
  | { type: 'presence'; players: Player[] };

type Callbacks = {
  onReady: (link: RoomLink) => void;
  onPuzzle: (puzzle: Puzzle) => void;
  onState: (state: RoomState) => void;
  onStatus: (status: string) => void;
};

const PLAYER_COLORS = ['#e46d5d', '#3b82f6', '#a577da', '#e4a83c', '#2c9c87'];

export class MultiplayerSession {
  private peer?: Peer;
  private hostId = '';
  private playerId = '';
  private roomCode = '';
  private player?: Player;
  private puzzle: Puzzle;
  private state: RoomState;
  private callbacks: Callbacks;
  private connections = new Map<string, DataConnection>();

  constructor(puzzle: Puzzle, state: RoomState, callbacks: Callbacks) {
    this.puzzle = puzzle;
    this.state = state;
    this.callbacks = callbacks;
  }

  createRoom(name: string) {
    this.playerId = this.makeId();
    this.roomCode = this.makeRoomCode();
    this.player = { id: this.playerId, name, color: PLAYER_COLORS[0], cursor: this.state.cursor, direction: this.state.direction, isHost: true, connected: true };
    this.state = { ...this.state, players: [this.player] };
    this.peer = new Peer();
    this.callbacks.onStatus('opening a private room');
    this.peer.on('open', (id) => {
      this.hostId = id;
      this.callbacks.onReady({ url: this.makeInviteUrl(id), roomCode: this.roomCode });
      this.callbacks.onStatus('room is live');
    });
    this.peer.on('connection', (connection) => this.acceptConnection(connection));
    this.peer.on('error', (error) => this.callbacks.onStatus(error.type === 'unavailable-id' ? 'room id is busy, try again' : 'connection needs a refresh'));
    this.peer.on('disconnected', () => this.callbacks.onStatus('reconnecting room'));
  }

  joinRoom(name: string, hostId: string) {
    this.playerId = this.makeId();
    this.hostId = hostId;
    this.player = { id: this.playerId, name, color: PLAYER_COLORS[1], cursor: this.state.cursor, direction: this.state.direction, connected: true };
    this.peer = new Peer();
    this.callbacks.onStatus('joining the room');
    this.peer.on('open', () => {
      const connection = this.peer?.connect(hostId, { reliable: true });
      if (!connection) return;
      this.connections.set(hostId, connection);
      connection.on('open', () => {
        this.callbacks.onStatus('live with the room');
        this.send(connection, { type: 'join', player: this.player as Player });
      });
      connection.on('data', (payload) => this.handleMessage(payload as RoomMessage));
      connection.on('close', () => this.callbacks.onStatus('room host went away'));
      connection.on('error', () => this.callbacks.onStatus('could not reach room host'));
    });
    this.peer.on('error', () => this.callbacks.onStatus('could not reach room host'));
  }

  updateState(state: RoomState) {
    this.state = state;
    if (this.player) {
      this.player = { ...this.player, cursor: state.cursor, direction: state.direction };
      this.state = { ...state, players: state.players.map((player) => player.id === this.playerId ? this.player as Player : player) };
    }
    if (this.isHost()) {
      this.broadcast({ type: 'state', puzzle: this.puzzle, state: this.state });
      this.broadcast({ type: 'presence', players: this.state.players });
    } else {
      const hostConnection = this.connections.get(this.hostId);
      if (hostConnection?.open) {
        this.send(hostConnection, {
          type: 'change',
          playerId: this.playerId,
          answers: state.answers,
          cursor: state.cursor,
          direction: state.direction,
          elapsedSeconds: state.elapsedSeconds,
        });
      }
    }
  }

  destroy() {
    this.connections.forEach((connection) => connection.close());
    this.connections.clear();
    this.peer?.destroy();
  }

  getPlayerId() {
    return this.playerId;
  }

  isHost() {
    return Boolean(this.player?.isHost);
  }

  private acceptConnection(connection: DataConnection) {
    connection.on('open', () => this.callbacks.onStatus('friend is joining'));
    connection.on('data', (payload) => {
      const message = payload as RoomMessage;
      if (message.type === 'join') {
        const assignedColor = PLAYER_COLORS[this.state.players.length % PLAYER_COLORS.length];
        const player = { ...message.player, color: assignedColor, connected: true };
        this.connections.set(player.id, connection);
        this.state = { ...this.state, players: [...this.state.players.filter((item) => item.id !== player.id), player] };
        this.send(connection, { type: 'state', puzzle: this.puzzle, state: this.state });
        this.callbacks.onState(this.state);
        this.broadcast({ type: 'presence', players: this.state.players });
        return;
      }
      if (message.type === 'change') {
        this.state = {
          ...this.state,
          answers: message.answers,
          cursor: this.state.cursor,
          direction: this.state.direction,
          elapsedSeconds: Math.max(this.state.elapsedSeconds, message.elapsedSeconds),
          players: this.state.players.map((player) => player.id === message.playerId
            ? { ...player, cursor: message.cursor, direction: message.direction }
            : player),
        };
        this.callbacks.onState(this.state);
        this.broadcast({ type: 'state', puzzle: this.puzzle, state: this.state });
      }
    });
    connection.on('close', () => {
      const playerId = [...this.connections.entries()].find(([, item]) => item === connection)?.[0];
      if (!playerId) return;
      this.connections.delete(playerId);
      this.state = { ...this.state, players: this.state.players.filter((player) => player.id !== playerId) };
      this.callbacks.onState(this.state);
      this.broadcast({ type: 'presence', players: this.state.players });
    });
  }

  private handleMessage(message: RoomMessage) {
    if (message.type === 'state') {
      this.puzzle = message.puzzle;
      this.state = message.state;
      this.callbacks.onPuzzle(message.puzzle);
      this.callbacks.onState(message.state);
    }
    if (message.type === 'presence') {
      this.state = { ...this.state, players: message.players };
      this.callbacks.onState(this.state);
    }
  }

  private broadcast(message: RoomMessage) {
    this.connections.forEach((connection) => {
      if (connection.open) this.send(connection, message);
    });
  }

  private send(connection: DataConnection, message: RoomMessage) {
    try { connection.send(message); } catch { /* a peer may be closing */ }
  }

  private makeInviteUrl(peerId: string) {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('room', this.roomCode);
    url.searchParams.set('host', peerId);
    url.searchParams.set('puzzle', this.puzzle.id);
    return url.toString();
  }

  private makeId() {
    return globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
  }

  private makeRoomCode() {
    return Math.random().toString(36).slice(2, 8).toUpperCase();
  }
}
