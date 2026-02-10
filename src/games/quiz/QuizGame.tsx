import { useEffect, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useRoomStore } from '../../store/roomStore'
import { Button } from '../../components/ui/Button'
import { cn } from '../../utils/cn'

// ---------------------------------------------------------------------------
// クイズデータ（25問）
// ---------------------------------------------------------------------------
interface QuizQuestion {
  question: string
  answer: string
}

const QUIZ_DATA: QuizQuestion[] = [
  { question: '日本で一番高い山は？', answer: '富士山' },
  { question: '太陽系で一番大きい惑星は？', answer: '木星' },
  { question: '元素記号Feは何？', answer: '鉄' },
  { question: '日本の初代総理大臣は？', answer: '伊藤博文' },
  { question: '1年は何日？', answer: '365日' },
  { question: '世界で一番大きい大陸は？', answer: 'ユーラシア大陸' },
  { question: '人間の体で最も硬い組織は？', answer: 'エナメル質' },
  { question: '「吾輩は猫である」の作者は？', answer: '夏目漱石' },
  { question: '光の三原色は赤・緑とあと一つは？', answer: '青' },
  { question: '日本の国花は？', answer: '桜' },
  { question: '地球から最も近い恒星は？', answer: '太陽' },
  { question: '水の化学式は？', answer: 'H2O' },
  { question: 'ピアノの鍵盤は全部で何鍵？', answer: '88鍵' },
  { question: '日本で一番長い川は？', answer: '信濃川' },
  { question: '世界で一番人口が多い国は？', answer: 'インド' },
  { question: '「枕草子」の作者は？', answer: '清少納言' },
  { question: 'ダイヤモンドの原料となる元素は？', answer: '炭素' },
  { question: '日本の都道府県で面積が一番大きいのは？', answer: '北海道' },
  { question: '1オクターブは何音？', answer: '8音' },
  { question: '「走れメロス」の作者は？', answer: '太宰治' },
  { question: '地球の衛星の名前は？', answer: '月' },
  { question: 'サッカーの1チームは何人？', answer: '11人' },
  { question: '日本の通貨単位は？', answer: '円' },
  { question: '三角形の内角の和は何度？', answer: '180度' },
  { question: '世界で一番高い山は？', answer: 'エベレスト' },
]

/** 出題数 */
const TOTAL_QUESTIONS = 10

// ---------------------------------------------------------------------------
// ゲーム状態の型定義
// ---------------------------------------------------------------------------
interface QuizGameState {
  /** 現在のフェーズ */
  phase: 'waiting' | 'question' | 'buzzing' | 'judging' | 'result'
  /** 現在の問題番号（0始まり） */
  currentQuestion: number
  /** 問題文 */
  question: string
  /** 正解 */
  answer: string
  /** 早押しで回答権を得たプレイヤーID */
  buzzedPlayerId: string | null
  /** プレイヤーごとのスコア */
  scores: Record<string, number>
  /** 今回の問題で既にバズって不正解だったプレイヤーID一覧 */
  failedPlayerIds: string[]
  /** シャッフル済み問題インデックス配列 */
  questionOrder: number[]
}

/** ゲストからホストへ送るアクション */
type QuizAction =
  | { type: 'buzz' }
  | { type: 'judge'; correct: boolean }

// ---------------------------------------------------------------------------
// ユーティリティ
// ---------------------------------------------------------------------------

/** 配列をシャッフルして返す（Fisher-Yates） */
function shuffleArray<T>(arr: T[]): T[] {
  const result = [...arr]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/** 初期ゲーム状態を生成 */
function createInitialState(players: { id: string }[]): QuizGameState {
  const questionOrder = shuffleArray(
    Array.from({ length: QUIZ_DATA.length }, (_, i) => i)
  ).slice(0, TOTAL_QUESTIONS)

  const scores: Record<string, number> = {}
  players.forEach((p) => {
    scores[p.id] = 0
  })

  return {
    phase: 'waiting',
    currentQuestion: 0,
    question: '',
    answer: '',
    buzzedPlayerId: null,
    scores,
    failedPlayerIds: [],
    questionOrder,
  }
}

// ---------------------------------------------------------------------------
// メインコンポーネント
// ---------------------------------------------------------------------------
export function QuizGame() {
  const { isHost, players, gameState, updateGameState, sendAction, myPeerId } =
    useRoomStore()

  const state = gameState as QuizGameState | null

  // -----------------------------------------------------------------------
  // 初期化（ホストのみ）
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (!isHost) return
    if (state?.phase) return // 既に初期化済み

    const initial = createInitialState(players)
    updateGameState(initial)
  }, [isHost, state, players, updateGameState])

  // -----------------------------------------------------------------------
  // ホスト側アクションハンドラ
  // -----------------------------------------------------------------------
  const handleAction = useCallback(
    (senderId: string, action: unknown) => {
      const act = action as QuizAction
      const current = useRoomStore.getState().gameState as QuizGameState | null
      if (!current) return

      switch (act.type) {
        // 早押し
        case 'buzz': {
          if (current.phase !== 'question') return
          // 既に不正解のプレイヤーは無視
          if (current.failedPlayerIds.includes(senderId)) return

          updateGameState({
            ...current,
            phase: 'buzzing',
            buzzedPlayerId: senderId,
          })
          break
        }

        // ホスト自身による判定（ホスト画面のボタンから直接呼ばれる）
        case 'judge': {
          if (current.phase !== 'buzzing') return
          const buzzedId = current.buzzedPlayerId
          if (!buzzedId) return

          if (act.correct) {
            // 正解 → 加点して次の問題へ
            const newScores = { ...current.scores }
            newScores[buzzedId] = (newScores[buzzedId] || 0) + 1

            const nextQ = current.currentQuestion + 1
            if (nextQ >= TOTAL_QUESTIONS) {
              // 全問終了
              updateGameState({
                ...current,
                phase: 'result',
                scores: newScores,
                buzzedPlayerId: null,
              })
            } else {
              // 次の問題の準備（waitingに戻す）
              updateGameState({
                ...current,
                phase: 'waiting',
                currentQuestion: nextQ,
                question: '',
                answer: '',
                buzzedPlayerId: null,
                scores: newScores,
                failedPlayerIds: [],
              })
            }
          } else {
            // 不正解 → 回答権を他に移す
            const newFailed = [...current.failedPlayerIds, buzzedId]

            // 全員が不正解の場合は次の問題へ
            const allPlayerIds = players.map((p) => p.id)
            const remaining = allPlayerIds.filter(
              (id) => !newFailed.includes(id)
            )

            if (remaining.length === 0) {
              const nextQ = current.currentQuestion + 1
              if (nextQ >= TOTAL_QUESTIONS) {
                updateGameState({
                  ...current,
                  phase: 'result',
                  buzzedPlayerId: null,
                })
              } else {
                updateGameState({
                  ...current,
                  phase: 'waiting',
                  currentQuestion: nextQ,
                  question: '',
                  answer: '',
                  buzzedPlayerId: null,
                  failedPlayerIds: [],
                })
              }
            } else {
              // まだ回答できるプレイヤーがいる → questionに戻す
              updateGameState({
                ...current,
                phase: 'question',
                buzzedPlayerId: null,
                failedPlayerIds: newFailed,
              })
            }
          }
          break
        }
      }
    },
    [updateGameState, players]
  )

  // ハンドラを window に登録
  useEffect(() => {
    if (!isHost) return
    ;(
      window as unknown as {
        __gameActionHandler?: (s: string, a: unknown) => void
      }
    ).__gameActionHandler = handleAction
    return () => {
      ;(
        window as unknown as {
          __gameActionHandler?: (s: string, a: unknown) => void
        }
      ).__gameActionHandler = undefined
    }
  }, [isHost, handleAction])

  // -----------------------------------------------------------------------
  // ホスト操作: 出題開始
  // -----------------------------------------------------------------------
  const startQuestion = useCallback(() => {
    if (!isHost || !state) return
    const idx = state.questionOrder[state.currentQuestion]
    const q = QUIZ_DATA[idx]
    updateGameState({
      ...state,
      phase: 'question',
      question: q.question,
      answer: q.answer,
      buzzedPlayerId: null,
      failedPlayerIds: [],
    })
  }, [isHost, state, updateGameState])

  // -----------------------------------------------------------------------
  // ゲスト操作: 早押し
  // -----------------------------------------------------------------------
  const handleBuzz = useCallback(() => {
    sendAction({ type: 'buzz' })
  }, [sendAction])

  // -----------------------------------------------------------------------
  // ホスト操作: 判定
  // -----------------------------------------------------------------------
  const handleJudge = useCallback(
    (correct: boolean) => {
      sendAction({ type: 'judge', correct })
    },
    [sendAction]
  )

  // -----------------------------------------------------------------------
  // プレイヤー名取得ヘルパー
  // -----------------------------------------------------------------------
  const getPlayerName = useCallback(
    (id: string) => {
      return players.find((p) => p.id === id)?.name ?? '???'
    },
    [players]
  )

  // -----------------------------------------------------------------------
  // スコアのソート済み配列
  // -----------------------------------------------------------------------
  const sortedScores = useMemo(() => {
    if (!state) return []
    return Object.entries(state.scores)
      .map(([id, score]) => ({ id, score, name: getPlayerName(id) }))
      .sort((a, b) => b.score - a.score)
  }, [state, getPlayerName])

  // -----------------------------------------------------------------------
  // 描画
  // -----------------------------------------------------------------------
  if (!state) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <motion.div
          className="text-text-muted text-lg"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.5, repeat: Infinity }}
        >
          準備中...
        </motion.div>
      </div>
    )
  }

  /** 自分が早押し済み（不正解）かどうか */
  const isFailed = state.failedPlayerIds.includes(myPeerId)
  /** 自分がバズ中か */
  const isBuzzed = state.buzzedPlayerId === myPeerId

  return (
    <motion.div
      className="flex-1 flex flex-col gap-4 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {/* ------ スコアボード ------ */}
      <div className="bg-surface rounded-2xl p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-text-muted text-sm font-medium">
            スコアボード
          </span>
          <span className="text-text-muted text-sm">
            {state.phase !== 'result'
              ? `${state.currentQuestion + 1} / ${TOTAL_QUESTIONS}`
              : '結果発表'}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {sortedScores.map(({ id, score, name }) => (
            <motion.div
              key={id}
              className={cn(
                'flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm',
                'bg-white/5 border border-white/10',
                state.buzzedPlayerId === id &&
                  'border-accent ring-2 ring-accent/50'
              )}
              animate={
                state.buzzedPlayerId === id
                  ? {
                      scale: [1, 1.08, 1],
                      transition: { duration: 0.6, repeat: Infinity },
                    }
                  : { scale: 1 }
              }
            >
              {/* アイコン（頭文字） */}
              <div
                className={cn(
                  'w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold',
                  state.buzzedPlayerId === id
                    ? 'bg-accent text-bg'
                    : 'bg-primary/30 text-primary'
                )}
              >
                {name.charAt(0)}
              </div>
              <span className="text-text">{name}</span>
              <span className="text-accent font-bold ml-1">{score}</span>
            </motion.div>
          ))}
        </div>
      </div>

      {/* ------ メインコンテンツ ------ */}
      <div className="flex-1 flex flex-col items-center justify-center">
        <AnimatePresence mode="wait">
          {/* === waiting: ホストが出題ボタンを押す前 === */}
          {state.phase === 'waiting' && (
            <motion.div
              key="waiting"
              className="text-center"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {isHost ? (
                <div className="flex flex-col items-center gap-6">
                  <p className="text-text-muted text-lg">
                    第 {state.currentQuestion + 1} 問
                  </p>
                  <Button size="lg" onClick={startQuestion}>
                    出題する
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4">
                  <motion.p
                    className="text-text-muted text-lg"
                    animate={{ opacity: [0.5, 1, 0.5] }}
                    transition={{ duration: 2, repeat: Infinity }}
                  >
                    ホストが出題中...
                  </motion.p>
                  <p className="text-text-muted text-sm">
                    第 {state.currentQuestion + 1} 問
                  </p>
                </div>
              )}
            </motion.div>
          )}

          {/* === question: 問題表示 + 早押しボタン === */}
          {state.phase === 'question' && (
            <motion.div
              key="question"
              className="w-full flex flex-col items-center gap-8"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
            >
              {/* 問題カード */}
              <motion.div
                className="w-full bg-surface rounded-3xl p-6 border border-white/10 shadow-lg"
                initial={{ rotateX: 90 }}
                animate={{ rotateX: 0 }}
                transition={{ type: 'spring', stiffness: 200, damping: 20 }}
              >
                <p className="text-text-muted text-sm mb-2">
                  Q{state.currentQuestion + 1}.
                </p>
                <p className="text-text text-xl font-bold leading-relaxed">
                  {state.question}
                </p>
                {/* ホストには答えも表示 */}
                {isHost && (
                  <p className="text-accent text-sm mt-4 border-t border-white/10 pt-3">
                    答え: {state.answer}
                  </p>
                )}
              </motion.div>

              {/* 早押しボタン */}
              {!isHost && (
                <motion.button
                  className={cn(
                    'w-40 h-40 rounded-full font-bold text-2xl',
                    'shadow-lg shadow-danger/30',
                    'flex items-center justify-center',
                    isFailed
                      ? 'bg-white/10 text-text-muted cursor-not-allowed'
                      : 'bg-danger text-white active:scale-90'
                  )}
                  whileHover={isFailed ? {} : { scale: 1.05 }}
                  whileTap={isFailed ? {} : { scale: 0.85 }}
                  onClick={isFailed ? undefined : handleBuzz}
                  disabled={isFailed}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 15 }}
                >
                  {isFailed ? '...' : '早押し!'}
                </motion.button>
              )}

              {/* ホストには待機メッセージ */}
              {isHost && (
                <p className="text-text-muted text-sm animate-pulse">
                  プレイヤーの早押しを待っています...
                </p>
              )}
            </motion.div>
          )}

          {/* === buzzing: 誰かがバズった === */}
          {state.phase === 'buzzing' && (
            <motion.div
              key="buzzing"
              className="w-full flex flex-col items-center gap-6"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {/* 問題カード（維持） */}
              <div className="w-full bg-surface rounded-3xl p-6 border border-white/10 shadow-lg">
                <p className="text-text-muted text-sm mb-2">
                  Q{state.currentQuestion + 1}.
                </p>
                <p className="text-text text-xl font-bold leading-relaxed">
                  {state.question}
                </p>
                {isHost && (
                  <p className="text-accent text-sm mt-4 border-t border-white/10 pt-3">
                    答え: {state.answer}
                  </p>
                )}
              </div>

              {/* バズしたプレイヤー表示 */}
              <motion.div
                className="flex flex-col items-center gap-3"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 15 }}
              >
                <motion.div
                  className="w-20 h-20 rounded-full bg-accent flex items-center justify-center text-3xl font-bold text-bg"
                  animate={{
                    boxShadow: [
                      '0 0 0 0 rgba(245, 158, 11, 0.4)',
                      '0 0 0 20px rgba(245, 158, 11, 0)',
                    ],
                  }}
                  transition={{ duration: 1, repeat: Infinity }}
                >
                  {state.buzzedPlayerId
                    ? getPlayerName(state.buzzedPlayerId).charAt(0)
                    : '?'}
                </motion.div>
                <p className="text-text text-lg font-bold">
                  {state.buzzedPlayerId
                    ? getPlayerName(state.buzzedPlayerId)
                    : ''}
                </p>
                {isBuzzed && (
                  <p className="text-accent text-sm font-medium">
                    あなたが回答権を獲得しました！
                  </p>
                )}
              </motion.div>

              {/* ホスト: 判定ボタン */}
              {isHost && (
                <div className="flex gap-4 mt-4">
                  <Button
                    size="lg"
                    className="bg-success text-white hover:bg-success/80"
                    onClick={() => handleJudge(true)}
                  >
                    正解！
                  </Button>
                  <Button
                    variant="danger"
                    size="lg"
                    onClick={() => handleJudge(false)}
                  >
                    不正解
                  </Button>
                </div>
              )}

              {/* ゲスト: 判定待ち */}
              {!isHost && (
                <motion.p
                  className="text-text-muted text-sm"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                >
                  ホストが判定中...
                </motion.p>
              )}
            </motion.div>
          )}

          {/* === judging: 結果発表中（今は buzzing → waiting/result に直接遷移するため未使用だが、型安全のため残す） === */}

          {/* === result: 最終結果画面 === */}
          {state.phase === 'result' && (
            <motion.div
              key="result"
              className="w-full flex flex-col items-center gap-6"
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <motion.h2
                className="text-2xl font-bold text-text"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 200, damping: 12 }}
              >
                結果発表
              </motion.h2>

              <div className="w-full flex flex-col gap-3">
                {sortedScores.map(({ id, score, name }, index) => (
                  <motion.div
                    key={id}
                    className={cn(
                      'flex items-center gap-4 bg-surface rounded-2xl p-4 border border-white/10',
                      index === 0 && 'border-accent ring-2 ring-accent/30'
                    )}
                    initial={{ opacity: 0, x: -40 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.15 }}
                  >
                    {/* 順位 */}
                    <div
                      className={cn(
                        'w-10 h-10 rounded-full flex items-center justify-center font-bold text-lg',
                        index === 0
                          ? 'bg-accent text-bg'
                          : index === 1
                            ? 'bg-white/20 text-text'
                            : index === 2
                              ? 'bg-amber-800/40 text-accent'
                              : 'bg-white/5 text-text-muted'
                      )}
                    >
                      {index + 1}
                    </div>

                    {/* プレイヤー名 */}
                    <div className="flex-1">
                      <p className="text-text font-bold">{name}</p>
                      {index === 0 && (
                        <motion.p
                          className="text-accent text-xs font-medium"
                          animate={{ opacity: [0.6, 1, 0.6] }}
                          transition={{ duration: 1.5, repeat: Infinity }}
                        >
                          優勝！
                        </motion.p>
                      )}
                    </div>

                    {/* スコア */}
                    <div className="text-2xl font-bold text-accent">
                      {score}
                      <span className="text-sm text-text-muted ml-1">pt</span>
                    </div>
                  </motion.div>
                ))}
              </div>

              {/* ロビーに戻るボタン（ホストのみ） */}
              {isHost && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: sortedScores.length * 0.15 + 0.5 }}
                >
                  <Button
                    size="lg"
                    onClick={() => {
                      const { reset } = useRoomStore.getState()
                      reset()
                    }}
                  >
                    ロビーに戻る
                  </Button>
                </motion.div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  )
}
