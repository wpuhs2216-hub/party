import { AnimatePresence } from 'framer-motion'
import { Layout } from './components/Layout'
import { HomeScreen } from './components/HomeScreen'
import { LobbyScreen } from './components/LobbyScreen'
import { useRoomStore } from './store/roomStore'
import { QuizGame } from './games/quiz/QuizGame'
import { DrawingGame } from './games/drawing/DrawingGame'
import { MajorityGame } from './games/majority/MajorityGame'
import { WerewolfGame } from './games/werewolf/WerewolfGame'

export default function App() {
  const { isConnected, phase, gameType } = useRoomStore()

  const renderGame = () => {
    switch (gameType) {
      case 'quiz': return <QuizGame />
      case 'drawing': return <DrawingGame />
      case 'majority': return <MajorityGame />
      case 'werewolf': return <WerewolfGame />
      default: return null
    }
  }

  return (
    <Layout>
      <AnimatePresence mode="wait">
        {!isConnected && <HomeScreen key="home" />}
        {isConnected && phase === 'lobby' && <LobbyScreen key="lobby" />}
        {isConnected && phase === 'playing' && renderGame()}
      </AnimatePresence>
    </Layout>
  )
}
