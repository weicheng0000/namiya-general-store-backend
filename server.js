import { createServer } from 'node:http'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import mysql from 'mysql2/promise'

const PORT = Number(process.env.PORT || 3001)
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'namiya-admin-token'
const DB_HOST = process.env.DB_HOST || '127.0.0.1'
const DB_PORT = Number(process.env.DB_PORT || 3306)
const DB_USER = process.env.DB_USER || 'root'
const DB_PASSWORD = process.env.DB_PASSWORD || ''
const DB_NAME = process.env.DB_NAME || 'namiya_store'
const DB_SOCKET = process.env.DB_SOCKET || ''
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || ''
const DEFAULT_ADMIN_ACCOUNT = process.env.DEFAULT_ADMIN_ACCOUNT || 'weicheng'
const DEFAULT_ADMIN_PASSWORD = process.env.DEFAULT_ADMIN_PASSWORD || 'Welson910524941020'
const pool = mysql.createPool({
  host: DB_HOST,
  port: DB_PORT,
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  ...(DB_SOCKET ? { socketPath: DB_SOCKET } : {}),
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: true,
})

async function ensureDatabase() {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(36) PRIMARY KEY,
      account_name VARCHAR(100) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      created_at DATETIME NOT NULL
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `)

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS admins (
      id VARCHAR(36) PRIMARY KEY,
      account_name VARCHAR(100) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      created_at DATETIME NOT NULL
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `)

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS letters (
      id VARCHAR(36) PRIMARY KEY,
      account_name VARCHAR(100) NULL,
      content TEXT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'received',
      reply TEXT NULL,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      user_last_seen_at DATETIME NULL,
      reply_updated_at DATETIME NULL,
      created_at DATETIME NOT NULL,
      replied_at DATETIME NULL,
      deleted_at DATETIME NULL
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `)

  const [columns] = await pool.query(
    `SHOW COLUMNS FROM letters LIKE 'account_name'`
  )

  if (columns.length === 0) {
    await pool.execute(`
      ALTER TABLE letters
      ADD COLUMN account_name VARCHAR(100) NULL AFTER id
    `)
  }

  const [isReadColumn] = await pool.query(
    `SHOW COLUMNS FROM letters LIKE 'is_read'`
  )

  if (isReadColumn.length === 0) {
    await pool.execute(`
      ALTER TABLE letters
      ADD COLUMN is_read BOOLEAN NOT NULL DEFAULT FALSE AFTER reply
    `)
  }

  const [lastSeenColumn] = await pool.query(
    `SHOW COLUMNS FROM letters LIKE 'user_last_seen_at'`
  )

  if (lastSeenColumn.length === 0) {
    await pool.execute(`
      ALTER TABLE letters
      ADD COLUMN user_last_seen_at DATETIME NULL AFTER is_read
    `)
  }

  const [replyUpdatedColumn] = await pool.query(
    `SHOW COLUMNS FROM letters LIKE 'reply_updated_at'`
  )

  if (replyUpdatedColumn.length === 0) {
    await pool.execute(`
      ALTER TABLE letters
      ADD COLUMN reply_updated_at DATETIME NULL AFTER user_last_seen_at
    `)
  }

  const [deletedAtColumn] = await pool.query(
    `SHOW COLUMNS FROM letters LIKE 'deleted_at'`
  )

  if (deletedAtColumn.length === 0) {
    await pool.execute(`
      ALTER TABLE letters
      ADD COLUMN deleted_at DATETIME NULL AFTER replied_at
    `)
  }

  await ensureDefaultAdmin()
}

function getCorsOrigin(req) {
  if (!FRONTEND_ORIGIN) {
    return '*'
  }

  const requestOrigin = req?.headers?.origin || ''
  return requestOrigin === FRONTEND_ORIGIN ? FRONTEND_ORIGIN : FRONTEND_ORIGIN
}

function sendJson(res, statusCode, payload) {
  const corsOrigin = getCorsOrigin(res.req)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  })
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const chunks = []

  for await (const chunk of req) {
    chunks.push(chunk)
  }

  if (chunks.length === 0) {
    return {}
  }

  const raw = Buffer.concat(chunks).toString('utf8')
  return JSON.parse(raw)
}

function notFound(res) {
  sendJson(res, 404, { message: 'Not found.' })
}

function unauthorized(res) {
  sendJson(res, 401, { message: 'Unauthorized.' })
}

function badRequest(res, message) {
  sendJson(res, 400, { message })
}

function requireAdmin(req, res) {
  const authHeader = req.headers.authorization || ''
  const token = authHeader.replace('Bearer ', '')

  if (token !== ADMIN_TOKEN) {
    unauthorized(res)
    return false
  }

  return true
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const derivedKey = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derivedKey}`
}

function verifyPassword(password, storedHash) {
  const [salt, originalHash] = String(storedHash || '').split(':')

  if (!salt || !originalHash) {
    return false
  }

  const incomingHash = scryptSync(password, salt, 64)
  const savedHash = Buffer.from(originalHash, 'hex')

  if (incomingHash.length !== savedHash.length) {
    return false
  }

  return timingSafeEqual(incomingHash, savedHash)
}

async function ensureDefaultAdmin() {
  const [rows] = await pool.execute(
    `SELECT id FROM admins WHERE account_name = ? LIMIT 1`,
    [DEFAULT_ADMIN_ACCOUNT]
  )

  if (rows.length > 0) {
    return
  }

  await pool.execute(
    `INSERT INTO admins (id, account_name, password_hash, created_at)
     VALUES (?, ?, ?, ?)`,
    [
      randomUUID(),
      DEFAULT_ADMIN_ACCOUNT,
      hashPassword(DEFAULT_ADMIN_PASSWORD),
      new Date(),
    ]
  )
}

async function findUserByAccount(accountName) {
  const [rows] = await pool.execute(
    `SELECT id, account_name, password_hash
     FROM users
     WHERE account_name = ?
     LIMIT 1`,
    [accountName]
  )

  return rows[0] || null
}

async function findAdminByAccount(accountName) {
  const [rows] = await pool.execute(
    `SELECT id, account_name, password_hash
     FROM admins
     WHERE account_name = ?
     LIMIT 1`,
    [accountName]
  )

  return rows[0] || null
}

async function findAccountOwner(accountName) {
  const admin = await findAdminByAccount(accountName)

  if (admin) {
    return { role: 'admin', account: admin }
  }

  const user = await findUserByAccount(accountName)

  if (user) {
    return { role: 'user', account: user }
  }

  return null
}

function mapLetterRow(letter) {
  return {
    id: letter.id,
    accountName: letter.account_name || null,
    content: letter.content,
    status: letter.status,
    createdAt: new Date(letter.created_at).toISOString(),
    repliedAt: letter.replied_at ? new Date(letter.replied_at).toISOString() : null,
    reply: letter.reply || null,
    isRead: Boolean(letter.is_read),
    userLastSeenAt: letter.user_last_seen_at ? new Date(letter.user_last_seen_at).toISOString() : null,
    replyUpdatedAt: letter.reply_updated_at ? new Date(letter.reply_updated_at).toISOString() : null,
    deletedAt: letter.deleted_at ? new Date(letter.deleted_at).toISOString() : null,
  }
}

async function getLetters() {
  const [rows] = await pool.execute(
    `SELECT id, account_name, content, status, reply, is_read, user_last_seen_at,
            reply_updated_at, created_at, replied_at, deleted_at
     FROM letters
     WHERE deleted_at IS NULL
     ORDER BY created_at DESC`
  )

  return rows.map(mapLetterRow)
}

async function getLettersByAccountName(accountName) {
  const [rows] = await pool.execute(
    `SELECT id, account_name, content, status, reply, is_read, user_last_seen_at,
            reply_updated_at, created_at, replied_at, deleted_at
     FROM letters
     WHERE account_name = ?
       AND deleted_at IS NULL
     ORDER BY created_at DESC`,
    [accountName]
  )

  return rows.map(mapLetterRow)
}

async function getLetterById(letterId) {
  const [rows] = await pool.execute(
    `SELECT id, account_name, content, status, reply, is_read, user_last_seen_at,
            reply_updated_at, created_at, replied_at, deleted_at
     FROM letters
     WHERE id = ?`,
    [letterId]
  )

  return rows[0] ? mapLetterRow(rows[0]) : null
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`)

  if (req.method === 'OPTIONS') {
    sendJson(res, 200, { ok: true })
    return
  }

  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      const body = await readJsonBody(req)
      const account = String(body.account || '').trim()
      const password = String(body.password || '')
      const admin = await findAdminByAccount(account)

      if (admin && verifyPassword(password, admin.password_hash)) {
        sendJson(res, 200, {
          message: 'Login successful.',
          accountName: admin.account_name,
          token: ADMIN_TOKEN,
        })
        return
      }

      unauthorized(res)
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/register') {
      const body = await readJsonBody(req)
      const account = String(body.account || '').trim()
      const password = String(body.password || '')

      if (!account) {
        badRequest(res, 'Account name is required.')
        return
      }

      if (password.length < 8) {
        badRequest(res, 'Password must be at least 8 characters.')
        return
      }

      const existingAccount = await findAccountOwner(account)

      if (existingAccount) {
        badRequest(res, 'This account name is already in use.')
        return
      }

      await pool.execute(
        `INSERT INTO users (id, account_name, password_hash, created_at)
         VALUES (?, ?, ?, ?)`,
        [randomUUID(), account, hashPassword(password), new Date()]
      )

      sendJson(res, 201, {
        message: 'Register successful.',
        accountName: account,
      })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/login') {
      const body = await readJsonBody(req)
      const account = String(body.account || '').trim()
      const password = String(body.password || '')
      const user = await findUserByAccount(account)

      if (user && verifyPassword(password, user.password_hash)) {
        sendJson(res, 200, {
          message: 'Login successful.',
          accountName: user.account_name,
        })
        return
      }

      unauthorized(res)
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/letters') {
      const body = await readJsonBody(req)
      const accountName = String(body.accountName || '').trim()
      const content = String(body.content || '').trim()

      if (!content) {
        badRequest(res, 'Letter content is required.')
        return
      }

      const letterId = randomUUID()
      const createdAt = new Date()

      await pool.execute(
        `INSERT INTO letters (
           id, account_name, content, status, reply, is_read, user_last_seen_at,
           reply_updated_at, created_at, replied_at, deleted_at
         )
         VALUES (?, ?, ?, 'received', NULL, FALSE, NULL, NULL, ?, NULL, NULL)`,
        [letterId, accountName || null, content, createdAt]
      )

      const savedLetter = await getLetterById(letterId)

      sendJson(res, 201, {
        message: 'Letter received.',
        letter: savedLetter,
      })
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/letters/history') {
      const accountName = String(url.searchParams.get('accountName') || '').trim()

      if (!accountName) {
        badRequest(res, 'Account name is required.')
        return
      }

      const letters = await getLettersByAccountName(accountName)
      sendJson(res, 200, { letters })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/letters/read') {
      const body = await readJsonBody(req)
      const accountName = String(body.accountName || '').trim()
      const letterIds = Array.isArray(body.letterIds)
        ? body.letterIds.map((id) => String(id || '').trim()).filter(Boolean)
        : []

      if (!accountName) {
        badRequest(res, 'Account name is required.')
        return
      }

      if (!letterIds.length) {
        badRequest(res, 'At least one letter id is required.')
        return
      }

      const placeholders = letterIds.map(() => '?').join(', ')
      const seenAt = new Date()

      await pool.execute(
        `UPDATE letters
         SET is_read = TRUE, user_last_seen_at = ?
         WHERE account_name = ?
           AND id IN (${placeholders})
           AND deleted_at IS NULL`,
        [seenAt, accountName, ...letterIds]
      )

      const letters = await getLettersByAccountName(accountName)
      sendJson(res, 200, {
        message: 'Reply status updated.',
        letters,
      })
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/admin/letters') {
      if (!requireAdmin(req, res)) {
        return
      }

      const letters = await getLetters()
      sendJson(res, 200, { letters })
      return
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/admin/letters/')) {
      if (!requireAdmin(req, res)) {
        return
      }

      const parts = url.pathname.split('/').filter(Boolean)
      const letterId = parts[3]
      const action = parts[4]

      if (!letterId || !action) {
        notFound(res)
        return
      }

      const existingLetter = await getLetterById(letterId)

      if (!existingLetter) {
        notFound(res)
        return
      }

      if (action === 'reply') {
        const body = await readJsonBody(req)
        const reply = String(body.reply || '').trim()

        if (!reply) {
          badRequest(res, 'Reply content is required.')
          return
        }

        await pool.execute(
          `UPDATE letters
           SET reply = ?, status = 'replied', replied_at = ?, reply_updated_at = ?,
               is_read = FALSE, user_last_seen_at = NULL
           WHERE id = ?`,
          [reply, new Date(), new Date(), letterId]
        )

        const updatedLetter = await getLetterById(letterId)

        sendJson(res, 200, {
          message: 'Reply saved.',
          letter: updatedLetter,
        })
        return
      }

      if (action !== 'archive') {
        notFound(res)
        return
      }

      if (!existingLetter || existingLetter.deletedAt) {
        notFound(res)
        return
      }

      await pool.execute(
        `UPDATE letters
         SET deleted_at = ?
         WHERE id = ?`,
        [new Date(), letterId]
      )

      sendJson(res, 200, {
        message: 'Letter archived.',
      })
      return
    }

    notFound(res)
  } catch (error) {
    if (error instanceof SyntaxError) {
      badRequest(res, 'Invalid JSON body.')
      return
    }

    sendJson(res, 500, {
      message: 'Server error.',
      error: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

await ensureDatabase()

server.listen(PORT, () => {
  console.log(`Namiya backend running at http://localhost:${PORT}`)
})

process.on('SIGINT', async () => {
  await pool.end()
  process.exit(0)
})

process.on('SIGTERM', async () => {
  await pool.end()
  process.exit(0)
})
