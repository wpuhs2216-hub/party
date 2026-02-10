import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useRoomStore } from '../../store/roomStore.ts'
import { Button } from '../../components/ui/Button.tsx'
import { cn } from '../../utils/cn.ts'

// ---- 型定義 ----

interface WerewolfGameState {
  phase: 'role-reveal' | 'discussion' | 'voting' | 'execution' | 'result'
  /** playerId → 役職（全員分を保持、表示制御はクライアント側） */
  roles: Record<string, 'wolf' | 'villager'>
  /** 生存中のplayerIdリスト */
  alivePlayers: string[]
  /** voterId → targetPlayerId */
  votes: Record<string, string>
  /** 処刑されたプレイヤー情報 */
  executedPlayer: { id: string; name: string; role: string } | null
  /** 勝利チーム */
  winner: 'wolf' | 'villager' | null
  /** 議論時間（秒） */
  discussionTime: number
  /** タイマー残り秒数 */
  timeLeft: number
  /** 現在のラウンド */
  round: number
}

/** ゲストからホストへ送るアクション */
interface VoteAction {
  type: 'vote'
  targetId: string
}

/** 議論時間の選択肢（秒） */
const DISCUSSION_TIME_OPTIONS = [60, 120, 180, 240, 300]
/** 投票制限時間（秒） */
const VOTING_TIME = 15

// ---- ユーティリティ関数 ----

/** プレイヤー数に応じた人狼の数を返す */
function getWolfCount(playerCount: number): number {
  if (playerCount <= 5) return 1
  if (playerCount <= 8) return 2
  return 3
}

/** 配列をシャッフルする（Fisher-Yates） */
function shuffle<T>(array: T[]): T[] {
  const arr = [...array]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** プレイヤーIDから名前を取得 */
function getPlayerName(
  playerId: string,
  players: { id: string; name: string }[]
): string {
  return players.find((p) => p.id === playerId)?.name ?? '???'
}

/** 秒数を mm:ss 形式にフォーマット */
function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

// ---- メインコンポーネント ----

export function WerewolfGame() {
  const { players, isHost, myPeerId, gameState, updateGameState, sendAction } =
    useRoomStore()

  const state = gameState as WerewolfGameState | null

  // 議論時間設定（ゲーム開始前）
  const [discussionTime, setDiscussionTime] = useState(180)
  // 役職カードをめくったか
  const [cardFlipped, setCardFlipped] = useState(false)

  // タイマー用ref
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  /** タイマーをクリア */
  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  /** 投票を集計して処刑を実行 */
  const resolveVotes = useCallback(
    (currentState: WerewolfGameState) => {
      const allPlayers = useRoomStore.getState().players

      // 未投票者はランダムに投票先を決定
      const finalVotes = { ...currentState.votes }
      for (const id of currentState.alivePlayers) {
        if (!finalVotes[id]) {
          const targets = currentState.alivePlayers.filter((t) => t !== id)
          finalVotes[id] =
            targets[Math.floor(Math.random() * targets.length)]
        }
      }

      // 得票数を集計
      const tally: Record<string, number> = {}
      for (const targetId of Object.values(finalVotes)) {
        tally[targetId] = (tally[targetId] || 0) + 1
      }

      // 最多得票者を取得（同票の場合はランダム）
      const maxVotes = Math.max(...Object.values(tally))
      const topCandidates = Object.keys(tally).filter(
        (id) => tally[id] === maxVotes
      )
      const executedId =
        topCandidates[Math.floor(Math.random() * topCandidates.length)]

      const executedPlayer = {
        id: executedId,
        name: getPlayerName(executedId, allPlayers),
        role: currentState.roles[executedId],
      }

      // 生存者リストから除外
      const alivePlayers = currentState.alivePlayers.filter(
        (id) => id !== executedId
      )

      // 勝敗判定
      const aliveWolves = alivePlayers.filter(
        (id) => currentState.roles[id] === 'wolf'
      )
      const aliveVillagers = alivePlayers.filter(
        (id) => currentState.roles[id] === 'villager'
      )

      let winner: 'wolf' | 'villager' | null = null
      if (aliveWolves.length === 0) {
        winner = 'villager'
      } else if (aliveWolves.length >= aliveVillagers.length) {
        winner = 'wolf'
      }

      const newState: WerewolfGameState = {
        ...currentState,
        phase: 'execution',
        votes: finalVotes,
        alivePlayers,
        executedPlayer,
        winner,
      }
      updateGameState(newState)
    },
    [updateGameState]
  )

  // ---- ホスト側: アクションハンドラ登録 ----
  useEffect(() => {
    if (!isHost) return

    const handleAction = (senderId: string, action: unknown) => {
      const act = action as VoteAction
      if (act.type === 'vote') {
        const currentState = useRoomStore.getState()
          .gameState as WerewolfGameState | null
        if (!currentState || currentState.phase !== 'voting') return

        // 既に投票済みの場合は無視
        if (currentState.votes[senderId]) return

        const newVotes = {
          ...currentState.votes,
          [senderId]: act.targetId,
        }
        const newState: WerewolfGameState = {
          ...currentState,
          votes: newVotes,
        }
        updateGameState(newState)

        // 全生存者が投票完了したか判定
        const aliveVoters = currentState.alivePlayers.filter(
          (id) => newVotes[id]
        )
        if (aliveVoters.length === currentState.alivePlayers.length) {
          // 投票集計へ
          resolveVotes(newState)
        }
      }
    }

    ;(
      window as unknown as {
        __gameActionHandler?: (
          senderId: string,
          action: unknown
        ) => void
      }
    ).__gameActionHandler = handleAction

    return () => {
      ;(
        window as unknown as {
          __gameActionHandler?: (
            senderId: string,
            action: unknown
          ) => void
        }
      ).__gameActionHandler = undefined
    }
  }, [isHost, updateGameState, resolveVotes])

  // ---- ホスト側: 議論・投票タイマー ----
  useEffect(() => {
    if (!isHost || !state) return

    // 議論フェーズのタイマー
    if (state.phase === 'discussion' && state.timeLeft > 0) {
      clearTimer()
      timerRef.current = setInterval(() => {
        const current = useRoomStore.getState()
          .gameState as WerewolfGameState
        if (current.timeLeft <= 1) {
          // 議論時間終了 → 投票フェーズへ
          clearTimer()
          const newState: WerewolfGameState = {
            ...current,
            phase: 'voting',
            votes: {},
            timeLeft: VOTING_TIME,
          }
          updateGameState(newState)
        } else {
          updateGameState({ ...current, timeLeft: current.timeLeft - 1 })
        }
      }, 1000)
    }

    // 投票フェーズのタイマー
    if (state.phase === 'voting' && state.timeLeft > 0) {
      clearTimer()
      timerRef.current = setInterval(() => {
        const current = useRoomStore.getState()
          .gameState as WerewolfGameState
        if (current.timeLeft <= 1) {
          // 投票時間終了 → 未投票者はランダム投票
          clearTimer()
          resolveVotes(current)
        } else {
          updateGameState({ ...current, timeLeft: current.timeLeft - 1 })
        }
      }, 1000)
    }

    return clearTimer
  }, [isHost, state, clearTimer, updateGameState, resolveVotes])

  // ---- ホスト側: ゲームロジック ----

  /** ゲーム開始: 役職配布 */
  const startGame = useCallback(() => {
    if (!isHost) return
    const playerIds = players.map((p) => p.id)
    const wolfCount = getWolfCount(playerIds.length)
    const shuffled = shuffle(playerIds)

    const roles: Record<string, 'wolf' | 'villager'> = {}
    shuffled.forEach((id, i) => {
      roles[id] = i < wolfCount ? 'wolf' : 'villager'
    })

    const initialState: WerewolfGameState = {
      phase: 'role-reveal',
      roles,
      alivePlayers: [...playerIds],
      votes: {},
      executedPlayer: null,
      winner: null,
      discussionTime,
      timeLeft: discussionTime,
      round: 1,
    }
    updateGameState(initialState)
  }, [isHost, players, discussionTime, updateGameState])

  /** 議論フェーズへ移行 */
  const startDiscussion = useCallback(() => {
    if (!isHost || !state) return
    setCardFlipped(false)
    const newState: WerewolfGameState = {
      ...state,
      phase: 'discussion',
      timeLeft: state.discussionTime,
      votes: {},
      executedPlayer: null,
    }
    updateGameState(newState)
  }, [isHost, state, updateGameState])

  /** 処刑結果後: 次のラウンドまたは結果画面へ */
  const proceedAfterExecution = useCallback(() => {
    if (!isHost || !state) return
    if (state.winner) {
      // ゲーム終了
      updateGameState({ ...state, phase: 'result' })
    } else {
      // 次のラウンドの議論へ
      const newState: WerewolfGameState = {
        ...state,
        phase: 'discussion',
        timeLeft: state.discussionTime,
        votes: {},
        executedPlayer: null,
        round: state.round + 1,
      }
      updateGameState(newState)
    }
  }, [isHost, state, updateGameState])

  /** 投票送信 */
  const castVote = useCallback(
    (targetId: string) => {
      sendAction({ type: 'vote', targetId } satisfies VoteAction)
    },
    [sendAction]
  )

  // ---- ゲーム未開始: 設定画面 ----
  if (!state) {
    return (
      <div className="flex flex-col items-center gap-6 p-6">
        <h2 className="text-2xl font-bold">人狼ライト</h2>
        <p className="text-text-muted text-center">
          飲み会向けの簡易人狼。役職は「人狼」と「市民」のみ。
        </p>

        {/* プレイヤー情報 */}
        <div className="w-full max-w-sm bg-surface rounded-2xl p-4">
          <p className="text-text-muted text-sm mb-2">
            参加者（{players.length}人）
          </p>
          <div className="flex flex-wrap gap-2">
            {players.map((p) => (
              <span
                key={p.id}
                className="bg-white/10 px-3 py-1 rounded-full text-sm"
              >
                {p.name}
                {p.isHost && ' (Host)'}
              </span>
            ))}
          </div>
          <p className="text-text-muted text-xs mt-3">
            人狼: {getWolfCount(players.length)}人 / 市民:{' '}
            {players.length - getWolfCount(players.length)}人
          </p>
        </div>

        {/* ホストのみ: 設定と開始ボタン */}
        {isHost ? (
          <>
            <div className="w-full max-w-sm">
              <label className="text-text-muted text-sm block mb-2">
                議論時間
              </label>
              <div className="flex gap-2 flex-wrap">
                {DISCUSSION_TIME_OPTIONS.map((t) => (
                  <button
                    key={t}
                    onClick={() => setDiscussionTime(t)}
                    className={cn(
                      'px-4 py-2 rounded-xl text-sm font-medium transition-all',
                      discussionTime === t
                        ? 'bg-primary text-white'
                        : 'bg-surface text-text-muted hover:bg-white/10'
                    )}
                  >
                    {formatTime(t)}
                  </button>
                ))}
              </div>
            </div>
            <Button
              size="lg"
              onClick={startGame}
              disabled={players.length < 4}
            >
              {players.length < 4
                ? `あと${4 - players.length}人必要`
                : 'ゲーム開始'}
            </Button>
          </>
        ) : (
          <p className="text-text-muted">ホストの開始を待っています...</p>
        )}
      </div>
    )
  }

  // ---- 各フェーズの描画 ----

  return (
    <div className="flex flex-col items-center min-h-full p-4">
      <AnimatePresence mode="wait">
        {state.phase === 'role-reveal' && (
          <RoleRevealPhase
            key="role-reveal"
            state={state}
            myPeerId={myPeerId}
            players={players}
            cardFlipped={cardFlipped}
            onFlip={() => setCardFlipped(true)}
            isHost={isHost}
            onProceed={startDiscussion}
          />
        )}
        {state.phase === 'discussion' && (
          <DiscussionPhase
            key="discussion"
            state={state}
            players={players}
            myPeerId={myPeerId}
          />
        )}
        {state.phase === 'voting' && (
          <VotingPhase
            key="voting"
            state={state}
            players={players}
            myPeerId={myPeerId}
            onVote={castVote}
          />
        )}
        {state.phase === 'execution' && (
          <ExecutionPhase
            key="execution"
            state={state}
            isHost={isHost}
            onProceed={proceedAfterExecution}
          />
        )}
        {state.phase === 'result' && (
          <ResultPhase key="result" state={state} players={players} />
        )}
      </AnimatePresence>
    </div>
  )
}

// ---- 役職確認フェーズ ----

function RoleRevealPhase({
  state,
  myPeerId,
  players,
  cardFlipped,
  onFlip,
  isHost,
  onProceed,
}: {
  state: WerewolfGameState
  myPeerId: string
  players: { id: string; name: string }[]
  cardFlipped: boolean
  onFlip: () => void
  isHost: boolean
  onProceed: () => void
}) {
  const myRole = state.roles[myPeerId]
  const isWolf = myRole === 'wolf'

  // 人狼の仲間を取得
  const fellowWolves = isWolf
    ? Object.entries(state.roles)
        .filter(([id, role]) => role === 'wolf' && id !== myPeerId)
        .map(([id]) => getPlayerName(id, players))
    : []

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex flex-col items-center gap-6 w-full max-w-sm pt-8"
    >
      <p className="text-text-muted text-sm">
        ラウンド {state.round} - 役職確認
      </p>
      <p className="text-text-muted text-sm">
        カードをタップして自分の役職を確認してください
      </p>

      {/* カードフリップ */}
      <div
        className="relative w-56 h-80 cursor-pointer"
        style={{ perspective: '800px' }}
        onClick={onFlip}
      >
        <motion.div
          className="absolute inset-0"
          style={{ transformStyle: 'preserve-3d' }}
          animate={{ rotateY: cardFlipped ? 180 : 0 }}
          transition={{ duration: 0.6, ease: 'easeInOut' }}
        >
          {/* 裏面 */}
          <div
            className="absolute inset-0 rounded-2xl bg-surface border-2 border-white/20 flex items-center justify-center"
            style={{ backfaceVisibility: 'hidden' }}
          >
            <div className="text-center">
              <span className="text-6xl">🎭</span>
              <p className="text-text-muted mt-4 text-sm">タップで確認</p>
            </div>
          </div>

          {/* 表面 */}
          <div
            className={cn(
              'absolute inset-0 rounded-2xl flex flex-col items-center justify-center gap-4 border-2',
              isWolf
                ? 'bg-danger/20 border-danger'
                : 'bg-primary/20 border-primary'
            )}
            style={{
              backfaceVisibility: 'hidden',
              transform: 'rotateY(180deg)',
            }}
          >
            <span className="text-7xl">{isWolf ? '🐺' : '👤'}</span>
            <p
              className={cn(
                'text-3xl font-bold',
                isWolf ? 'text-danger' : 'text-primary'
              )}
            >
              {isWolf ? '人狼' : '市民'}
            </p>
            {isWolf && fellowWolves.length > 0 && (
              <div className="mt-2 text-center">
                <p className="text-text-muted text-xs">仲間の人狼</p>
                <p className="text-danger text-sm font-medium">
                  {fellowWolves.join(', ')}
                </p>
              </div>
            )}
          </div>
        </motion.div>
      </div>

      {/* ホストのみ: 議論開始ボタン */}
      {isHost && (
        <Button size="lg" onClick={onProceed} className="mt-4">
          議論を開始する
        </Button>
      )}
      {!isHost && (
        <p className="text-text-muted text-sm mt-4">
          全員が確認したらホストが議論を開始します
        </p>
      )}
    </motion.div>
  )
}

// ---- 議論フェーズ ----

function DiscussionPhase({
  state,
  players,
  myPeerId,
}: {
  state: WerewolfGameState
  players: { id: string; name: string }[]
  myPeerId: string
}) {
  const isAlive = state.alivePlayers.includes(myPeerId)

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex flex-col items-center gap-6 w-full max-w-sm pt-4"
    >
      <p className="text-text-muted text-sm">
        ラウンド {state.round} - 議論中
      </p>

      {/* タイマー */}
      <motion.div
        className={cn(
          'text-7xl font-bold tabular-nums',
          state.timeLeft <= 10 ? 'text-danger' : 'text-text'
        )}
        animate={state.timeLeft <= 10 ? { scale: [1, 1.05, 1] } : {}}
        transition={{ repeat: Infinity, duration: 1 }}
      >
        {formatTime(state.timeLeft)}
      </motion.div>

      <p className="text-text-muted text-sm">
        口頭で議論してください。誰が人狼か見極めましょう。
      </p>

      {!isAlive && (
        <div className="bg-surface rounded-xl px-4 py-2 text-text-muted text-sm">
          あなたは脱落しています（観戦中）
        </div>
      )}

      {/* 生存者一覧 */}
      <div className="w-full bg-surface rounded-2xl p-4">
        <p className="text-text-muted text-xs mb-3">
          生存者 ({state.alivePlayers.length}人)
        </p>
        <div className="flex flex-col gap-2">
          {players.map((p) => {
            const alive = state.alivePlayers.includes(p.id)
            const isMe = p.id === myPeerId
            return (
              <div
                key={p.id}
                className={cn(
                  'flex items-center gap-3 px-3 py-2 rounded-xl',
                  alive ? 'bg-white/5' : 'bg-white/2 opacity-40'
                )}
              >
                <span className="text-lg">{alive ? '🙂' : '💀'}</span>
                <span
                  className={cn(
                    'text-sm',
                    alive ? 'text-text' : 'text-text-muted line-through',
                    isMe && 'font-bold'
                  )}
                >
                  {p.name}
                  {isMe && ' (自分)'}
                </span>
                {!alive && (
                  <span className="text-xs text-text-muted ml-auto">
                    脱落
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </motion.div>
  )
}

// ---- 投票フェーズ ----

function VotingPhase({
  state,
  players,
  myPeerId,
  onVote,
}: {
  state: WerewolfGameState
  players: { id: string; name: string }[]
  myPeerId: string
  onVote: (targetId: string) => void
}) {
  const isAlive = state.alivePlayers.includes(myPeerId)
  const hasVoted = !!state.votes[myPeerId]

  // 投票対象: 自分以外の生存者
  const targets = players.filter(
    (p) => state.alivePlayers.includes(p.id) && p.id !== myPeerId
  )

  // 投票済みの人数
  const votedCount = state.alivePlayers.filter(
    (id) => state.votes[id]
  ).length

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex flex-col items-center gap-5 w-full max-w-sm pt-4"
    >
      <p className="text-text-muted text-sm">
        ラウンド {state.round} - 投票
      </p>

      {/* タイマー */}
      <motion.div
        className={cn(
          'text-5xl font-bold tabular-nums',
          state.timeLeft <= 5 ? 'text-danger' : 'text-accent'
        )}
        animate={state.timeLeft <= 5 ? { scale: [1, 1.08, 1] } : {}}
        transition={{ repeat: Infinity, duration: 0.8 }}
      >
        {state.timeLeft}秒
      </motion.div>

      <p className="text-sm text-text-muted">
        投票済み: {votedCount} / {state.alivePlayers.length}
      </p>

      {/* 投票ボタン or 投票済み表示 */}
      {isAlive && !hasVoted ? (
        <div className="w-full flex flex-col gap-3">
          <p className="text-sm font-medium text-center">
            人狼だと思う人を選んでください
          </p>
          {targets.map((p) => (
            <motion.button
              key={p.id}
              whileTap={{ scale: 0.95 }}
              onClick={() => onVote(p.id)}
              className="w-full bg-surface hover:bg-white/10 border border-white/10 rounded-xl px-4 py-3 text-left transition-colors"
            >
              <span className="text-base">{p.name}</span>
            </motion.button>
          ))}
        </div>
      ) : isAlive && hasVoted ? (
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="bg-success/20 border border-success rounded-xl px-6 py-4 text-center"
        >
          <span className="text-2xl">✓</span>
          <p className="text-success font-medium mt-1">投票完了</p>
          <p className="text-text-muted text-sm mt-1">
            他のプレイヤーの投票を待っています...
          </p>
        </motion.div>
      ) : (
        <div className="bg-surface rounded-xl px-4 py-2 text-text-muted text-sm">
          あなたは脱落しています（観戦中）
        </div>
      )}

      {/* 投票状況 */}
      <div className="w-full bg-surface rounded-2xl p-4 mt-2">
        <p className="text-text-muted text-xs mb-2">投票状況</p>
        <div className="flex flex-wrap gap-2">
          {state.alivePlayers.map((id) => {
            const name = getPlayerName(id, players)
            const voted = !!state.votes[id]
            return (
              <span
                key={id}
                className={cn(
                  'px-3 py-1 rounded-full text-sm',
                  voted
                    ? 'bg-success/20 text-success'
                    : 'bg-white/5 text-text-muted'
                )}
              >
                {name} {voted && '✓'}
              </span>
            )
          })}
        </div>
      </div>
    </motion.div>
  )
}

// ---- 処刑フェーズ ----

function ExecutionPhase({
  state,
  isHost,
  onProceed,
}: {
  state: WerewolfGameState
  isHost: boolean
  onProceed: () => void
}) {
  const executed = state.executedPlayer

  // 処刑者のIDをキーにして、表示タイミングを制御
  const executedId = executed?.id ?? ''
  const showRole = useDelayedReveal(executedId, 1500)

  if (!executed) return null

  const isWolf = executed.role === 'wolf'

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex flex-col items-center gap-6 w-full max-w-sm pt-12"
    >
      <p className="text-text-muted text-sm">
        ラウンド {state.round} - 処刑
      </p>

      {/* 処刑者の名前 */}
      <motion.div
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', bounce: 0.4 }}
        className="text-center"
      >
        <p className="text-text-muted text-sm mb-2">処刑されたのは...</p>
        <p className="text-4xl font-bold">{executed.name}</p>
      </motion.div>

      {/* 役職公開（フリップ演出） */}
      <div className="relative w-48 h-28" style={{ perspective: '600px' }}>
        <motion.div
          className="absolute inset-0"
          style={{ transformStyle: 'preserve-3d' }}
          animate={{ rotateY: showRole ? 180 : 0 }}
          transition={{ duration: 0.5, ease: 'easeInOut' }}
        >
          {/* 裏面: ??? */}
          <div
            className="absolute inset-0 rounded-xl bg-surface border border-white/20 flex items-center justify-center"
            style={{ backfaceVisibility: 'hidden' }}
          >
            <span className="text-3xl text-text-muted">???</span>
          </div>

          {/* 表面: 役職 */}
          <div
            className={cn(
              'absolute inset-0 rounded-xl flex flex-col items-center justify-center border-2',
              isWolf
                ? 'bg-danger/20 border-danger'
                : 'bg-primary/20 border-primary'
            )}
            style={{
              backfaceVisibility: 'hidden',
              transform: 'rotateY(180deg)',
            }}
          >
            <span className="text-4xl">{isWolf ? '🐺' : '👤'}</span>
            <p
              className={cn(
                'text-xl font-bold mt-1',
                isWolf ? 'text-danger' : 'text-primary'
              )}
            >
              {isWolf ? '人狼' : '市民'}
            </p>
          </div>
        </motion.div>
      </div>

      {/* 結果メッセージ */}
      <AnimatePresence>
        {showRole && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            {state.winner ? (
              <p className="text-lg font-medium">
                {state.winner === 'villager'
                  ? '人狼を全員処刑しました！'
                  : '人狼の数が市民以上になりました...'}
              </p>
            ) : (
              <p className="text-text-muted text-sm">
                ゲームは続きます。次の議論に備えましょう。
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ホストのみ: 次へボタン */}
      {isHost && showRole && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
        >
          <Button size="lg" onClick={onProceed}>
            {state.winner ? '結果を見る' : '次の議論へ'}
          </Button>
        </motion.div>
      )}
    </motion.div>
  )
}

/** 遅延表示フック: キーが変わってからdelayMs後にtrueを返す */
function useDelayedReveal(key: string, delayMs: number): boolean {
  const [revealed, setRevealed] = useState(false)

  // keyが変わったらリセット
  const prevKeyRef = useRef(key)
  const initialRevealed = useMemo(() => {
    if (prevKeyRef.current !== key) {
      prevKeyRef.current = key
      return false
    }
    return revealed
    // revealedは初回計算後は追跡しない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (initialRevealed !== revealed) {
    setRevealed(initialRevealed)
  }

  useEffect(() => {
    const timeout = setTimeout(() => setRevealed(true), delayMs)
    return () => clearTimeout(timeout)
  }, [key, delayMs])

  return revealed
}

// ---- 結果フェーズ ----

function ResultPhase({
  state,
  players,
}: {
  state: WerewolfGameState
  players: { id: string; name: string }[]
}) {
  const { reset } = useRoomStore()
  const isWolfWin = state.winner === 'wolf'

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex flex-col items-center gap-6 w-full max-w-sm pt-8"
    >
      {/* 勝者バナー */}
      <motion.div
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', bounce: 0.4, delay: 0.2 }}
        className={cn(
          'w-full rounded-2xl p-6 text-center border-2',
          isWolfWin
            ? 'bg-danger/20 border-danger'
            : 'bg-primary/20 border-primary'
        )}
      >
        <span className="text-6xl">{isWolfWin ? '🐺' : '🎉'}</span>
        <p
          className={cn(
            'text-3xl font-bold mt-3',
            isWolfWin ? 'text-danger' : 'text-primary'
          )}
        >
          {isWolfWin ? '人狼の勝利！' : '市民の勝利！'}
        </p>
        <p className="text-text-muted text-sm mt-2">
          {isWolfWin
            ? '人狼が市民を騙し切りました'
            : '市民が人狼を見事に見抜きました'}
        </p>
      </motion.div>

      {/* 全員の役職一覧 */}
      <div className="w-full bg-surface rounded-2xl p-4">
        <p className="text-text-muted text-xs mb-3">全員の役職</p>
        <div className="flex flex-col gap-2">
          {players.map((p, index) => {
            const role = state.roles[p.id]
            const isWolf = role === 'wolf'
            const alive = state.alivePlayers.includes(p.id)
            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.3 + index * 0.1 }}
                className={cn(
                  'flex items-center justify-between px-3 py-2 rounded-xl',
                  alive ? 'bg-white/5' : 'bg-white/2 opacity-60'
                )}
              >
                <div className="flex items-center gap-3">
                  <span className="text-lg">{isWolf ? '🐺' : '👤'}</span>
                  <span
                    className={cn(
                      'text-sm',
                      !alive && 'line-through text-text-muted'
                    )}
                  >
                    {p.name}
                  </span>
                </div>
                <span
                  className={cn(
                    'text-sm font-medium px-2 py-0.5 rounded-lg',
                    isWolf
                      ? 'bg-danger/20 text-danger'
                      : 'bg-primary/20 text-primary'
                  )}
                >
                  {isWolf ? '人狼' : '市民'}
                </span>
              </motion.div>
            )
          })}
        </div>
      </div>

      {/* ラウンド数 */}
      <p className="text-text-muted text-sm">
        {state.round}ラウンドで決着
      </p>

      {/* ロビーに戻る */}
      <Button size="lg" variant="secondary" onClick={reset}>
        ロビーに戻る
      </Button>
    </motion.div>
  )
}
