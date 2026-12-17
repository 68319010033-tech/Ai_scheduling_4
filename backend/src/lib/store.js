import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import admin from 'firebase-admin'
import { BACKEND_ROOT } from '../config.js'

function clone(value) {
  if (value === undefined || value === null) return null
  return JSON.parse(JSON.stringify(value))
}

function encodeKey(key) {
  return Buffer.from(String(key), 'utf8').toString('base64url')
}

function createMemoryStore() {
  const collections = new Map()
  const indexes = new Map()

  function getColMap(col) {
    if (!collections.has(col)) collections.set(col, new Map())
    return collections.get(col)
  }

  function getIdxMap(col) {
    if (!indexes.has(col)) indexes.set(col, new Map())
    return indexes.get(col)
  }

  return {
    adapter: 'memory',
    async get(col, id) {
      const val = getColMap(col).get(String(id))
      return val === undefined ? null : clone(val)
    },
    async set(col, id, data) {
      const copy = clone(data)
      getColMap(col).set(String(id), copy)
      return clone(copy)
    },
    async delete(col, id) {
      return getColMap(col).delete(String(id))
    },
    async list(col, predicate = null) {
      const out = []
      for (const item of getColMap(col).values()) {
        const copy = clone(item)
        if (!predicate || predicate(copy)) out.push(copy)
      }
      return out
    },
    async getIndex(col, key) {
      const val = getIdxMap(col).get(String(key))
      return val === undefined ? null : clone(val)
    },
    async setIndex(col, key, val) {
      const copy = clone(val)
      getIdxMap(col).set(String(key), copy)
      return clone(copy)
    },
    async deleteIndex(col, key) {
      return getIdxMap(col).delete(String(key))
    },
    async close() {},
  }
}

function loadFirebaseServiceAccount(config) {
  if (config.firebaseServiceAccountJson) {
    const raw = config.firebaseServiceAccountJson.trim()
    try {
      return JSON.parse(raw)
    } catch {
      const decoded = Buffer.from(raw, 'base64').toString('utf8')
      return JSON.parse(decoded)
    }
  }

  if (config.firebaseServiceAccountPath) {
    const resolved = path.isAbsolute(config.firebaseServiceAccountPath)
      ? config.firebaseServiceAccountPath
      : path.resolve(BACKEND_ROOT, config.firebaseServiceAccountPath)
    if (!fs.existsSync(resolved)) {
      throw new Error(`Firebase service account file not found at configured path`)
    }
    return JSON.parse(fs.readFileSync(resolved, 'utf8'))
  }

  throw new Error(
    'Firebase adapter requires FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON'
  )
}

function createFirebaseStore(config) {
  if (!config.firebaseDatabaseUrl) {
    throw new Error('Firebase adapter requires FIREBASE_DATABASE_URL')
  }

  const serviceAccount = loadFirebaseServiceAccount(config)
  const appName = `ai4-${crypto.randomBytes(6).toString('hex')}`
  const firebaseApp = admin.initializeApp(
    {
      credential: admin.credential.cert(serviceAccount),
      databaseURL: config.firebaseDatabaseUrl,
    },
    appName
  )

  const db = firebaseApp.database()
  const rootPrefix = 'ai_scheduling_4'

  function docRef(col, id) {
    return db.ref(`${rootPrefix}/collections/${encodeKey(col)}/${encodeKey(id)}`)
  }

  function colRef(col) {
    return db.ref(`${rootPrefix}/collections/${encodeKey(col)}`)
  }

  function idxRef(col, key) {
    return db.ref(`${rootPrefix}/indexes/${encodeKey(col)}/${encodeKey(key)}`)
  }

  return {
    adapter: 'firebase',
    async get(col, id) {
      const snap = await docRef(col, id).get()
      if (!snap.exists()) return null
      const wrapped = snap.val()
      if (!wrapped || typeof wrapped.payloadJson !== 'string') return null
      return JSON.parse(wrapped.payloadJson)
    },
    async set(col, id, data) {
      const payloadJson = JSON.stringify(data)
      await docRef(col, id).set({
        payloadJson,
        updatedAt: new Date().toISOString(),
      })
      return JSON.parse(payloadJson)
    },
    async delete(col, id) {
      await docRef(col, id).remove()
      return true
    },
    async list(col, predicate = null) {
      const snap = await colRef(col).get()
      if (!snap.exists()) return []
      const rawMap = snap.val() || {}
      const out = []
      for (const wrapped of Object.values(rawMap)) {
        if (!wrapped || typeof wrapped.payloadJson !== 'string') continue
        const parsed = JSON.parse(wrapped.payloadJson)
        if (!predicate || predicate(parsed)) out.push(parsed)
      }
      return out
    },
    async getIndex(col, key) {
      const snap = await idxRef(col, key).get()
      if (!snap.exists()) return null
      const wrapped = snap.val()
      if (!wrapped || typeof wrapped.payloadJson !== 'string') return null
      return JSON.parse(wrapped.payloadJson)
    },
    async setIndex(col, key, val) {
      const payloadJson = JSON.stringify(val)
      await idxRef(col, key).set({
        payloadJson,
        updatedAt: new Date().toISOString(),
      })
      return JSON.parse(payloadJson)
    },
    async deleteIndex(col, key) {
      await idxRef(col, key).remove()
      return true
    },
    async close() {
      await firebaseApp.delete()
    },
  }
}

export function createStore(config) {
  if (config.dbAdapter === 'firebase') {
    return createFirebaseStore(config)
  }
  return createMemoryStore()
}
