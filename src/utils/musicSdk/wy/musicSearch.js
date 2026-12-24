import { httpFetch } from '../../request'
import { sizeFormate, formatPlayTime } from '../../index'
import { eapiRequest } from './utils/index'
import settingState from '@/store/setting/state'
import musicDetailApi from './musicDetail'

const NETEASE_SONG_ID_RXP = /(?:https?:\/\/)?(?:y\.)?music\.163\.com\/(?:m\/)?song\?id=(\d+)/i

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const extractSongId = (value) => {
  if (!value) return null
  const text = safeDecode(value)
  const match = text.match(NETEASE_SONG_ID_RXP) || value.match(NETEASE_SONG_ID_RXP)
  return match ? match[1] : null
}

const getFirstSerpApiSongId = (result) => {
  const list = Array.isArray(result?.organic_results) ? result.organic_results : []
  for (const item of list) {
    const songId = extractSongId(item.link) || extractSongId(item.redirect_link)
    if (songId) return songId
  }
  return null
}

const uniqueListBySongId = (list) => {
  const ids = new Set()
  return list.filter((item) => {
    const id = String(item.songmid || item.meta?.songId || item.id || '')
    if (!id || ids.has(id)) return false
    ids.add(id)
    return true
  })
}

export default {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,

  musicSearch(str, page, limit) {
    const searchRequest = eapiRequest('/api/search/song/list/page', {
      keyword: str,
      needCorrect: '1',
      channel: 'typing',
      offset: limit * (page - 1),
      scene: 'normal',
      total: page == 1,
      limit,
    })
    return searchRequest.promise.then(({ body }) => body)
  },

  getSinger(singers) {
    return (singers || []).map((singer) => singer.name).join('、')
  },

  normalizeSong(item) {
    // 兼容新搜索接口 simpleSongData 与旧 cloudsearch 返回的歌曲结构
    if (item?.baseInfo?.simpleSongData) item = item.baseInfo.simpleSongData
    if (item?.album && item?.duration != null && !item.ar) {
      return {
        ...item,
        ar: item.artists || [],
        al: item.album || {},
        dt: item.duration,
        alia: item.alias || [],
        privilege: item.privilege || item.privileges?.[0] || {},
      }
    }
    return item
  },

  async enrichSearchList(list) {
    if (!list?.length) return list
    try {
      const detail = await musicDetailApi.getList(
        list.map((item) => item.songmid),
        0,
        true
      )
      if (Array.isArray(detail?.list) && detail.list.length) return detail.list
    } catch (err) {
      console.log('song detail supplement failed, fallback to raw search result:', err.message)
    }
    return list
  },

  async searchBySerpApi(str) {
    const apiKey = settingState.setting['common.wy_serpapi_key']?.trim()
    if (!apiKey) return []

    try {
      const query = `${str} site:music.163.com`
      const requestObj = httpFetch(
        `https://serpapi.com/search.json?engine=google&google_domain=google.com&hl=zh-cn&num=10&q=${encodeURIComponent(query)}&api_key=${encodeURIComponent(apiKey)}`,
        { method: 'get', timeout: 20000 }
      )
      const { body, statusCode } = await requestObj.promise
      if (statusCode !== 200) throw new Error(`SerpApi status ${statusCode}`)

      const songId = getFirstSerpApiSongId(body)
      if (!songId) return []

      const detail = await musicDetailApi.getList([songId], 0, true)
      return detail?.list || []
    } catch (error) {
      console.log('wy serpapi search failed:', error.message)
      return []
    }
  },

  handleResult(rawList) {
    if (!rawList) return []

    return rawList.map((rawItem) => {
      const item = this.normalizeSong(rawItem)
      const privilege = item.privilege || {}
      const artists = item.ar || []
      const album = item.al || {}
      const qualityMap = {}

      const addQuality = (type, rawSize) => {
        if (rawSize == null) return
        qualityMap[type] = { size: sizeFormate(rawSize) }
      }

      if (item.l?.size != null) addQuality('128k', item.l.size)
      if (item.m?.size != null) addQuality('192k', item.m.size)
      if (item.h?.size != null) addQuality('320k', item.h.size)
      if (item.sq?.size != null) addQuality('flac', item.sq.size)
      if (item.hr?.size != null) addQuality('hires', item.hr.size)
      if (item.je?.size != null) addQuality('atmos', item.je.size)
      if (item.jm?.size != null) addQuality('master', item.jm.size)

      const types = []
      const _types = {}
      for (const type of ['master', 'atmos_plus', 'atmos', 'hires', 'flac', '320k', '192k', '128k']) {
        if (!qualityMap[type]) continue
        types.push({ type, size: qualityMap[type].size })
        _types[type] = qualityMap[type]
      }

      return {
        singer: this.getSinger(artists),
        artists,
        name: item.name || '',
        fee: item.fee,
        alias: item.alia?.join(' / ') || '',
        albumName: album.name || '',
        albumId: album.id,
        source: 'wy',
        interval: formatPlayTime((item.dt || 0) / 1000),
        songmid: item.id,
        img: album.picUrl || '',
        lrc: null,
        types,
        _types,
        typeUrl: {},
        privilege,
        meta: {
          songId: item.id,
          albumName: album.name || '',
          albumId: album.id,
          picUrl: album.picUrl || '',
          qualitys: types,
          _qualitys: _types,
          fee: item.fee,
          originCoverType: item.originCoverType,
          noCopyrightRcmd: item.noCopyrightRcmd,
          mv: item.mv,
        },
      }
    })
  },

  async search(str, page = 1, limit, retryNum = 0, options = {}) {
    if (limit == null) limit = this.limit
    let result
    try {
      result = await this.musicSearch(str, page, limit)
    } catch (err) {
      console.log('[WY][search] new search api error, fallback to cloudsearch:', err.message)
    }

    if (result?.code === 200) {
      let list = this.handleResult(result.data?.resources || [])
      list = await this.enrichSearchList(list)
      if (list.length || !result.data?.totalCount) {
        if (page === 1 && options.enableSerpApi) {
          const serpList = await this.searchBySerpApi(str)
          if (serpList.length) list = uniqueListBySongId([...serpList, ...list])
        }
        this.total = Math.max(result.data?.totalCount || 0, list.length)
        this.page = page
        this.allPage = this.total ? Math.ceil(this.total / this.limit) : 0
        return {
          list,
          allPage: this.allPage,
          limit: this.limit,
          total: this.total,
          source: 'wy',
        }
      }
    }
    if (result && result.code !== 200) {
      console.log(
        `[WY][search] new search api failed (code=${result.code}${result.message ? `, ${result.message}` : ''}), fallback to cloudsearch`
      )
    }
    return this.searchLegacy(str, page, limit, options)
  },

  // 新接口异常、返回非 200 或空结果时回退到旧云搜索接口（与桌面端保持一致）
  async searchLegacy(str, page = 1, limit, options = {}) {
    if (limit == null) limit = this.limit
    const searchRequest = eapiRequest('/api/cloudsearch/pc', {
      s: str,
      type: 1,
      limit,
      total: page === 1,
      offset: limit * (page - 1),
    })
    const { body: result } = await searchRequest.promise
    if (!result || result.code !== 200) {
      const detail = result?.code != null ? `code=${result.code}` : 'empty response'
      throw new Error(`cloudsearch failed: ${detail}${result?.message ? ` ${result.message}` : ''}`)
    }

    const songs = result.result?.songs || []
    const privileges = result.result?.privileges || songs.map((song) => song.privilege || {})
    let list = this.handleResult(
      songs.map((song, index) => ({ ...song, privilege: privileges[index] ?? song.privilege }))
    )
    list = await this.enrichSearchList(list)
    if (page === 1 && options.enableSerpApi) {
      const serpList = await this.searchBySerpApi(str)
      if (serpList.length) list = uniqueListBySongId([...serpList, ...list])
    }

    const total = result.result?.songCount || list.length
    this.total = Math.max(total, list.length)
    this.page = page
    this.allPage = this.total ? Math.ceil(this.total / limit) : 0
    return {
      list,
      allPage: this.allPage,
      limit,
      total: this.total,
      source: 'wy',
    }
  },

  searchSinger(str, page = 1, limit = 20, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    const searchRequest = eapiRequest('/api/cloudsearch/pc', {
      s: str,
      type: 100,
      limit,
      total: page === 1,
      offset: limit * (page - 1),
    })
    return searchRequest.promise.then(({ body: result }) => {
      if (!result || result.code !== 200) return this.searchSinger(str, page, limit, retryNum)
      const list = this.handleSingerResult(result.result.artists)
      return {
        list,
        total: result.result.artistCount || 0,
        allPage: Math.ceil((result.result.artistCount || 0) / limit),
        limit,
        source: 'wy',
      }
    })
  },

  searchAlbum(str, page = 1, limit = 20, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    const searchRequest = eapiRequest('/api/cloudsearch/pc', {
      s: str,
      type: 10,
      limit,
      total: page === 1,
      offset: limit * (page - 1),
    })
    return searchRequest.promise.then(({ body: result }) => {
      if (!result || result.code !== 200) return this.searchAlbum(str, page, limit, retryNum)
      const list = this.handleAlbumResult(result.result.albums)
      return {
        list,
        total: result.result.albumCount || 0,
        allPage: Math.ceil((result.result.albumCount || 0) / limit),
        limit,
        source: 'wy',
      }
    })
  },
  handleSingerResult(rawList) {
    if (!rawList) return []
    return rawList.map((item) => ({
      id: item.id,
      name: item.name,
      picUrl: item.picUrl,
      alias: item.alias,
      albumSize: item.albumSize,
      songNum: item.musicSize,
      source: 'wy',
    }))
  },

  handleAlbumResult(rawList) {
    if (!rawList) return []
    return rawList.map((item) => ({
      id: item.id,
      name: item.name,
      picUrl: item.picUrl,
      artistName: item.artist.name,
      artistId: item.artist.id,
      size: item.size,
      publishTime: item.publishTime,
      source: 'wy',
    }))
  },

  searchMv(str, page = 1, limit = 20, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    const searchRequest = eapiRequest('/api/cloudsearch/pc', {
      s: str,
      type: 1004,
      limit,
      total: page === 1,
      offset: limit * (page - 1),
    })
    return searchRequest.promise.then(({ body: result }) => {
      if (!result || result.code !== 200) return this.searchMv(str, page, limit, retryNum)
      const rawList = result.result?.mvs || []
      const list = rawList.map((item) => ({
        id: String(item.id || item.mvid || ''),
        name: item.name || item.mvName || item.mv_name || item.title || '未知 MV',
        singer:
          item.artistName ||
          item.artist?.name ||
          item.artists?.map((artist) => artist.name).join('、') ||
          '',
        picUrl: (item.cover || item.coverUrl || item.imgurl || '').replace(/^http:/, 'https:'),
        duration: item.duration || '',
        playCount: item.playCount || 0,
        source: 'wy',
        videoId: String(item.id || item.mvid || ''),
      }))
      const total = result.result?.mvCount || list.length
      return { list, total, allPage: Math.ceil(total / limit), limit, source: 'wy' }
    })
  },
}
