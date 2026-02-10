/** ルームのプレイヤー */
export interface RoomPlayer {
  id: string        // PeerJS ID
  name: string
  isHost: boolean
  isReady: boolean
}

/** ルーム状態 */
export interface RoomState {
  roomCode: string
  players: RoomPlayer[]
  hostId: string
  gameType: GameType | null
  gameState: unknown  // ゲーム固有の状態
  phase: RoomPhase
}

/** ルームのフェーズ */
export type RoomPhase = 'lobby' | 'playing' | 'result'

/** ゲーム種別 */
export type GameType = 'quiz' | 'drawing' | 'majority' | 'werewolf'

/** P2Pメッセージ */
export interface PeerMessage {
  type: string
  payload: unknown
  senderId: string
  timestamp: number
}

/** ゲーム情報 */
export interface GameInfo {
  type: GameType
  name: string
  emoji: string
  description: string
  color: string
  minPlayers: number
  maxPlayers: number
}
