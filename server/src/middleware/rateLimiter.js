import rateLimit from 'express-rate-limit'

const createLimiter = (windowMs, max, message) =>
  rateLimit({
    windowMs,
    max,
    message: { success: false, message },
    standardHeaders: true,
    legacyHeaders: false,
  })

const isProd = process.env.NODE_ENV === 'production'
const authMax = parseInt(process.env.AUTH_RATE_LIMIT_MAX || '', 10) || (isProd ? 20 : 200)

// Auth routes: 20 attempts per 15 minutes in production, 200 in dev
export const authLimiter = createLimiter(
  15 * 60 * 1000,
  authMax,
  'Too many authentication attempts. Please try again in 15 minutes.'
)

// General API: 200 requests per minute
export const apiLimiter = createLimiter(
  60 * 1000,
  200,
  'Too many requests. Please slow down.'
)

// Upload: 20 per hour
export const uploadLimiter = createLimiter(
  60 * 60 * 1000,
  20,
  'Too many file uploads. Please try again later.'
)
