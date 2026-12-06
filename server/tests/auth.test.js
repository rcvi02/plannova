import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import mongoose from 'mongoose'

// Configure isolated test environment before importing app/token helpers
process.env.NODE_ENV = 'test'
process.env.JWT_SECRET = 'test_access_secret_at_least_32_characters_long_123'
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_different_32_characters_long_456'
process.env.JWT_EXPIRES_IN = '15m'
process.env.JWT_REFRESH_EXPIRES_IN = '30d'
process.env.CLIENT_URL = 'http://localhost:5173'

const TEST_DB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/plannova_auth_test'

const {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} = await import('../src/utils/generateToken.js')
const { getRefreshCookieOptions } = await import('../src/utils/cookies.js')
const { default: app } = await import('../src/app.js')
const { default: User } = await import('../src/models/User.js')
const { default: Task } = await import('../src/models/Task.js')
const { default: RefreshToken } = await import('../src/models/RefreshToken.js')

test('JWT access and refresh tokens use independent secrets and types', () => {
  const userId = new mongoose.Types.ObjectId().toString()
  const access = generateAccessToken(userId)
  const refresh = generateRefreshToken(userId)

  const decodedAccess = verifyAccessToken(access)
  assert.equal(decodedAccess.id, userId)
  assert.equal(decodedAccess.type, 'access')

  const decodedRefresh = verifyRefreshToken(refresh)
  assert.equal(decodedRefresh.id, userId)
  assert.equal(decodedRefresh.type, 'refresh')
  assert.ok(decodedRefresh.jti)

  // Access token must fail refresh verification and vice versa
  assert.throws(() => verifyRefreshToken(access))
  assert.throws(() => verifyAccessToken(refresh))
})

test('Refresh cookie options enforce HttpOnly and SameSite=None in production', () => {
  const prevEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  const prodOpts = getRefreshCookieOptions()
  assert.equal(prodOpts.httpOnly, true)
  assert.equal(prodOpts.secure, true)
  assert.equal(prodOpts.sameSite, 'none')
  assert.equal(prodOpts.path, '/api/auth')
  process.env.NODE_ENV = prevEnv
})

// Integration tests against isolated test database
let dbAvailable = false
let server
let baseUrl

test.before(async () => {
  try {
    await mongoose.connect(TEST_DB_URI, { serverSelectionTimeoutMS: 3000 })
    dbAvailable = true
    await Promise.all([
      User.deleteMany({}),
      Task.deleteMany({}),
      RefreshToken.deleteMany({}),
    ])
    server = http.createServer(app)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    baseUrl = `http://127.0.0.1:${port}`
  } catch {
    dbAvailable = false
  }
})

test.after(async () => {
  if (dbAvailable) {
    await Promise.all([
      User.deleteMany({}),
      Task.deleteMany({}),
      RefreshToken.deleteMany({}),
    ])
    await mongoose.disconnect()
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve))
  }
})

const extractCookie = (res) => {
  const setCookie = res.headers.get('set-cookie')
  if (!setCookie) return null
  return setCookie.split(';')[0]
}

test('Full auth lifecycle: register, duplicate, login, protected, refresh rotation, reuse detection, logout, isolation', async (t) => {
  if (!dbAvailable) {
    t.skip('Local MongoDB not reachable from this environment')
    return
  }

  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`)
  assert.equal(healthRes.status, 200)
  const healthBody = await healthRes.json()
  assert.equal(healthBody.success, true)
  assert.equal(healthBody.database, 'connected')

  // 2. Register new user (attempting role: 'admin' must be ignored)
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Student',
      email: 'student1@example.com',
      password: 'Password@123',
      role: 'admin',
    }),
  })
  assert.equal(regRes.status, 201)
  const regBody = await regRes.json()
  assert.ok(regBody.data.token)
  assert.equal(regBody.data.user.role, 'user')
  assert.equal(regBody.data.user.password, undefined)
  const cookie1 = extractCookie(regRes)
  assert.ok(cookie1 && cookie1.startsWith('plannova_refresh_token='))

  // 3. Register duplicate email -> 409
  const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Student',
      email: 'student1@example.com',
      password: 'Password@123',
    }),
  })
  assert.equal(dupRes.status, 409)

  // 4. Login with wrong password -> 401
  const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'student1@example.com', password: 'WrongPassword' }),
  })
  assert.equal(badLogin.status, 401)

  // 5. Login with correct credentials -> 200
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'student1@example.com', password: 'Password@123' }),
  })
  assert.equal(loginRes.status, 200)
  const loginBody = await loginRes.json()
  const accessToken = loginBody.data.token
  const loginCookie = extractCookie(loginRes)
  assert.ok(accessToken)
  assert.ok(loginCookie)

  // 6. Access protected route without token -> 401
  const noTokRes = await fetch(`${baseUrl}/api/auth/me`)
  assert.equal(noTokRes.status, 401)

  // 7. Access protected route with invalid token -> 401
  const badTokRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: 'Bearer invalid.jwt.token' },
  })
  assert.equal(badTokRes.status, 401)

  // 8. Access protected route with valid token -> 200
  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  assert.equal(meRes.status, 200)

  // 9. Refresh token rotation -> 200 + new cookie
  const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: loginCookie },
  })
  assert.equal(refreshRes.status, 200)
  const refreshBody = await refreshRes.json()
  assert.ok(refreshBody.data.token)
  const rotatedCookie = extractCookie(refreshRes)
  assert.ok(rotatedCookie)
  assert.notEqual(rotatedCookie, loginCookie)

  // 10. Reuse of old (revoked) refresh token -> 401 & revokes active sessions
  const reuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: loginCookie },
  })
  assert.equal(reuseRes.status, 401)

  // Rotated cookie must also now be revoked because reuse was detected
  const postReuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: rotatedCookie },
  })
  assert.equal(postReuseRes.status, 401)

  // 11. Forgot password must not leak OTP in response
  const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'student1@example.com' }),
  })
  assert.equal(forgotRes.status, 200)
  const forgotBody = await forgotRes.json()
  assert.equal(forgotBody.data?.otp, undefined)

  // 12. Logout revokes session
  const loginRes2 = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'student1@example.com', password: 'Password@123' }),
  })
  const cookie2 = extractCookie(loginRes2)
  const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie2 },
  })
  assert.equal(logoutRes.status, 200)

  const afterLogoutRefresh = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: cookie2 },
  })
  assert.equal(afterLogoutRefresh.status, 401)

  // 13. User data isolation: User B cannot access User A's task
  const userA = await User.findOne({ email: 'student1@example.com' })
  const taskA = await Task.create({ user: userA._id, title: 'Private Task A' })

  const regB = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Student Two',
      email: 'student2@example.com',
      password: 'Password@123',
    }),
  })
  const tokenB = (await regB.json()).data.token
  const getTaskAsB = await fetch(`${baseUrl}/api/tasks/${taskA._id}`, {
    headers: { Authorization: `Bearer ${tokenB}` },
  })
  assert.ok([403, 404].includes(getTaskAsB.status))
})
