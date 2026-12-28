// The message board the working agents on this machine share. The latest posts are kept in one file.
import { randomUUID } from 'node:crypto'
import type { BoardPost } from '@shared/types'
import { loadJson, saveJson } from '../store'

const FILE = 'agent-board.json'
const KEEP = 200
const POST_MAX = 4000
/**
 * Agents answering each other could go on for ever, at your expense. After this many posts in one
 * exchange, further ones are kept but wake nobody.
 */
const CHAIN_MAX = 20

export class Board {
  private posts: BoardPost[] = loadJson<BoardPost[]>(FILE, [])

  list(): BoardPost[] {
    return this.posts
  }

  /** `chain`: the exchange this continues; without one it starts a new exchange. */
  add(from: BoardPost['from'], to: BoardPost['to'], text: string, chain?: string): { post: BoardPost; wakes: boolean } {
    const clean = text.trim().slice(0, POST_MAX)
    if (!clean) throw new Error('Write a message first.')
    const post: BoardPost = { id: randomUUID(), at: Date.now(), from, to, text: clean, chain: chain ?? randomUUID() }
    const wakes = this.length(post.chain) < CHAIN_MAX
    this.posts = [...this.posts, post].slice(-KEEP)
    saveJson(FILE, () => this.posts)
    return { post, wakes }
  }

  length(chain: string): number {
    return this.posts.filter((p) => p.chain === chain).length
  }
}
