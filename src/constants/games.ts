import type { GameInfo } from '../types/room'

export const GAME_LIST: GameInfo[] = [
  {
    type: 'quiz',
    name: 'クイズ対戦',
    emoji: '🧠',
    description: '早押しクイズで頭脳バトル！',
    color: '#8b5cf6',
    minPlayers: 2,
    maxPlayers: 8,
  },
  {
    type: 'drawing',
    name: 'お絵描き伝言',
    emoji: '🎨',
    description: '絵で伝えて当てよう！',
    color: '#f59e0b',
    minPlayers: 3,
    maxPlayers: 8,
  },
  {
    type: 'majority',
    name: '多数決ゲーム',
    emoji: '🗳️',
    description: '一番〇〇な人は誰？全員投票！',
    color: '#10b981',
    minPlayers: 3,
    maxPlayers: 10,
  },
  {
    type: 'werewolf',
    name: '人狼ライト',
    emoji: '🐺',
    description: '人狼を見つけ出せ！',
    color: '#ef4444',
    minPlayers: 4,
    maxPlayers: 10,
  },
]
