import Peer, { type DataConnection } from 'peerjs'

/** ルームコード生成（4桁英数字） */
export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 紛らわしい文字を除外
  let code = ''
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)]
  }
  return code
}

/** ルームコードからPeer IDを生成 */
function roomCodeToPeerId(code: string): string {
  return `party-room-${code.toUpperCase()}`
}

/** PeerJSの接続マネージャー */
export class RoomConnection {
  private peer: Peer | null = null
  private connections: Map<string, DataConnection> = new Map()
  private _roomCode: string = ''
  private _isHost: boolean = false
  private _myPeerId: string = ''

  /** メッセージ受信コールバック */
  onMessage: ((senderId: string, data: unknown) => void) | null = null
  /** 接続状態変更コールバック */
  onConnectionChange: ((connectedPeers: string[]) => void) | null = null
  /** エラーコールバック */
  onError: ((error: string) => void) | null = null

  get roomCode() { return this._roomCode }
  get isHost() { return this._isHost }
  get myPeerId() { return this._myPeerId }
  get connectedPeerIds(): string[] { return Array.from(this.connections.keys()) }

  /** 部屋を作成する（ホスト側） */
  async createRoom(): Promise<string> {
    const code = generateRoomCode()
    const peerId = roomCodeToPeerId(code)

    return new Promise((resolve, reject) => {
      this.peer = new Peer(peerId)
      this._isHost = true
      this._roomCode = code

      this.peer.on('open', (id) => {
        this._myPeerId = id
        resolve(code)
      })

      this.peer.on('connection', (conn) => {
        this.setupConnection(conn)
      })

      this.peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          // ルームコードが被った場合はリトライ
          this.destroy()
          this.createRoom().then(resolve).catch(reject)
        } else {
          this.onError?.(err.message)
          reject(err)
        }
      })
    })
  }

  /** 部屋に参加する（ゲスト側） */
  async joinRoom(code: string): Promise<void> {
    const hostPeerId = roomCodeToPeerId(code)

    return new Promise((resolve, reject) => {
      this.peer = new Peer()
      this._isHost = false
      this._roomCode = code.toUpperCase()

      this.peer.on('open', (id) => {
        this._myPeerId = id
        const conn = this.peer!.connect(hostPeerId, { reliable: true })

        conn.on('open', () => {
          this.setupConnection(conn)
          resolve()
        })

        conn.on('error', (err) => {
          reject(new Error(`接続失敗: ${err.message}`))
        })

        // タイムアウト
        setTimeout(() => {
          if (!conn.open) {
            reject(new Error('部屋が見つかりません'))
          }
        }, 10000)
      })

      this.peer.on('error', (err) => {
        this.onError?.(err.message)
        reject(err)
      })
    })
  }

  /** 接続のセットアップ */
  private setupConnection(conn: DataConnection) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn)
      this.onConnectionChange?.(this.connectedPeerIds)
    })

    conn.on('data', (data) => {
      this.onMessage?.(conn.peer, data)
    })

    conn.on('close', () => {
      this.connections.delete(conn.peer)
      this.onConnectionChange?.(this.connectedPeerIds)
    })

    conn.on('error', () => {
      this.connections.delete(conn.peer)
      this.onConnectionChange?.(this.connectedPeerIds)
    })

    // 既に開いている場合
    if (conn.open) {
      this.connections.set(conn.peer, conn)
      this.onConnectionChange?.(this.connectedPeerIds)
    }
  }

  /** 全員にメッセージを送信（ホスト用） */
  broadcast(data: unknown) {
    this.connections.forEach((conn) => {
      if (conn.open) conn.send(data)
    })
  }

  /** 特定のピアにメッセージを送信 */
  sendTo(peerId: string, data: unknown) {
    const conn = this.connections.get(peerId)
    if (conn?.open) conn.send(data)
  }

  /** ホストに送信（ゲスト用） */
  sendToHost(data: unknown) {
    // ゲストの場合、接続は1つだけ（ホストへの接続）
    const conn = this.connections.values().next().value
    if (conn?.open) conn.send(data)
  }

  /** 接続を全て切断 */
  destroy() {
    this.connections.forEach((conn) => conn.close())
    this.connections.clear()
    this.peer?.destroy()
    this.peer = null
    this._roomCode = ''
    this._isHost = false
    this._myPeerId = ''
  }
}
