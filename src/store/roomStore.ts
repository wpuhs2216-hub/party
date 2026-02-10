import { create } from 'zustand'
import { RoomConnection } from '../lib/peer'
import type { RoomPlayer, GameType, RoomPhase } from '../types/room'

interface RoomStore {
  // 接続
  connection: RoomConnection
  isConnected: boolean
  isHost: boolean
  roomCode: string
  myPeerId: string
  myName: string
  error: string | null

  // ルーム状態
  players: RoomPlayer[]
  gameType: GameType | null
  phase: RoomPhase
  gameState: unknown

  // アクション
  setMyName: (name: string) => void
  createRoom: () => Promise<string>
  joinRoom: (code: string) => Promise<void>
  selectGame: (type: GameType) => void
  startGame: () => void
  updateGameState: (state: unknown) => void
  sendAction: (action: unknown) => void
  setPhase: (phase: RoomPhase) => void
  leaveRoom: () => void
  reset: () => void
}

export const useRoomStore = create<RoomStore>((set, get) => {
  const connection = new RoomConnection()

  // メッセージ受信ハンドラ
  connection.onMessage = (senderId, data) => {
    const msg = data as { type: string; payload: unknown }

    switch (msg.type) {
      // ホストからのルーム状態同期
      case 'room-sync': {
        const sync = msg.payload as {
          players: RoomPlayer[]
          gameType: GameType | null
          phase: RoomPhase
          gameState: unknown
        }
        set({
          players: sync.players,
          gameType: sync.gameType,
          phase: sync.phase,
          gameState: sync.gameState,
        })
        break
      }

      // ゲスト→ホスト: 参加通知
      case 'join': {
        const { name, peerId } = msg.payload as { name: string; peerId: string }
        const state = get()
        if (!state.isHost) break

        const newPlayer: RoomPlayer = {
          id: peerId,
          name,
          isHost: false,
          isReady: false,
        }
        const players = [...state.players, newPlayer]
        set({ players })
        syncToAll()
        break
      }

      // ゲスト→ホスト: ゲームアクション
      case 'game-action': {
        // ホストのゲームロジックに委譲
        const handler = (window as unknown as { __gameActionHandler?: (senderId: string, action: unknown) => void }).__gameActionHandler
        handler?.(senderId, msg.payload)
        break
      }

      // ホスト→ゲスト: ゲーム状態更新
      case 'game-state': {
        set({ gameState: msg.payload })
        break
      }

      default:
        break
    }
  }

  // 接続変更ハンドラ
  connection.onConnectionChange = (peers) => {
    const state = get()
    if (state.isHost) {
      // 切断されたプレイヤーを除去
      const players = state.players.filter(
        (p) => p.isHost || peers.includes(p.id)
      )
      set({ players })
      syncToAll()
    }
    set({ isConnected: peers.length > 0 || state.isHost })
  }

  connection.onError = (error) => {
    set({ error })
  }

  /** ホストから全ゲストにルーム状態を同期 */
  function syncToAll() {
    const state = get()
    if (!state.isHost) return
    connection.broadcast({
      type: 'room-sync',
      payload: {
        players: state.players,
        gameType: state.gameType,
        phase: state.phase,
        gameState: state.gameState,
      },
    })
  }

  return {
    connection,
    isConnected: false,
    isHost: false,
    roomCode: '',
    myPeerId: '',
    myName: localStorage.getItem('party-name') || '',
    error: null,

    players: [],
    gameType: null,
    phase: 'lobby',
    gameState: null,

    setMyName: (name) => {
      localStorage.setItem('party-name', name)
      set({ myName: name })
    },

    createRoom: async () => {
      const state = get()
      const code = await connection.createRoom()
      const hostPlayer: RoomPlayer = {
        id: connection.myPeerId,
        name: state.myName,
        isHost: true,
        isReady: true,
      }
      set({
        roomCode: code,
        isHost: true,
        isConnected: true,
        myPeerId: connection.myPeerId,
        players: [hostPlayer],
        phase: 'lobby',
      })
      return code
    },

    joinRoom: async (code) => {
      await connection.joinRoom(code)
      const state = get()
      set({
        roomCode: code.toUpperCase(),
        isHost: false,
        isConnected: true,
        myPeerId: connection.myPeerId,
      })
      // ホストに参加通知
      connection.sendToHost({
        type: 'join',
        payload: { name: state.myName, peerId: connection.myPeerId },
      })
    },

    selectGame: (type) => {
      set({ gameType: type })
      syncToAll()
    },

    startGame: () => {
      set({ phase: 'playing' })
      syncToAll()
    },

    updateGameState: (gameState) => {
      set({ gameState })
      const state = get()
      if (state.isHost) {
        connection.broadcast({ type: 'game-state', payload: gameState })
      }
    },

    sendAction: (action) => {
      const state = get()
      if (state.isHost) {
        // ホスト自身のアクション
        const handler = (window as unknown as { __gameActionHandler?: (senderId: string, action: unknown) => void }).__gameActionHandler
        handler?.(state.myPeerId, action)
      } else {
        connection.sendToHost({ type: 'game-action', payload: action })
      }
    },

    setPhase: (phase) => {
      set({ phase })
      syncToAll()
    },

    leaveRoom: () => {
      connection.destroy()
      set({
        isConnected: false,
        isHost: false,
        roomCode: '',
        myPeerId: '',
        players: [],
        gameType: null,
        phase: 'lobby',
        gameState: null,
        error: null,
      })
    },

    reset: () => {
      set({
        gameType: null,
        phase: 'lobby',
        gameState: null,
      })
      syncToAll()
    },
  }
})
