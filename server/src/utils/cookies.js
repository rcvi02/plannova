export const REFRESH_COOKIE_NAME = 'plannova_refresh_token'

export const parseCookies = (req) => {
  if (req.cookies && typeof req.cookies === 'object') {
    return req.cookies
  }
  const header = req.headers?.cookie
  if (!header) return {}

  return header.split(';').reduce((acc, part) => {
    const idx = part.indexOf('=')
    if (idx === -1) return acc
    const key = decodeURIComponent(part.slice(0, idx).trim())
    const val = decodeURIComponent(part.slice(idx + 1).trim())
    acc[key] = val
    return acc
  }, {})
}

export const getRefreshCookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/api/auth',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  }
}

export const setRefreshCookie = (res, token) => {
  res.cookie(REFRESH_COOKIE_NAME, token, getRefreshCookieOptions())
}

export const clearRefreshCookie = (res) => {
  const opts = getRefreshCookieOptions()
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
  })
}
