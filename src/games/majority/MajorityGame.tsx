import { useEffect, useRef, useState, useCallback } from 'react'
import { motion } from 'framer-motion'
import { useRoomStore } from '../../store/roomStore'
import { Button } from '../../components/ui/Button'
import { cn } from '../../utils/cn'
import type { RoomPlayer } from '../../types/room'

// ── お題データ ──────────────────────────────────────────

const QUESTIONS_SOFT = [
  'この中で一番モテそうな人',
  'この中で一番優しい人',
  'この中で一番面白い人',
  'この中で一番頭が良さそうな人',
  'この中で一番料理が上手そうな人',
  'この中で一番朝起きるのが遅い人',
  'この中で一番ゲームが強そうな人',
  'この中で一番歌が上手い人',
  'この中で一番運動神経がいい人',
  'この中で一番おしゃれな人',
  'この中で一番話が長い人',
  'この中で一番真面目な人',
  'この中で一番天然な人',
  'この中で一番甘え上手な人',
  'この中で一番動物に好かれそうな人',
  'この中で一番子供に好かれそうな人',
]

const QUESTIONS_HARD = [
  'この中で一番浮気しそうな人',
  'この中で一番嘘つきな人',
  'この中で一番ケチな人',
  'この中で一番酒癖が悪い人',
  'この中で一番秘密が多そうな人',
  'この中で一番ナルシストな人',
  'この中で無人島に置いていくなら',
  'この中で一番サイコパスっぽい人',
  'この中で一番裏表がありそうな人',
  'この中で一番空気が読めない人',
  'この中で一番めんどくさい人',
  'この中で一番すぐキレそうな人',
  'この中で一番借金しそうな人',
  'この中で一番ヤバい検索履歴を持ってそうな人',
  'この中で一番SNSを監視してそうな人',
  'この中で一番世界征服を企んでそうな人',
]

const ALL_QUESTIONS = [...QUESTIONS_SOFT, ...QUESTIONS_HARD]

// ── ゲーム状態の型定義 ──────────────────────────────────

interface MajorityGameState {
  phase: 'question' | 'voting' | 'result' | 'final'
  currentRound: number
  totalRounds: number
  question: string
  votes: Record<string, string>       // voterId → targetPlayerId
  voteCounts: Record<string, number>  // playerId → 今ラウンドの得票数
  totalVoteCounts: Record<string, number> // 累計得票数
  timeLeft: number
  usedQuestions: string[]             // 使用済みのお題
}

// ── 投票制限時間 ──────────────────────────────────────────

const VOTE_TIME_LIMIT = 15

// ── ユーティリティ ───────────────────────────────────────

/** 配列からランダムに1つ選ぶ（使用済みを除外） */
function pickRandomQuestion(used: string[]): string {
  const available = ALL_QUESTIONS.filter((q) => !used.includes(q))
  // 全問使い切った場合はリセット
  const pool = available.length > 0 ? available : ALL_QUESTIONS
  return pool[Math.floor(Math.random() * pool.length)]
}

/** 初期ゲーム状態を生成 */
function createInitialState(totalRounds: number): MajorityGameState {
  const question = pickRandomQuestion([])
  return {
    phase: 'question',
    currentRound: 1,
    totalRounds,
    question,
    votes: {},
    voteCounts: {},
    totalVoteCounts: {},
    timeLeft: VOTE_TIME_LIMIT,
    usedQuestions: [question],
  }
}

// ── メインコンポーネント ─────────────────────────────────

export function MajorityGame() {
  const { isHost, players, gameState, updateGameState, sendAction, myPeerId } =
    useRoomStore()

  const state = gameState as MajorityGameState | null
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // ホスト: ラウンド数選択（ゲーム開始前のみ）
  const [selectedRounds, setSelectedRounds] = useState<5 | 10>(5)
  // プレイヤー: 選択中の投票先
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null)
  // 自分が投票済みか
  const hasVoted = state?.votes?.[myPeerId] !== undefined

  // ── ホスト側: アクションハンドラ登録 ──────────────────

  const handleAction = useCallback(
    (senderId: string, action: unknown) => {
      const act = action as { type: string; targetId?: string }
      const current = useRoomStore.getState().gameState as MajorityGameState | null
      if (!current) return

      if (act.type === 'vote' && act.targetId && current.phase === 'voting') {
        // 既に投票済みなら無視
        if (current.votes[senderId]) return

        const newVotes = { ...current.votes, [senderId]: act.targetId }
        const newState: MajorityGameState = { ...current, votes: newVotes }

        updateGameState(newState)

        // 全員投票完了ならすぐ結果表示
        const allVoted = players.every((p) => newVotes[p.id])
        if (allVoted) {
          showResult(newState)
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [players],
  )

  useEffect(() => {
    if (isHost) {
      ;(
        window as unknown as {
          __gameActionHandler?: (senderId: string, action: unknown) => void
        }
      ).__gameActionHandler = handleAction
    }
    return () => {
      if (isHost) {
        ;(
          window as unknown as {
            __gameActionHandler?: (senderId: string, action: unknown) => void
          }
        ).__gameActionHandler = undefined
      }
    }
  }, [isHost, handleAction])

  // ── ホスト側: タイマー管理 ────────────────────────────

  useEffect(() => {
    if (!isHost || !state) return

    // 投票フェーズ中のカウントダウン
    if (state.phase === 'voting' && state.timeLeft > 0) {
      timerRef.current = setInterval(() => {
        const current = useRoomStore.getState().gameState as MajorityGameState
        if (current.phase !== 'voting') {
          if (timerRef.current) clearInterval(timerRef.current)
          return
        }
        if (current.timeLeft <= 1) {
          if (timerRef.current) clearInterval(timerRef.current)
          showResult(current)
        } else {
          updateGameState({ ...current, timeLeft: current.timeLeft - 1 })
        }
      }, 1000)
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, state?.phase, state?.currentRound])

  // ── ホスト側: フェーズ遷移 ────────────────────────────

  /** お題表示 → 投票フェーズへ */
  const startVoting = useCallback(() => {
    if (!isHost || !state) return
    updateGameState({ ...state, phase: 'voting', timeLeft: VOTE_TIME_LIMIT })
  }, [isHost, state, updateGameState])

  /** 投票結果を計算して表示 */
  const showResult = useCallback(
    (current: MajorityGameState) => {
      // 得票数を集計
      const voteCounts: Record<string, number> = {}
      players.forEach((p) => {
        voteCounts[p.id] = 0
      })
      Object.values(current.votes).forEach((targetId) => {
        voteCounts[targetId] = (voteCounts[targetId] || 0) + 1
      })

      // 累計得票数を更新
      const totalVoteCounts = { ...current.totalVoteCounts }
      Object.entries(voteCounts).forEach(([id, count]) => {
        totalVoteCounts[id] = (totalVoteCounts[id] || 0) + count
      })

      if (timerRef.current) clearInterval(timerRef.current)
      updateGameState({
        ...current,
        phase: 'result',
        voteCounts,
        totalVoteCounts,
        timeLeft: 0,
      })
    },
    [players, updateGameState],
  )

  /** 次のラウンドへ or 最終結果へ */
  const nextRound = useCallback(() => {
    if (!isHost || !state) return
    if (state.currentRound >= state.totalRounds) {
      // 最終結果表示
      updateGameState({ ...state, phase: 'final' })
    } else {
      // 次のラウンド
      const nextQuestion = pickRandomQuestion(state.usedQuestions)
      updateGameState({
        ...state,
        phase: 'question',
        currentRound: state.currentRound + 1,
        question: nextQuestion,
        votes: {},
        voteCounts: {},
        timeLeft: VOTE_TIME_LIMIT,
        usedQuestions: [...state.usedQuestions, nextQuestion],
      })
      setSelectedTarget(null)
    }
  }, [isHost, state, updateGameState])

  /** ロビーに戻る */
  const backToLobby = useCallback(() => {
    const store = useRoomStore.getState()
    store.setPhase('lobby')
    store.reset()
  }, [])

  // ── ゲスト側: 投票アクション ──────────────────────────

  const submitVote = useCallback(() => {
    if (!selectedTarget) return
    sendAction({ type: 'vote', targetId: selectedTarget })
    // ホストの場合はsendActionが直接handleActionを呼ぶのでローカル状態不要
  }, [selectedTarget, sendAction])

  // ── 投票先リセット（ラウンドが変わったら） ────────────

  useEffect(() => {
    setSelectedTarget(null)
  }, [state?.currentRound])

  // ── ゲーム未開始: ラウンド数選択（ホストのみ） ────────

  if (!state) {
    if (isHost) {
      return (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          className="flex flex-col items-center justify-center gap-8 p-6 flex-1"
        >
          <h2 className="text-2xl font-bold text-text">ラウンド数を選択</h2>
          <div className="flex gap-4">
            {([5, 10] as const).map((n) => (
              <button
                key={n}
                onClick={() => setSelectedRounds(n)}
                className={cn(
                  'w-24 h-24 rounded-2xl text-3xl font-bold transition-all duration-200',
                  selectedRounds === n
                    ? 'bg-primary text-white scale-105 shadow-lg shadow-primary/30'
                    : 'bg-surface text-text-muted border border-white/10 hover:bg-white/10',
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="text-text-muted text-sm">
            {selectedRounds}ラウンドで遊びます
          </p>
          <Button
            size="lg"
            onClick={() => {
              const initial = createInitialState(selectedRounds)
              updateGameState(initial)
            }}
          >
            ゲーム開始
          </Button>
        </motion.div>
      )
    }
    // ゲスト: ホストの開始を待機
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="flex flex-col items-center justify-center gap-4 p-6 flex-1"
      >
        <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-text-muted">ホストがゲームを準備中...</p>
      </motion.div>
    )
  }

  // ── お題表示フェーズ ──────────────────────────────────

  if (state.phase === 'question') {
    return (
      <motion.div
        key={`question-${state.currentRound}`}
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.8 }}
        className="flex flex-col items-center justify-center gap-6 p-6 flex-1"
      >
        {/* ラウンド表示 */}
        <div className="text-text-muted text-sm font-medium">
          Round {state.currentRound} / {state.totalRounds}
        </div>

        {/* お題 */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-surface rounded-3xl p-8 w-full text-center border border-white/10"
        >
          <p className="text-sm text-text-muted mb-2">お題</p>
          <h2 className="text-2xl font-bold text-text leading-relaxed">
            {state.question}
          </h2>
        </motion.div>

        {/* ホスト: 投票開始ボタン */}
        {isHost && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
          >
            <Button size="lg" onClick={startVoting}>
              投票スタート
            </Button>
          </motion.div>
        )}

        {/* ゲスト: 待機メッセージ */}
        {!isHost && (
          <p className="text-text-muted text-sm">投票開始を待っています...</p>
        )}
      </motion.div>
    )
  }

  // ── 投票フェーズ ──────────────────────────────────────

  if (state.phase === 'voting') {
    return (
      <motion.div
        key={`voting-${state.currentRound}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="flex flex-col items-center gap-4 p-6 flex-1"
      >
        {/* タイマー */}
        <TimerDisplay timeLeft={state.timeLeft} />

        {/* お題（小さく表示） */}
        <p className="text-text-muted text-sm text-center">{state.question}</p>

        {/* 投票済み表示 */}
        {hasVoted ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex flex-col items-center gap-3 flex-1 justify-center"
          >
            <div className="text-5xl">&#x2705;</div>
            <p className="text-text font-bold text-lg">投票完了！</p>
            <p className="text-text-muted text-sm">
              他のプレイヤーの投票を待っています...
            </p>
            <VoteProgress
              votedCount={Object.keys(state.votes).length}
              totalCount={players.length}
            />
          </motion.div>
        ) : (
          <>
            {/* プレイヤー選択 */}
            <div className="w-full flex-1 flex flex-col gap-2 overflow-y-auto">
              {players.map((player) => (
                <PlayerVoteButton
                  key={player.id}
                  player={player}
                  isSelected={selectedTarget === player.id}
                  onClick={() => setSelectedTarget(player.id)}
                />
              ))}
            </div>

            {/* 投票ボタン */}
            <Button
              size="lg"
              className="w-full"
              disabled={!selectedTarget}
              onClick={submitVote}
            >
              この人に投票する
            </Button>
          </>
        )}
      </motion.div>
    )
  }

  // ── 結果フェーズ ──────────────────────────────────────

  if (state.phase === 'result') {
    const maxVotes = Math.max(...Object.values(state.voteCounts), 0)
    // 最多得票者（同率含む）
    const topPlayerIds = Object.entries(state.voteCounts)
      .filter(([, count]) => count === maxVotes && maxVotes > 0)
      .map(([id]) => id)

    return (
      <motion.div
        key={`result-${state.currentRound}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="flex flex-col items-center gap-4 p-6 flex-1"
      >
        {/* ラウンド / お題 */}
        <div className="text-text-muted text-sm">
          Round {state.currentRound} / {state.totalRounds}
        </div>
        <p className="text-text font-bold text-center">{state.question}</p>

        {/* 結果バーチャート */}
        <div className="w-full flex-1 flex flex-col gap-3 justify-center">
          {players
            .slice()
            .sort(
              (a, b) =>
                (state.voteCounts[b.id] || 0) - (state.voteCounts[a.id] || 0),
            )
            .map((player, index) => {
              const count = state.voteCounts[player.id] || 0
              const isTop = topPlayerIds.includes(player.id)
              const barWidth =
                maxVotes > 0 ? (count / maxVotes) * 100 : 0

              return (
                <motion.div
                  key={player.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.1 }}
                  className="w-full"
                >
                  <div className="flex items-center gap-3">
                    {/* プレイヤー名 */}
                    <span
                      className={cn(
                        'w-24 text-sm truncate text-right',
                        isTop ? 'text-danger font-bold' : 'text-text',
                      )}
                    >
                      {player.name}
                    </span>
                    {/* バー */}
                    <div className="flex-1 bg-surface rounded-full h-8 overflow-hidden border border-white/5">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${barWidth}%` }}
                        transition={{
                          duration: 0.8,
                          delay: index * 0.1 + 0.2,
                          ease: 'easeOut',
                        }}
                        className={cn(
                          'h-full rounded-full flex items-center justify-end pr-2',
                          isTop ? 'bg-danger' : 'bg-primary',
                        )}
                      />
                    </div>
                    {/* 票数 */}
                    <motion.span
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: index * 0.1 + 0.6 }}
                      className={cn(
                        'w-8 text-center font-bold',
                        isTop ? 'text-danger' : 'text-text-muted',
                      )}
                    >
                      {count}
                    </motion.span>
                  </div>
                </motion.div>
              )
            })}
        </div>

        {/* 最多得票者ハイライト */}
        {topPlayerIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.8 }}
            className="text-center"
          >
            <p className="text-danger font-bold text-lg">
              {topPlayerIds.map((id) => getPlayerName(players, id)).join(' & ')}
              {' '}が最多得票！
            </p>
          </motion.div>
        )}

        {/* ホスト: 次へボタン */}
        {isHost && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.2 }}
          >
            <Button size="lg" onClick={nextRound}>
              {state.currentRound >= state.totalRounds
                ? '最終結果を見る'
                : '次のラウンドへ'}
            </Button>
          </motion.div>
        )}
      </motion.div>
    )
  }

  // ── 最終結果フェーズ ──────────────────────────────────

  if (state.phase === 'final') {
    // ランキング生成（累計得票数の降順）
    const ranking = players
      .slice()
      .sort(
        (a, b) =>
          (state.totalVoteCounts[b.id] || 0) -
          (state.totalVoteCounts[a.id] || 0),
      )

    return (
      <motion.div
        key="final"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="flex flex-col items-center gap-6 p-6 flex-1"
      >
        <motion.h2
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-2xl font-bold text-text"
        >
          最終結果
        </motion.h2>

        <div className="w-full flex flex-col gap-3 flex-1 justify-center">
          {ranking.map((player, index) => {
            const count = state.totalVoteCounts[player.id] || 0
            const isFirst = index === 0

            return (
              <motion.div
                key={player.id}
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.15 }}
                className={cn(
                  'flex items-center gap-4 p-4 rounded-2xl border',
                  isFirst
                    ? 'bg-accent/10 border-accent/30'
                    : 'bg-surface border-white/5',
                )}
              >
                {/* 順位 */}
                <RankBadge rank={index + 1} />

                {/* プレイヤー名 */}
                <span
                  className={cn(
                    'flex-1 font-bold text-lg truncate',
                    isFirst ? 'text-accent' : 'text-text',
                  )}
                >
                  {player.name}
                </span>

                {/* 累計得票数 */}
                <span
                  className={cn(
                    'text-lg font-bold',
                    isFirst ? 'text-accent' : 'text-text-muted',
                  )}
                >
                  {count}票
                </span>
              </motion.div>
            )
          })}
        </div>

        {/* ホスト: ロビーに戻るボタン */}
        {isHost && (
          <Button size="lg" variant="secondary" onClick={backToLobby}>
            ロビーに戻る
          </Button>
        )}
      </motion.div>
    )
  }

  return null
}

// ── サブコンポーネント ───────────────────────────────────

/** タイマー表示 */
function TimerDisplay({ timeLeft }: { timeLeft: number }) {
  const isUrgent = timeLeft <= 5
  return (
    <motion.div
      key={timeLeft}
      initial={{ scale: 1.3 }}
      animate={{ scale: 1 }}
      className={cn(
        'text-4xl font-bold tabular-nums',
        isUrgent ? 'text-danger' : 'text-text',
      )}
    >
      {timeLeft}
    </motion.div>
  )
}

/** 投票進捗 */
function VoteProgress({
  votedCount,
  totalCount,
}: {
  votedCount: number
  totalCount: number
}) {
  return (
    <div className="flex items-center gap-2 text-text-muted text-sm">
      <span>
        {votedCount} / {totalCount} 人が投票済み
      </span>
    </div>
  )
}

/** プレイヤー投票ボタン */
function PlayerVoteButton({
  player,
  isSelected,
  onClick,
}: {
  player: RoomPlayer
  isSelected: boolean
  onClick: () => void
}) {
  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      onClick={onClick}
      className={cn(
        'w-full p-4 rounded-2xl text-left font-bold text-lg transition-all duration-150 border',
        isSelected
          ? 'bg-primary/20 border-primary text-primary'
          : 'bg-surface border-white/10 text-text hover:bg-white/5',
      )}
    >
      {player.name}
    </motion.button>
  )
}

/** ランキングバッジ */
function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <motion.span
        initial={{ rotate: -30, scale: 0 }}
        animate={{ rotate: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 300 }}
        className="text-3xl"
      >
        &#x1F451;
      </motion.span>
    )
  }
  return (
    <span className="w-9 h-9 flex items-center justify-center rounded-full bg-white/10 text-text-muted font-bold text-sm">
      {rank}
    </span>
  )
}

// ── ヘルパー ─────────────────────────────────────────────

/** プレイヤーIDから名前を取得 */
function getPlayerName(players: RoomPlayer[], id: string): string {
  return players.find((p) => p.id === id)?.name ?? '???'
}
