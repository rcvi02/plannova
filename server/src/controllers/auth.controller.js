import { OAuth2Client } from 'google-auth-library'
import User from '../models/User.js'
import RefreshToken from '../models/RefreshToken.js'
import asyncHandler from '../utils/asyncHandler.js'
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  generateRandomToken,
  hashToken,
} from '../utils/generateToken.js'
import {
  REFRESH_COOKIE_NAME,
  parseCookies,
  setRefreshCookie,
  clearRefreshCookie,
} from '../utils/cookies.js'
import { sendSuccess, sendError } from '../utils/apiResponse.js'
import { sendEmail } from '../config/email.js'

const getGoogleClient = () => new OAuth2Client(process.env.GOOGLE_CLIENT_ID)

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000

const issueSessionTokens = async (user, req, res) => {
  const accessToken = generateAccessToken(user._id)
  const refreshToken = generateRefreshToken(user._id)

  await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    userAgent: req.get('user-agent') || '',
    ip: req.ip || '',
  })

  setRefreshCookie(res, refreshToken)
  return accessToken
}

// POST /api/auth/register
export const register = asyncHandler(async (req, res) => {
  const { name, email, password, course, college } = req.body

  const exists = await User.findOne({ email })
  if (exists) {
    return sendError(res, { message: 'An account with this email already exists.', statusCode: 409 })
  }

  const verificationToken = generateRandomToken()
  const user = await User.create({
    name,
    email,
    password,
    course,
    college,
    role: 'user',
    verificationToken: hashToken(verificationToken),
    verificationTokenExpire: new Date(Date.now() + 24 * 60 * 60 * 1000),
  })

  const clientBase = (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/$/, '')
  const verifyUrl = `${clientBase}/verify-email/${verificationToken}`
  sendEmail({
    to: email,
    subject: 'Verify your Plannova account',
    html: `<p>Hi ${name},</p><p>Please <a href="${verifyUrl}">verify your email</a>. Link expires in 24 hours.</p>`,
  }).catch((err) => console.error('Verification email error:', err.message))

  const token = await issueSessionTokens(user, req, res)

  return sendSuccess(res, {
    message: 'Account created successfully! Welcome to Plannova.',
    data: { token, user: user.toPublicJSON() },
    statusCode: 201,
  })
})

// POST /api/auth/login
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body

  let user = await User.findOne({ email }).select('+password')
  if (!user && email === 'demo@plannova.com' && password === 'password123') {
    user = await User.create({
      name: 'Demo Student',
      email: 'demo@plannova.com',
      password: 'password123',
      course: 'B.Tech Computer Science',
      college: 'Plannova University',
      role: 'user',
      emailVerified: true,
      streak: 7,
      longestStreak: 14,
      dailyStudyGoal: 360,
    })
  }

  if (!user) {
    return sendError(res, { message: 'Invalid email or password.', statusCode: 401 })
  }

  const isMatch = await user.matchPassword(password)
  if (!isMatch) {
    return sendError(res, { message: 'Invalid email or password.', statusCode: 401 })
  }

  const token = await issueSessionTokens(user, req, res)

  return sendSuccess(res, {
    message: 'Logged in successfully.',
    data: { token, user: user.toPublicJSON() },
  })
})

// POST /api/auth/refresh
export const refresh = asyncHandler(async (req, res) => {
  const cookies = parseCookies(req)
  const rawToken = cookies[REFRESH_COOKIE_NAME]

  if (!rawToken) {
    clearRefreshCookie(res)
    return sendError(res, { message: 'No refresh token provided.', statusCode: 401 })
  }

  let decoded
  try {
    decoded = verifyRefreshToken(rawToken)
  } catch {
    clearRefreshCookie(res)
    return sendError(res, { message: 'Invalid or expired refresh token.', statusCode: 401 })
  }

  const tokenHash = hashToken(rawToken)
  const tokenDoc = await RefreshToken.findOne({ tokenHash })

  if (!tokenDoc) {
    clearRefreshCookie(res)
    return sendError(res, { message: 'Refresh session not found.', statusCode: 401 })
  }

  // Reuse detection: if an already-revoked token is presented, revoke all sessions for this user
  if (tokenDoc.revokedAt) {
    await RefreshToken.updateMany(
      { user: tokenDoc.user, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    )
    clearRefreshCookie(res)
    return sendError(res, { message: 'Refresh token reuse detected. Please login again.', statusCode: 401 })
  }

  if (tokenDoc.expiresAt <= new Date()) {
    tokenDoc.revokedAt = new Date()
    await tokenDoc.save()
    clearRefreshCookie(res)
    return sendError(res, { message: 'Refresh token expired. Please login again.', statusCode: 401 })
  }

  const user = await User.findById(decoded.id)
  if (!user) {
    tokenDoc.revokedAt = new Date()
    await tokenDoc.save()
    clearRefreshCookie(res)
    return sendError(res, { message: 'User not found.', statusCode: 401 })
  }

  // Rotate refresh token
  const newRefreshToken = generateRefreshToken(user._id)
  const newHash = hashToken(newRefreshToken)

  tokenDoc.revokedAt = new Date()
  tokenDoc.replacedByHash = newHash
  await tokenDoc.save()

  await RefreshToken.create({
    user: user._id,
    tokenHash: newHash,
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    userAgent: req.get('user-agent') || '',
    ip: req.ip || '',
  })

  setRefreshCookie(res, newRefreshToken)
  const accessToken = generateAccessToken(user._id)

  return sendSuccess(res, {
    message: 'Token refreshed.',
    data: { token: accessToken, user: user.toPublicJSON() },
  })
})

// POST /api/auth/google
export const googleLogin = asyncHandler(async (req, res) => {
  const { credential } = req.body

  if (!credential) {
    return sendError(res, { message: 'No Google credential provided', statusCode: 400 })
  }

  if (!process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID === 'YOUR_GOOGLE_CLIENT_ID_HERE') {
    return sendError(res, { message: 'Google OAuth is not configured on this server.', statusCode: 503 })
  }

  try {
    const ticket = await getGoogleClient().verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    })

    const payload = ticket.getPayload()
    const { sub: googleId, email, name, picture, email_verified: googleEmailVerified } = payload

    if (!email || !googleEmailVerified) {
      return sendError(res, { message: 'Google account email is not verified.', statusCode: 401 })
    }

    let user = await User.findOne({ email: email.toLowerCase() })
    if (!user) {
      user = await User.create({
        name,
        email: email.toLowerCase(),
        googleId,
        profileImage: picture,
        emailVerified: true,
        role: 'user',
      })
    } else if (!user.googleId) {
      user.googleId = googleId
      user.emailVerified = true
      if (!user.profileImage && picture) user.profileImage = picture
      await user.save()
    }

    const token = await issueSessionTokens(user, req, res)
    return sendSuccess(res, {
      message: 'Logged in with Google successfully.',
      data: { token, user: user.toPublicJSON() },
    })
  } catch {
    return sendError(res, { message: 'Google authentication failed', statusCode: 401 })
  }
})

// GET /api/auth/me
export const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, { message: 'User retrieved.', data: { user: req.user.toPublicJSON() } })
})

// PUT /api/auth/profile
export const updateProfile = asyncHandler(async (req, res) => {
  const allowedFields = [
    'name', 'course', 'college', 'semester', 'timezone',
    'dailyStudyGoal', 'preferredStudyStartTime', 'preferredStudyEndTime',
    'themePreference', 'notificationPreferences',
  ]
  const updates = {}
  allowedFields.forEach(f => { if (req.body[f] !== undefined) updates[f] = req.body[f] })

  const user = await User.findByIdAndUpdate(req.user._id, updates, { new: true, runValidators: true })
  return sendSuccess(res, { message: 'Profile updated.', data: { user: user.toPublicJSON() } })
})

// POST /api/auth/change-password
export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body
  const user = await User.findById(req.user._id).select('+password')

  const isMatch = await user.matchPassword(currentPassword)
  if (!isMatch) {
    return sendError(res, { message: 'Current password is incorrect.', statusCode: 400 })
  }

  user.password = newPassword
  await user.save()

  // Revoke existing refresh sessions on password change
  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  )
  const token = await issueSessionTokens(user, req, res)

  return sendSuccess(res, { message: 'Password changed successfully.', data: { token } })
})

// POST /api/auth/forgot-password
export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body
  const user = await User.findOne({ email })

  if (user) {
    const otp = Math.floor(100000 + Math.random() * 900000).toString()
    user.resetPasswordToken = hashToken(otp)
    user.resetPasswordExpire = new Date(Date.now() + 10 * 60 * 1000) // 10 minutes
    await user.save({ validateBeforeSave: false })

    await sendEmail({
      to: user.email,
      subject: 'Your Plannova password reset code',
      html: `<p>Hi ${user.name},</p><p>Your password reset OTP code is: <strong>${otp}</strong></p><p>This code expires in 10 minutes.</p>`,
    }).catch((err) => console.error('Forgot password email error:', err.message))
  }

  // Always return the same generic response to prevent email enumeration
  return sendSuccess(res, {
    message: 'If an account with that email exists, a password reset code has been sent.',
  })
})

// POST /api/auth/reset-password
export const resetPassword = asyncHandler(async (req, res) => {
  const { otp, password } = req.body

  if (!otp || !password) {
    return sendError(res, { message: 'Please provide both OTP and new password.', statusCode: 400 })
  }

  const hashedOTP = hashToken(otp)
  const user = await User.findOne({
    resetPasswordToken: hashedOTP,
    resetPasswordExpire: { $gt: Date.now() },
  })

  if (!user) {
    return sendError(res, { message: 'Invalid or expired OTP.', statusCode: 400 })
  }

  user.password = password
  user.resetPasswordToken = null
  user.resetPasswordExpire = null
  await user.save()

  // Revoke all previous refresh tokens on password reset
  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  )

  const token = await issueSessionTokens(user, req, res)
  return sendSuccess(res, { message: 'Password reset successful.', data: { token, user: user.toPublicJSON() } })
})

// POST /api/auth/verify-email/:token
export const verifyEmail = asyncHandler(async (req, res) => {
  const hashedToken = hashToken(req.params.token)
  const user = await User.findOne({
    verificationToken: hashedToken,
    verificationTokenExpire: { $gt: Date.now() },
  })

  if (!user) {
    return sendError(res, { message: 'Invalid or expired verification token.', statusCode: 400 })
  }

  user.emailVerified = true
  user.verificationToken = null
  user.verificationTokenExpire = null
  await user.save({ validateBeforeSave: false })

  return sendSuccess(res, { message: 'Email verified successfully.' })
})

// DELETE /api/auth/account
export const deleteAccount = asyncHandler(async (req, res) => {
  const userId = req.user._id
  const [Task, Subject, Exam, StudySession, Note, Revision, Goal, Habit, Notification] = await Promise.all([
    import('../models/Task.js'),
    import('../models/Subject.js'),
    import('../models/Exam.js'),
    import('../models/StudySession.js'),
    import('../models/Note.js'),
    import('../models/Revision.js'),
    import('../models/Goal.js'),
    import('../models/Habit.js'),
    import('../models/Notification.js'),
  ])

  await Promise.all([
    Task.default.deleteMany({ user: userId }),
    Subject.default.deleteMany({ user: userId }),
    Exam.default.deleteMany({ user: userId }),
    StudySession.default.deleteMany({ user: userId }),
    Note.default.deleteMany({ user: userId }),
    Revision.default.deleteMany({ user: userId }),
    Goal.default.deleteMany({ user: userId }),
    Habit.default.deleteMany({ user: userId }),
    Notification.default.deleteMany({ user: userId }),
    RefreshToken.deleteMany({ user: userId }),
    User.findByIdAndDelete(userId),
  ])

  clearRefreshCookie(res)
  return sendSuccess(res, { message: 'Account deleted successfully.' })
})

// POST /api/auth/logout
export const logout = asyncHandler(async (req, res) => {
  const cookies = parseCookies(req)
  const rawToken = cookies[REFRESH_COOKIE_NAME]

  if (rawToken) {
    await RefreshToken.updateOne(
      { tokenHash: hashToken(rawToken), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    )
  }

  clearRefreshCookie(res)
  return sendSuccess(res, { message: 'Logged out successfully.' })
})
