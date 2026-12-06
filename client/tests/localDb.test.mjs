import test from 'node:test'
import assert from 'node:assert/strict'

// Minimal localStorage polyfill for Node test runner
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
}

const { localDbAdapter } = await import('../src/utils/localDb.js')

test('LocalDB: register, duplicate check, login, password verify, CRUD isolation, demo login, logout', async () => {
  localStorage.clear()

  // 1. Register new user
  const regRes = await localDbAdapter({
    method: 'post',
    url: '/auth/register',
    data: { name: 'Riya Patel', email: 'riya@example.com', password: 'Password@123' },
  })
  assert.equal(regRes.status, 201)
  const token1 = regRes.data.data.token
  assert.ok(token1)
  assert.equal(regRes.data.data.user.passwordHash, undefined)

  // 2. Duplicate email -> 409
  await assert.rejects(
    () =>
      localDbAdapter({
        method: 'post',
        url: '/auth/register',
        data: { name: 'Riya 2', email: 'riya@example.com', password: 'Password@123' },
      }),
    (err) => err.response?.status === 409
  )

  // 3. Wrong password -> 401
  await assert.rejects(
    () =>
      localDbAdapter({
        method: 'post',
        url: '/auth/login',
        data: { email: 'riya@example.com', password: 'WrongPassword' },
      }),
    (err) => err.response?.status === 401
  )

  // 4. Correct login -> 200
  const loginRes = await localDbAdapter({
    method: 'post',
    url: '/auth/login',
    data: { email: 'riya@example.com', password: 'Password@123' },
  })
  assert.equal(loginRes.status, 200)
  const riyaToken = loginRes.data.data.token

  // 5. Create subject & task as Riya
  const subRes = await localDbAdapter({
    method: 'post',
    url: '/subjects',
    headers: { Authorization: `Bearer ${riyaToken}` },
    data: { name: 'Physics' },
  })
  assert.equal(subRes.status, 201)
  const subjectId = subRes.data.data.subject._id

  const getSubs = await localDbAdapter({
    method: 'get',
    url: '/subjects',
    headers: { Authorization: `Bearer ${riyaToken}` },
  })
  assert.equal(getSubs.data.data.subjects.length, 1)

  // 6. Quick Demo Login auto-seeds demo user & data, isolated from Riya
  const demoRes = await localDbAdapter({
    method: 'post',
    url: '/auth/login',
    data: { email: 'demo@plannova.com', password: 'password123' },
  })
  assert.equal(demoRes.status, 200)
  const demoToken = demoRes.data.data.token

  const demoSubs = await localDbAdapter({
    method: 'get',
    url: '/subjects',
    headers: { Authorization: `Bearer ${demoToken}` },
  })
  assert.equal(demoSubs.data.data.subjects.length, 3)
  assert.ok(!demoSubs.data.data.subjects.some((s) => s._id === subjectId))

  // 7. Logout revokes session token
  await localDbAdapter({
    method: 'post',
    url: '/auth/logout',
    headers: { Authorization: `Bearer ${riyaToken}` },
  })
  await assert.rejects(
    () =>
      localDbAdapter({
        method: 'get',
        url: '/auth/me',
        headers: { Authorization: `Bearer ${riyaToken}` },
      }),
    (err) => err.response?.status === 401
  )
})
