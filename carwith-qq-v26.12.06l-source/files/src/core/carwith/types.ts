import type { CarSong } from './ref'

export interface CarFolder {
  id: string
  mainTitle: string
  subTitle: string
  picUrl: string
  type: number
  isSongFolder: boolean
}

export interface CarSnapshot {
  version: number
  updatedAt: number
  root: CarFolder[]
  radio: CarFolder[]
  children: Record<string, CarFolder[]>
  songs: Record<string, CarSong[]>
  lazy: string[]
}

export interface CarPlaybackState {
  isPlaying: boolean
  playMode: string
  position: number
  duration: number
  updatedAt: number
}
