/**
 * Client-side Local Database Adapter (browser localStorage + Web Crypto).
 * Stores all user accounts (salted SHA-256 password hashes) and user-scoped
 * study data directly in the user's browser — no external database required.
 */

const USERS_KEY = 'plannova_db_users'
const SESSIONS_KEY = 'plannova_db_sessions'
const DATA_PREFIX = 'plannova_db_data_'

const genId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 24)
    : `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`

const toHex = (buffer) =>
  Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

const hashPassword = async (password, salt) => {
  const data = new TextEncoder().encode(`${salt}:${password}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return toHex(digest)
}

const readJson = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

const writeJson = (key, value) => {
  localStorage.setItem(key, JSON.stringify(value))
}

const getUsers = () => readJson(USERS_KEY, [])
const saveUsers = (users) => writeJson(USERS_KEY, users)
const getSessions = () => readJson(SESSIONS_KEY, {})
const saveSessions = (sessions) => writeJson(SESSIONS_KEY, sessions)

const getUserData = (userId) =>
  readJson(`${DATA_PREFIX}${userId}`, {
    subjects: [],
    tasks: [],
    exams: [],
    studySessions: [],
    goals: [],
    habits: [],
    notes: [],
    revisions: [],
  })

const saveUserData = (userId, data) => writeJson(`${DATA_PREFIX}${userId}`, data)

const toPublicUser = (user) => {
  const { passwordHash, passwordSalt, resetOtp, resetOtpExpire, ...pub } = user
  return pub
}

const createSession = (userId) => {
  const token = `plannova_local_${genId()}_${genId()}`
  const sessions = getSessions()
  sessions[token] = { userId, createdAt: Date.now() }
  saveSessions(sessions)
  return token
}

const seedDemoData = (userId) => {
  const today = new Date().toISOString().split('T')[0]
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0]
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]

  const s1Id = genId()
  const s2Id = genId()
  const s3Id = genId()

  saveUserData(userId, {
    subjects: [
      { _id: s1Id, id: s1Id, name: 'Data Structures', color: '#0EA5E9', icon: 'Database', priority: 'high', studyHours: 24, totalChapters: 8, completedChapters: 5 },
      { _id: s2Id, id: s2Id, name: 'Algorithms', color: '#10B981', icon: 'Code', priority: 'high', studyHours: 18, totalChapters: 10, completedChapters: 4 },
      { _id: s3Id, id: s3Id, name: 'Machine Learning', color: '#8B5CF6', icon: 'Brain', priority: 'medium', studyHours: 12, totalChapters: 6, completedChapters: 2 },
    ],
    tasks: [
      { _id: genId(), title: 'Implement Binary Search Tree', subject: s1Id, priority: 'high', status: 'pending', dueDate: today, estimatedTime: 60 },
      { _id: genId(), title: 'Review Graph Algorithms', subject: s2Id, priority: 'medium', status: 'completed', dueDate: today, estimatedTime: 45, completedAt: new Date().toISOString() },
      { _id: genId(), title: 'Neural Networks Assignment', subject: s3Id, priority: 'high', status: 'pending', dueDate: tomorrow, estimatedTime: 90 },
    ],
    studySessions: [
      { _id: genId(), subject: s1Id, topic_description: 'Trees & BST', date: today, duration: 120, focusRating: 4, notes: 'Felt very productive' },
      { _id: genId(), subject: s2Id, topic_description: 'Dynamic Programming', date: today, duration: 90, focusRating: 5, notes: 'Grasped memoization' },
    ],
    habits: [
      { _id: genId(), name: 'LeetCode Daily', icon: 'Code', color: '#7C3AED', frequency: 'daily', currentStreak: 12, longestStreak: 15, completedDates: [today] },
      { _id: genId(), name: 'Focus Study 2h', icon: 'Sun', color: '#10B981', frequency: 'daily', currentStreak: 15, longestStreak: 15, completedDates: [today] },
    ],
    goals: [
      { _id: genId(), title: 'Master Dynamic Programming', goalType: 'subject', subject: s2Id, targetValue: 50, current: 20, unit: 'problems', targetDate: nextWeek, priority: 'high' },
      { _id: genId(), title: 'Study 20 Hours This Week', goalType: 'weekly', targetValue: 20, current: 8, unit: 'hours', targetDate: nextWeek, priority: 'medium' },
    ],
    exams: [
      { _id: genId(), name: 'Algorithms Mid-Term', subject: s2Id, date: nextWeek, totalMarks: 100, targetMarks: 85, preparationProgress: 60, syllabusTopics: [] },
    ],
    notes: [
      { _id: genId(), title: 'Dynamic Programming Patterns', content: 'Memoization vs Tabulation notes', tags: ['algorithms', 'dp'], pinned: true, favorite: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    ],
    revisions: [
      { _id: genId(), topic: 'Binary Search Trees', subject: s1Id, revisionNumber: 1, confidence: 3, status: 'due', dueDate: today },
    ],
  })
}

const makeResponse = (config, status, data) => ({
  data,
  status,
  statusText: status >= 200 && status < 300 ? 'OK' : 'Error',
  headers: {},
  config,
})

const rejectWith = (config, status, message) => {
  const err = new Error(message)
  err.config = config
  err.response = makeResponse(config, status, { success: false, message })
  return Promise.reject(err)
}

const COLLECTION_ROUTES = [
  { path: 'subjects', key: 'subjects', singular: 'subject', plural: 'subjects' },
  { path: 'tasks', key: 'tasks', singular: 'task', plural: 'tasks' },
  { path: 'exams', key: 'exams', singular: 'exam', plural: 'exams' },
  { path: 'study-sessions', key: 'studySessions', singular: 'session', plural: 'sessions' },
  { path: 'goals', key: 'goals', singular: 'goal', plural: 'goals' },
  { path: 'habits', key: 'habits', singular: 'habit', plural: 'habits' },
  { path: 'notes', key: 'notes', singular: 'note', plural: 'notes' },
  { path: 'revisions', key: 'revisions', singular: 'revision', plural: 'revisions' },
]

export async function localDbAdapter(config) {
  const method = (config.method || 'get').toLowerCase()
  const rawUrl = (config.url || '').split('?')[0].replace(/^\/+/, '')
  const path = rawUrl.startsWith('api/') ? rawUrl.slice(4) : rawUrl
  const body =
    typeof config.data === 'string'
      ? JSON.parse(config.data || '{}')
      : config.data || {}

  const authHeader = config.headers?.Authorization || config.headers?.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : localStorage.getItem('token')

  const getCurrentUser = () => {
    if (!token) return null
    const sessions = getSessions()
    const sess = sessions[token]
    if (!sess) return null
    return getUsers().find((u) => u._id === sess.userId) || null
  }

  // ── Health ──
  if (method === 'get' && path === 'health') {
    return makeResponse(config, 200, { success: true, message: 'Plannova Local DB is ready', mode: 'browser-local' })
  }

  // ── Auth: Register ──
  if (method === 'post' && path === 'auth/register') {
    const name = (body.name || '').trim()
    const email = (body.email || '').trim().toLowerCase()
    const password = body.password || ''

    if (name.length < 2) return rejectWith(config, 400, 'Name must be at least 2 characters.')
    if (!/^\S+@\S+\.\S+$/.test(email)) return rejectWith(config, 400, 'Please enter a valid email address.')
    if (password.length < 8) return rejectWith(config, 400, 'Password must be at least 8 characters.')

    const users = getUsers()
    if (users.some((u) => u.email === email)) {
      return rejectWith(config, 409, 'An account with this email already exists.')
    }

    const salt = genId()
    const passwordHash = await hashPassword(password, salt)
    const userId = genId()
    const newUser = {
      _id: userId,
      id: userId,
      name,
      email,
      passwordHash,
      passwordSalt: salt,
      role: 'user',
      course: body.course || '',
      college: body.college || '',
      semester: '',
      timezone: 'Asia/Kolkata',
      dailyStudyGoal: 360,
      preferredStudyStartTime: '08:00',
      preferredStudyEndTime: '22:00',
      themePreference: 'system',
      streak: 0,
      longestStreak: 0,
      totalStudyMinutes: 0,
      emailVerified: true,
      createdAt: new Date().toISOString(),
    }

    users.push(newUser)
    saveUsers(users)
    saveUserData(userId, getUserData(userId))
    const sessionToken = createSession(userId)

    return makeResponse(config, 201, {
      success: true,
      message: 'Account created successfully! Welcome to Plannova.',
      data: { token: sessionToken, user: toPublicUser(newUser) },
    })
  }

  // ── Auth: Login ──
  if (method === 'post' && path === 'auth/login') {
    const email = (body.email || '').trim().toLowerCase()
    const password = body.password || ''

    if (!email || !password) {
      return rejectWith(config, 400, 'Email and password are required.')
    }

    let users = getUsers()
    let user = users.find((u) => u.email === email)

    // Auto-create Demo Student on first Quick Demo Login
    if (!user && email === 'demo@plannova.com' && password === 'password123') {
      const salt = genId()
      const passwordHash = await hashPassword(password, salt)
      const demoId = genId()
      user = {
        _id: demoId,
        id: demoId,
        name: 'Demo Student',
        email: 'demo@plannova.com',
        passwordHash,
        passwordSalt: salt,
        role: 'user',
        course: 'B.Tech Computer Science',
        college: 'Plannova University',
        semester: '6th',
        timezone: 'Asia/Kolkata',
        dailyStudyGoal: 360,
        streak: 15,
        longestStreak: 21,
        totalStudyMinutes: 4500,
        emailVerified: true,
        createdAt: new Date().toISOString(),
      }
      users.push(user)
      saveUsers(users)
      seedDemoData(demoId)
    }

    if (!user) {
      return rejectWith(config, 401, 'Invalid email or password.')
    }

    const candidateHash = await hashPassword(password, user.passwordSalt)
    if (candidateHash !== user.passwordHash) {
      return rejectWith(config, 401, 'Invalid email or password.')
    }

    const sessionToken = createSession(user._id)
    return makeResponse(config, 200, {
      success: true,
      message: 'Logged in successfully.',
      data: { token: sessionToken, user: toPublicUser(user) },
    })
  }

  // ── Auth: Logout ──
  if (method === 'post' && path === 'auth/logout') {
    if (token) {
      const sessions = getSessions()
      delete sessions[token]
      saveSessions(sessions)
    }
    return makeResponse(config, 200, { success: true, message: 'Logged out successfully.' })
  }

  // ── Auth: Me ──
  if (method === 'get' && path === 'auth/me') {
    const user = getCurrentUser()
    if (!user) return rejectWith(config, 401, 'Not authorized.')
    return makeResponse(config, 200, {
      success: true,
      message: 'User retrieved.',
      data: { user: toPublicUser(user) },
    })
  }

  // ── Auth: Update Profile ──
  if (method === 'put' && path === 'auth/profile') {
    const user = getCurrentUser()
    if (!user) return rejectWith(config, 401, 'Not authorized.')

    const allowed = [
      'name', 'course', 'college', 'semester', 'timezone',
      'dailyStudyGoal', 'preferredStudyStartTime', 'preferredStudyEndTime',
      'themePreference', 'notificationPreferences',
    ]
    const users = getUsers()
    const idx = users.findIndex((u) => u._id === user._id)
    allowed.forEach((f) => {
      if (body[f] !== undefined) users[idx][f] = body[f]
    })
    saveUsers(users)
    return makeResponse(config, 200, {
      success: true,
      message: 'Profile updated.',
      data: { user: toPublicUser(users[idx]) },
    })
  }

  // ── Auth: Forgot / Reset Password (local browser-only) ──
  if (method === 'post' && path === 'auth/forgot-password') {
    return makeResponse(config, 200, {
      success: true,
      message: 'Local mode: use your browser account or create a new account.',
    })
  }

  // ── Protected Resource Collections ──
  const user = getCurrentUser()
  if (!user) return rejectWith(config, 401, 'Not authorized. Please login.')

  for (const col of COLLECTION_ROUTES) {
    if (path === col.path) {
      const db = getUserData(user._id)
      const list = db[col.key] || []

      if (method === 'get') {
        return makeResponse(config, 200, {
          success: true,
          data: { [col.plural]: list },
        })
      }

      if (method === 'post') {
        const id = genId()
        const item = {
          ...body,
          _id: id,
          id,
          user: user._id,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        list.unshift(item)
        db[col.key] = list
        saveUserData(user._id, db)
        return makeResponse(config, 201, {
          success: true,
          data: { [col.singular]: item },
        })
      }
    }

    if (path.startsWith(`${col.path}/`)) {
      const itemId = path.slice(col.path.length + 1)
      const db = getUserData(user._id)
      const list = db[col.key] || []
      const idx = list.findIndex((item) => (item._id || item.id) === itemId)

      if (idx === -1) return rejectWith(config, 404, 'Item not found.')

      if (method === 'get') {
        return makeResponse(config, 200, {
          success: true,
          data: { [col.singular]: list[idx] },
        })
      }

      if (method === 'put' || method === 'patch') {
        list[idx] = { ...list[idx], ...body, updatedAt: new Date().toISOString() }
        db[col.key] = list
        saveUserData(user._id, db)
        return makeResponse(config, 200, {
          success: true,
          data: { [col.singular]: list[idx] },
        })
      }

      if (method === 'delete') {
        list.splice(idx, 1)
        db[col.key] = list
        saveUserData(user._id, db)
        return makeResponse(config, 200, {
          success: true,
          message: 'Deleted successfully.',
        })
      }
    }
  }

  return rejectWith(config, 404, `Route ${method.toUpperCase()} /${path} not found.`)
}
