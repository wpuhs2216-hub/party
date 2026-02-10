import { useState } from 'react'
import { useRoomStore } from '../store/roomStore'
import { Button } from './ui/Button'
import { motion } from 'framer-motion'
import { Users, Plus, LogIn } from 'lucide-react'

export function HomeScreen() {
  const { myName, setMyName, createRoom, joinRoom, error } = useRoomStore()
  const [mode, setMode] = useState<'home' | 'create' | 'join'>('home')
  const [joinCode, setJoinCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [localError, setLocalError] = useState('')

  const handleCreate = async () => {
    if (!myName.trim()) {
      setLocalError('名前を入力してください')
      return
    }
    setLoading(true)
    setLocalError('')
    try {
      await createRoom()
    } catch {
      setLocalError('部屋の作成に失敗しました')
    }
    setLoading(false)
  }

  const handleJoin = async () => {
    if (!myName.trim()) {
      setLocalError('名前を入力してください')
      return
    }
    if (joinCode.length !== 4) {
      setLocalError('4桁のルームコードを入力してください')
      return
    }
    setLoading(true)
    setLocalError('')
    try {
      await joinRoom(joinCode)
    } catch {
      setLocalError('部屋が見つかりません')
    }
    setLoading(false)
  }

  const displayError = localError || error

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex-1 flex flex-col items-center justify-center p-6 gap-6"
    >
      <div className="text-center">
        <h1 className="text-3xl font-bold bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
          パーティー
        </h1>
        <p className="text-text-muted text-sm mt-1">マルチプレイヤーゲーム</p>
      </div>

      {/* 名前入力 */}
      <div className="w-full max-w-xs">
        <label className="text-sm text-text-muted mb-1 block">あなたの名前</label>
        <input
          type="text"
          value={myName}
          onChange={(e) => setMyName(e.target.value)}
          placeholder="名前を入力"
          maxLength={10}
          className="w-full px-4 py-3 rounded-xl bg-surface border border-white/10 text-text text-center text-lg placeholder:text-text-muted/50 focus:outline-none focus:border-primary"
        />
      </div>

      {mode === 'home' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col gap-3 w-full max-w-xs"
        >
          <Button size="lg" className="w-full flex items-center justify-center gap-2" onClick={() => setMode('create')}>
            <Plus size={20} />
            部屋を作る
          </Button>
          <Button size="lg" variant="secondary" className="w-full flex items-center justify-center gap-2" onClick={() => setMode('join')}>
            <LogIn size={20} />
            部屋に入る
          </Button>
        </motion.div>
      )}

      {mode === 'create' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col gap-3 w-full max-w-xs"
        >
          <Button size="lg" className="w-full flex items-center justify-center gap-2" onClick={handleCreate} disabled={loading}>
            <Users size={20} />
            {loading ? '作成中...' : '部屋を作成'}
          </Button>
          <Button variant="ghost" onClick={() => { setMode('home'); setLocalError('') }}>もどる</Button>
        </motion.div>
      )}

      {mode === 'join' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col gap-3 w-full max-w-xs items-center"
        >
          <label className="text-sm text-text-muted">ルームコード（4桁）</label>
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="XXXX"
            maxLength={4}
            className="w-40 px-4 py-4 rounded-xl bg-surface border border-white/10 text-text text-center text-3xl tracking-[0.5em] font-bold placeholder:text-text-muted/30 focus:outline-none focus:border-primary"
          />
          <Button size="lg" className="w-full flex items-center justify-center gap-2" onClick={handleJoin} disabled={loading}>
            <LogIn size={20} />
            {loading ? '接続中...' : '参加する'}
          </Button>
          <Button variant="ghost" onClick={() => { setMode('home'); setLocalError('') }}>もどる</Button>
        </motion.div>
      )}

      {displayError && (
        <p className="text-danger text-sm">{displayError}</p>
      )}

      <p className="text-text-muted/40 text-xs">&copy; えぐしゅぎ ラボ</p>
    </motion.div>
  )
}
