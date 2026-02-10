import { useRoomStore } from '../store/roomStore'
import { GAME_LIST } from '../constants/games'
import { Button } from './ui/Button'
import { motion } from 'framer-motion'
import { Copy, Crown, User, LogOut } from 'lucide-react'
import { useState } from 'react'
import type { GameType } from '../types/room'

export function LobbyScreen() {
  const { roomCode, players, isHost, gameType, selectGame, startGame, leaveRoom } = useRoomStore()
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(roomCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const selectedGame = GAME_LIST.find((g) => g.type === gameType)
  const canStart = isHost && gameType && players.length >= (selectedGame?.minPlayers ?? 2)

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex-1 flex flex-col p-4"
    >
      {/* ルームコード */}
      <div className="text-center py-4">
        <p className="text-text-muted text-sm mb-1">ルームコード</p>
        <button onClick={handleCopy} className="flex items-center gap-2 mx-auto active:scale-95">
          <span className="text-4xl font-bold tracking-[0.3em] text-primary">{roomCode}</span>
          <Copy size={20} className="text-text-muted" />
        </button>
        {copied && <p className="text-success text-xs mt-1">コピーしました！</p>}
      </div>

      {/* プレイヤー一覧 */}
      <div className="mb-4">
        <h3 className="text-sm text-text-muted mb-2">参加者 ({players.length}人)</h3>
        <div className="flex flex-col gap-2">
          {players.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3 rounded-xl bg-surface border border-white/5">
              {p.isHost ? <Crown size={16} className="text-accent" /> : <User size={16} className="text-text-muted" />}
              <span className="flex-1 font-medium">{p.name}</span>
              {p.isHost && <span className="text-xs text-accent">ホスト</span>}
            </div>
          ))}
        </div>
      </div>

      {/* ゲーム選択（ホストのみ） */}
      {isHost && (
        <div className="mb-4">
          <h3 className="text-sm text-text-muted mb-2">ゲームを選択</h3>
          <div className="grid grid-cols-2 gap-2">
            {GAME_LIST.map((game) => (
              <button
                key={game.type}
                onClick={() => selectGame(game.type as GameType)}
                className={`p-3 rounded-xl border transition-all active:scale-95 ${
                  gameType === game.type
                    ? 'border-primary bg-primary/20'
                    : 'border-white/5 bg-surface'
                }`}
              >
                <span className="text-2xl block">{game.emoji}</span>
                <span className="text-xs font-medium block mt-1">{game.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ゲスト: 選択されたゲーム表示 */}
      {!isHost && gameType && selectedGame && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-surface border border-white/5 text-center">
          <span className="text-2xl">{selectedGame.emoji}</span>
          <p className="font-medium mt-1">{selectedGame.name}</p>
          <p className="text-xs text-text-muted">ホストがゲームを開始するのを待っています...</p>
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        {isHost && (
          <Button size="lg" className="w-full" disabled={!canStart} onClick={startGame}>
            ゲーム開始
          </Button>
        )}
        <Button variant="ghost" className="w-full flex items-center justify-center gap-2" onClick={leaveRoom}>
          <LogOut size={16} />
          退出
        </Button>
      </div>
    </motion.div>
  )
}
