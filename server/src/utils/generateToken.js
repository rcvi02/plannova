import jwt from 'jsonwebtoken'
import crypto from 'crypto'

const getAccessSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured')
  }
  return process.env.JWT_SECRET
}

const getRefreshSecret = () => {
  if (!process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_REFRESH_SECRET is not configured')
  }
  return process.env.JWT_REFRESH_SECRET
}

export const generateAccessToken = (userId) => {
  return jwt.sign({ id: userId, type: 'access' }, getAccessSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '15m',
  })
}

export const generateRefreshToken = (userId) => {
  return jwt.sign(
    { id: userId, type: 'refresh', jti: crypto.randomUUID() },
    getRefreshSecret(),
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d' }
  )
}

export const verifyAccessToken = (token) => {
  return jwt.verify(token, getAccessSecret())
}

export const verifyRefreshToken = (token) => {
  const decoded = jwt.verify(token, getRefreshSecret())
  if (decoded.type !== 'refresh') {
    throw new Error('Invalid token type')
  }
  return decoded
}

export const verifyToken = (token, secret) => {
  return jwt.verify(token, secret || getAccessSecret())
}

export const generateRandomToken = () => {
  return crypto.randomBytes(32).toString('hex')
}

export const hashToken = (token) => {
  return crypto.createHash('sha256').update(token).digest('hex')
}
