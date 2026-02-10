import { useEffect, useRef, useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useRoomStore } from '../../store/roomStore'
import { Button } from '../../components/ui/Button'
import { cn } from '../../utils/cn'

// ─── お題データ ───────────────────────────────────────────────
const TOPICS_EASY = [
  'りんご', '猫', '太陽', '家', '車', '花', '魚', '雪だるま', '星', '傘',
]
const TOPICS_NORMAL = [
  'サッカー', 'ピアノ', 'ロケット', '恐竜', '忍者', 'お寿司', '花火', '富士山',
  'ペンギン', 'カメラ', '虹', '電車',
]
const TOPICS_HARD = [
  '自由', '平和', '月曜日', '渋滞', '二日酔い', 'マッチングアプリ', '上司',
  '締め切り', '満員電車', '夏休みの宿題',
]
const ALL_TOPICS = [...TOPICS_EASY, ...TOPICS_NORMAL, ...TOPICS_HARD]

// ─── ゲーム状態の型 ───────────────────────────────────────────
interface DrawingGameState {
  phase: 'topic' | 'drawing' | 'viewing' | 'guessing' | 'result'
  topic: string
  currentPlayerIndex: number
  drawings: string[]          // base64のcanvasデータ配列
  guesses: Record<string, string> // playerId -> 回答テキスト
  timeLeft: number
  scores: Record<string, number>
}

// ─── 定数 ──────────────────────────────────────────────────
const CANVAS_SIZE = 300
const DRAWING_TIME = 30
const VIEWING_TIME = 5
const TOPIC_DISPLAY_TIME = 5
const LINE_WIDTH = 3
const ERASER_WIDTH = 20

// ─── ユーティリティ ─────────────────────────────────────────
function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

/** window.__gameActionHandler の型付きアクセス */
function setGameActionHandler(handler: ((senderId: string, action: unknown) => void) | undefined) {
  (window as unknown as { __gameActionHandler?: (senderId: string, action: unknown) => void }).__gameActionHandler = handler
}

// ─── メインコンポーネント ──────────────────────────────────────
export function DrawingGame() {
  const {
    isHost,
    players,
    gameState,
    updateGameState,
    sendAction,
    myPeerId,
  } = useRoomStore()

  const state = gameState as DrawingGameState | null
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // ─── ゲーム初期化（ホストのみ） ───────────────────────────
  useEffect(() => {
    if (!isHost || state !== null) return

    const initialState: DrawingGameState = {
      phase: 'topic',
      topic: pickRandom(ALL_TOPICS),
      currentPlayerIndex: 0,
      drawings: [],
      guesses: {},
      timeLeft: TOPIC_DISPLAY_TIME,
      scores: {},
    }
    updateGameState(initialState)
  }, [isHost, state, updateGameState])

  // ─── ホスト側: ゲストからのアクション受信 ──────────────────
  useEffect(() => {
    if (!isHost) return

    const handler = (_senderId: string, action: unknown) => {
      const act = action as { type: string; payload?: unknown }
      const current = useRoomStore.getState().gameState as DrawingGameState | null
      if (!current) return

      switch (act.type) {
        // 描画データの送信
        case 'submit-drawing': {
          const drawingData = act.payload as string
          handleDrawingSubmission(current, drawingData)
          break
        }
        // 回答の送信
        case 'submit-guess': {
          const guess = act.payload as { playerId: string; text: string }
          handleGuessSubmission(current, guess.playerId, guess.text)
          break
        }
        default:
          break
      }
    }

    setGameActionHandler(handler)
    return () => setGameActionHandler(undefined)
  }, [isHost]) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── ホスト側: タイマー管理 ────────────────────────────────
  useEffect(() => {
    if (!isHost || !state) return

    // タイマーが動くフェーズ
    if (state.phase === 'topic' || state.phase === 'drawing' || state.phase === 'viewing') {
      // 既にタイマーが動いていたらクリア
      if (timerRef.current) clearInterval(timerRef.current)

      timerRef.current = setInterval(() => {
        const current = useRoomStore.getState().gameState as DrawingGameState | null
        if (!current) return

        if (current.timeLeft <= 1) {
          // タイムアップ時の処理
          if (timerRef.current) clearInterval(timerRef.current)
          handleTimeUp(current)
        } else {
          updateGameState({ ...current, timeLeft: current.timeLeft - 1 })
        }
      }, 1000)
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [isHost, state?.phase, state?.currentPlayerIndex]) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── ホスト側: フェーズ遷移ロジック ─────────────────────────
  const handleTimeUp = useCallback((current: DrawingGameState) => {
    switch (current.phase) {
      case 'topic':
        // お題表示終了 -> お絵描きフェーズ
        updateGameState({
          ...current,
          phase: 'drawing',
          timeLeft: DRAWING_TIME,
        })
        break

      case 'drawing': {
        // 描画時間終了 -> 空の描画を提出して次へ
        // 何も描かなかった場合は空のキャンバスデータ
        handleDrawingSubmission(current, '')
        break
      }

      case 'viewing':
        // 閲覧終了 -> 次の人のお絵描きフェーズ
        updateGameState({
          ...current,
          phase: 'drawing',
          timeLeft: DRAWING_TIME,
        })
        break

      default:
        break
    }
  }, [updateGameState]) // eslint-disable-line react-hooks/exhaustive-deps

  /** 描画データを受け取って次のフェーズへ進める（ホスト用） */
  const handleDrawingSubmission = useCallback((current: DrawingGameState, drawingData: string) => {
    const newDrawings = [...current.drawings, drawingData]
    const nextIndex = current.currentPlayerIndex + 1
    const isLastPlayer = nextIndex >= players.length

    if (isLastPlayer) {
      // 最後のプレイヤーが描き終わった -> 回答フェーズ
      updateGameState({
        ...current,
        phase: 'guessing',
        drawings: newDrawings,
        currentPlayerIndex: nextIndex,
        timeLeft: 0,
      })
    } else {
      // 次のプレイヤーに前の絵を見せる
      updateGameState({
        ...current,
        phase: 'viewing',
        drawings: newDrawings,
        currentPlayerIndex: nextIndex,
        timeLeft: VIEWING_TIME,
      })
    }
  }, [players.length, updateGameState])

  /** 回答を受け取って全員揃ったら結果フェーズへ（ホスト用） */
  const handleGuessSubmission = useCallback((current: DrawingGameState, playerId: string, text: string) => {
    const newGuesses = { ...current.guesses, [playerId]: text }
    const allGuessed = players.every((p) => newGuesses[p.id] !== undefined)

    if (allGuessed) {
      // スコア計算
      const newScores = { ...current.scores }
      const topicLower = current.topic.toLowerCase()
      for (const [pid, guess] of Object.entries(newGuesses)) {
        if (guess.toLowerCase().includes(topicLower) || topicLower.includes(guess.toLowerCase())) {
          newScores[pid] = (newScores[pid] || 0) + 1
        }
      }
      updateGameState({
        ...current,
        phase: 'result',
        guesses: newGuesses,
        scores: newScores,
      })
    } else {
      updateGameState({ ...current, guesses: newGuesses })
    }
  }, [players, updateGameState])

  // ─── レンダリング ─────────────────────────────────────────
  if (!state) {
    return (
      <div className="flex items-center justify-center h-full">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
          className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full"
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center gap-4 p-4 h-full overflow-auto">
      {/* ヘッダー: プレイヤー情報 */}
      <PlayerBar players={players} state={state} myPeerId={myPeerId} />

      {/* フェーズ別コンテンツ */}
      <AnimatePresence mode="wait">
        {state.phase === 'topic' && (
          <TopicPhase key="topic" state={state} players={players} myPeerId={myPeerId} />
        )}
        {state.phase === 'drawing' && (
          <DrawingPhase
            key={`drawing-${state.currentPlayerIndex}`}
            state={state}
            players={players}
            myPeerId={myPeerId}
            sendAction={sendAction}
            isHost={isHost}
            updateGameState={updateGameState}
          />
        )}
        {state.phase === 'viewing' && (
          <ViewingPhase key={`viewing-${state.currentPlayerIndex}`} state={state} players={players} myPeerId={myPeerId} />
        )}
        {state.phase === 'guessing' && (
          <GuessingPhase
            key="guessing"
            state={state}
            myPeerId={myPeerId}
            sendAction={sendAction}
            isHost={isHost}
            updateGameState={updateGameState}
            players={players}
          />
        )}
        {state.phase === 'result' && (
          <ResultPhase key="result" state={state} players={players} />
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── プレイヤーバー ──────────────────────────────────────────
function PlayerBar({
  players,
  state,
  myPeerId,
}: {
  players: { id: string; name: string }[]
  state: DrawingGameState
  myPeerId: string
}) {
  return (
    <div className="flex gap-2 flex-wrap justify-center">
      {players.map((p, i) => {
        const isCurrentDrawer = state.phase === 'drawing' && i === state.currentPlayerIndex
        const isMe = p.id === myPeerId
        return (
          <motion.div
            key={p.id}
            layout
            className={cn(
              'px-3 py-1 rounded-full text-sm border transition-colors',
              isCurrentDrawer
                ? 'border-accent bg-accent/20 text-accent'
                : isMe
                  ? 'border-primary/50 bg-primary/10 text-primary'
                  : 'border-white/10 bg-surface text-text-muted'
            )}
          >
            {p.name}
            {state.scores[p.id] ? ` (${state.scores[p.id]}pt)` : ''}
          </motion.div>
        )
      })}
    </div>
  )
}

// ─── お題表示フェーズ ─────────────────────────────────────────
function TopicPhase({
  state,
  players,
  myPeerId,
}: {
  state: DrawingGameState
  players: { id: string; name: string }[]
  myPeerId: string
}) {
  const isFirstPlayer = players[0]?.id === myPeerId

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex flex-col items-center gap-6 mt-8"
    >
      <TimerDisplay timeLeft={state.timeLeft} maxTime={TOPIC_DISPLAY_TIME} />

      {isFirstPlayer ? (
        <>
          <p className="text-text-muted text-sm">あなたのお題:</p>
          <motion.div
            initial={{ scale: 0.5 }}
            animate={{ scale: 1 }}
            className="text-4xl font-bold text-accent"
          >
            {state.topic}
          </motion.div>
          <p className="text-text-muted text-sm">この絵を描いてください!</p>
        </>
      ) : (
        <>
          <motion.div
            initial={{ scale: 0.8 }}
            animate={{ scale: 1 }}
            className="text-2xl font-bold text-text"
          >
            準備中...
          </motion.div>
          <p className="text-text-muted text-sm">
            {players[0]?.name} がお題を確認しています
          </p>
        </>
      )}
    </motion.div>
  )
}

// ─── お絵描きフェーズ ─────────────────────────────────────────
function DrawingPhase({
  state,
  players,
  myPeerId,
  sendAction,
  isHost,
  updateGameState,
}: {
  state: DrawingGameState
  players: { id: string; name: string }[]
  myPeerId: string
  sendAction: (action: unknown) => void
  isHost: boolean
  updateGameState: (state: unknown) => void
}) {
  const currentPlayer = players[state.currentPlayerIndex]
  const isMyTurn = currentPlayer?.id === myPeerId
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [isEraser, setIsEraser] = useState(false)
  const [hasSubmitted, setHasSubmitted] = useState(false)
  const drawingStateRef = useRef({ isDrawing: false })

  // キャンバス初期化
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // 白背景で初期化
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
  }, [])

  // 描画ロジック
  const getPos = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const scale = CANVAS_SIZE / rect.width

    if ('touches' in e) {
      const touch = e.touches[0] || e.changedTouches[0]
      return {
        x: (touch.clientX - rect.left) * scale,
        y: (touch.clientY - rect.top) * scale,
      }
    }
    return {
      x: (e.clientX - rect.left) * scale,
      y: (e.clientY - rect.top) * scale,
    }
  }, [])

  const startDraw = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault()
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!ctx) return

    drawingStateRef.current.isDrawing = true
    const pos = getPos(e)
    ctx.beginPath()
    ctx.moveTo(pos.x, pos.y)
  }, [getPos])

  const draw = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault()
    if (!drawingStateRef.current.isDrawing) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!ctx) return

    const pos = getPos(e)
    ctx.strokeStyle = isEraser ? '#ffffff' : '#000000'
    ctx.lineWidth = isEraser ? ERASER_WIDTH : LINE_WIDTH
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineTo(pos.x, pos.y)
    ctx.stroke()
  }, [getPos, isEraser])

  const endDraw = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault()
    drawingStateRef.current.isDrawing = false
  }, [])

  /** キャンバス全消し */
  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
  }, [])

  /** 描画データを送信 */
  const submitDrawing = useCallback(() => {
    if (hasSubmitted) return
    const canvas = canvasRef.current
    if (!canvas) return

    const dataUrl = canvas.toDataURL('image/png')
    setHasSubmitted(true)

    if (isHost) {
      // ホスト自身が描いた場合は直接ゲーム状態を更新
      const current = useRoomStore.getState().gameState as DrawingGameState
      const newDrawings = [...current.drawings, dataUrl]
      const nextIndex = current.currentPlayerIndex + 1
      const isLastPlayer = nextIndex >= players.length

      if (isLastPlayer) {
        updateGameState({
          ...current,
          phase: 'guessing',
          drawings: newDrawings,
          currentPlayerIndex: nextIndex,
          timeLeft: 0,
        })
      } else {
        updateGameState({
          ...current,
          phase: 'viewing',
          drawings: newDrawings,
          currentPlayerIndex: nextIndex,
          timeLeft: VIEWING_TIME,
        })
      }
    } else {
      sendAction({ type: 'submit-drawing', payload: dataUrl })
    }
  }, [hasSubmitted, isHost, players.length, sendAction, updateGameState])

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex flex-col items-center gap-3 w-full max-w-sm"
    >
      <TimerDisplay timeLeft={state.timeLeft} maxTime={DRAWING_TIME} />

      <p className="text-sm text-text-muted">
        {isMyTurn
          ? (state.currentPlayerIndex === 0
            ? `お題「${state.topic}」を描いてください`
            : '記憶を頼りに描いてください!')
          : `${currentPlayer?.name} が描いています...`}
      </p>

      {isMyTurn ? (
        <>
          {/* キャンバス */}
          <div className="rounded-xl overflow-hidden border-2 border-white/20 bg-white touch-none">
            <canvas
              ref={canvasRef}
              width={CANVAS_SIZE}
              height={CANVAS_SIZE}
              className="w-full max-w-[300px] aspect-square cursor-crosshair"
              onMouseDown={startDraw}
              onMouseMove={draw}
              onMouseUp={endDraw}
              onMouseLeave={endDraw}
              onTouchStart={startDraw}
              onTouchMove={draw}
              onTouchEnd={endDraw}
            />
          </div>

          {/* ツールバー */}
          <div className="flex gap-2">
            <Button
              variant={isEraser ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => setIsEraser(false)}
            >
              ペン
            </Button>
            <Button
              variant={isEraser ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setIsEraser(true)}
            >
              消しゴム
            </Button>
            <Button variant="danger" size="sm" onClick={clearCanvas}>
              全消し
            </Button>
          </div>

          {/* 提出ボタン */}
          <Button
            size="lg"
            onClick={submitDrawing}
            disabled={hasSubmitted}
            className="w-full max-w-[200px]"
          >
            {hasSubmitted ? '送信済み' : '完成!'}
          </Button>
        </>
      ) : (
        /* 自分のターンでなければ待機画面 */
        <motion.div
          animate={{ rotate: [0, 10, -10, 0] }}
          transition={{ repeat: Infinity, duration: 2 }}
          className="text-6xl mt-8"
        >
          🎨
        </motion.div>
      )}
    </motion.div>
  )
}

// ─── 閲覧フェーズ ────────────────────────────────────────────
function ViewingPhase({
  state,
  players,
  myPeerId,
}: {
  state: DrawingGameState
  players: { id: string; name: string }[]
  myPeerId: string
}) {
  const currentPlayer = players[state.currentPlayerIndex]
  const isMyTurn = currentPlayer?.id === myPeerId
  const lastDrawing = state.drawings[state.drawings.length - 1]

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      className="flex flex-col items-center gap-4 w-full max-w-sm"
    >
      <TimerDisplay timeLeft={state.timeLeft} maxTime={VIEWING_TIME} />

      {isMyTurn ? (
        <>
          <p className="text-sm text-text-muted">前の人の絵をよく見てください!</p>
          {lastDrawing ? (
            <div className="rounded-xl overflow-hidden border-2 border-accent/40 bg-white">
              <img
                src={lastDrawing}
                alt="前の人の絵"
                className="w-full max-w-[300px] aspect-square"
              />
            </div>
          ) : (
            <div className="w-[300px] h-[300px] bg-white rounded-xl flex items-center justify-center text-text-muted">
              (描画なし)
            </div>
          )}
          <p className="text-sm text-accent font-bold">覚えたら自分の絵を描きます!</p>
        </>
      ) : (
        <>
          <p className="text-sm text-text-muted">
            {currentPlayer?.name} が前の絵を確認中...
          </p>
          <motion.div
            animate={{ scale: [1, 1.1, 1] }}
            transition={{ repeat: Infinity, duration: 1.5 }}
            className="text-6xl mt-8"
          >
            👀
          </motion.div>
        </>
      )}
    </motion.div>
  )
}

// ─── 回答フェーズ ────────────────────────────────────────────
function GuessingPhase({
  state,
  myPeerId,
  sendAction,
  isHost,
  updateGameState,
  players,
}: {
  state: DrawingGameState
  myPeerId: string
  sendAction: (action: unknown) => void
  isHost: boolean
  updateGameState: (state: unknown) => void
  players: { id: string; name: string }[]
}) {
  const [guess, setGuess] = useState('')
  const hasGuessed = state.guesses[myPeerId] !== undefined
  const lastDrawing = state.drawings[state.drawings.length - 1]

  /** 回答を送信 */
  const submitGuess = useCallback(() => {
    if (!guess.trim() || hasGuessed) return

    if (isHost) {
      // ホスト自身の回答を直接処理
      const current = useRoomStore.getState().gameState as DrawingGameState
      const newGuesses = { ...current.guesses, [myPeerId]: guess.trim() }
      const allGuessed = players.every((p) => newGuesses[p.id] !== undefined)

      if (allGuessed) {
        const newScores = { ...current.scores }
        const topicLower = current.topic.toLowerCase()
        for (const [pid, g] of Object.entries(newGuesses)) {
          if (g.toLowerCase().includes(topicLower) || topicLower.includes(g.toLowerCase())) {
            newScores[pid] = (newScores[pid] || 0) + 1
          }
        }
        updateGameState({ ...current, phase: 'result', guesses: newGuesses, scores: newScores })
      } else {
        updateGameState({ ...current, guesses: newGuesses })
      }
    } else {
      sendAction({ type: 'submit-guess', payload: { playerId: myPeerId, text: guess.trim() } })
    }
  }, [guess, hasGuessed, isHost, myPeerId, players, sendAction, updateGameState])

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex flex-col items-center gap-4 w-full max-w-sm"
    >
      <h2 className="text-xl font-bold text-accent">お題は何だったでしょう?</h2>

      {/* 最後の絵を表示 */}
      {lastDrawing && (
        <div className="rounded-xl overflow-hidden border-2 border-white/20 bg-white">
          <img
            src={lastDrawing}
            alt="最後の絵"
            className="w-full max-w-[300px] aspect-square"
          />
        </div>
      )}

      {hasGuessed ? (
        <motion.div
          initial={{ scale: 0.8 }}
          animate={{ scale: 1 }}
          className="text-center"
        >
          <p className="text-success font-bold">回答済み: {state.guesses[myPeerId]}</p>
          <p className="text-text-muted text-sm mt-1">他のプレイヤーの回答を待っています...</p>
        </motion.div>
      ) : (
        <div className="flex gap-2 w-full">
          <input
            type="text"
            value={guess}
            onChange={(e) => setGuess(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitGuess()}
            placeholder="お題を入力..."
            className="flex-1 px-4 py-2 bg-surface border border-white/10 rounded-xl text-text placeholder:text-text-muted focus:outline-none focus:border-primary"
          />
          <Button onClick={submitGuess} disabled={!guess.trim()}>
            回答
          </Button>
        </div>
      )}

      {/* 回答状況 */}
      <div className="text-sm text-text-muted">
        回答済み: {Object.keys(state.guesses).length} / {players.length}
      </div>
    </motion.div>
  )
}

// ─── 結果フェーズ ────────────────────────────────────────────
function ResultPhase({
  state,
  players,
}: {
  state: DrawingGameState
  players: { id: string; name: string }[]
}) {
  const [visibleCount, setVisibleCount] = useState(0)

  // 絵を順番にアニメーション表示
  useEffect(() => {
    if (visibleCount < state.drawings.length) {
      const timer = setTimeout(() => setVisibleCount((c) => c + 1), 800)
      return () => clearTimeout(timer)
    }
  }, [visibleCount, state.drawings.length])

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex flex-col items-center gap-6 w-full max-w-sm pb-8"
    >
      {/* お題の正解 */}
      <motion.div
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="text-center"
      >
        <p className="text-sm text-text-muted">お題は...</p>
        <p className="text-3xl font-bold text-accent mt-1">{state.topic}</p>
      </motion.div>

      {/* 絵の変遷 */}
      <div className="w-full space-y-4">
        <h3 className="text-sm text-text-muted text-center">伝言の変遷</h3>
        {state.drawings.map((drawing, i) => (
          <AnimatePresence key={i}>
            {i < visibleCount && (
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.1 }}
                className="flex flex-col items-center gap-1"
              >
                <p className="text-xs text-text-muted">
                  {i + 1}番目: {players[i]?.name || '不明'}
                </p>
                {drawing ? (
                  <div className="rounded-lg overflow-hidden border border-white/10 bg-white">
                    <img
                      src={drawing}
                      alt={`${players[i]?.name}の絵`}
                      className="w-48 aspect-square"
                    />
                  </div>
                ) : (
                  <div className="w-48 aspect-square bg-white rounded-lg flex items-center justify-center text-text-muted text-sm">
                    (未描画)
                  </div>
                )}
                {/* 矢印（最後以外） */}
                {i < state.drawings.length - 1 && (
                  <div className="text-text-muted text-lg">↓</div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        ))}
      </div>

      {/* 回答一覧 */}
      <div className="w-full space-y-2">
        <h3 className="text-sm text-text-muted text-center">みんなの回答</h3>
        {players.map((p) => {
          const playerGuess = state.guesses[p.id]
          const isCorrect =
            playerGuess &&
            (playerGuess.toLowerCase().includes(state.topic.toLowerCase()) ||
              state.topic.toLowerCase().includes(playerGuess.toLowerCase()))

          return (
            <motion.div
              key={p.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={cn(
                'flex justify-between items-center px-4 py-2 rounded-lg border',
                isCorrect
                  ? 'border-success/40 bg-success/10'
                  : 'border-white/10 bg-surface'
              )}
            >
              <span className="text-sm">{p.name}</span>
              <span className={cn('text-sm font-bold', isCorrect ? 'text-success' : 'text-danger')}>
                {playerGuess || '(未回答)'}
                {isCorrect ? ' +1pt' : ''}
              </span>
            </motion.div>
          )
        })}
      </div>

      {/* スコアボード */}
      {Object.keys(state.scores).length > 0 && (
        <div className="w-full space-y-2">
          <h3 className="text-sm text-text-muted text-center">スコア</h3>
          {players
            .sort((a, b) => (state.scores[b.id] || 0) - (state.scores[a.id] || 0))
            .map((p) => (
              <div key={p.id} className="flex justify-between px-4 py-1 text-sm">
                <span>{p.name}</span>
                <span className="text-accent font-bold">{state.scores[p.id] || 0} pt</span>
              </div>
            ))}
        </div>
      )}
    </motion.div>
  )
}

// ─── タイマー表示コンポーネント ──────────────────────────────────
function TimerDisplay({ timeLeft, maxTime }: { timeLeft: number; maxTime: number }) {
  const progress = timeLeft / maxTime
  const isUrgent = timeLeft <= 5

  return (
    <div className="flex flex-col items-center gap-1">
      <motion.div
        className={cn(
          'text-3xl font-bold tabular-nums',
          isUrgent ? 'text-danger' : 'text-text'
        )}
        animate={isUrgent ? { scale: [1, 1.15, 1] } : {}}
        transition={{ repeat: Infinity, duration: 0.6 }}
      >
        {timeLeft}
      </motion.div>
      {/* プログレスバー */}
      <div className="w-48 h-1.5 bg-surface rounded-full overflow-hidden">
        <motion.div
          className={cn('h-full rounded-full', isUrgent ? 'bg-danger' : 'bg-primary')}
          animate={{ width: `${progress * 100}%` }}
          transition={{ duration: 0.3 }}
        />
      </div>
    </div>
  )
}
