import axios from 'axios'
import { localDbAdapter } from './localDb'

const useBackend = import.meta.env.VITE_USE_BACKEND === 'true'

const getBaseURL = () => {
  let envUrl = import.meta.env.VITE_API_URL
  if (envUrl) {
    envUrl = envUrl.trim().replace(/\/+$/, '')
    if (!envUrl.endsWith('/api')) {
      envUrl += '/api'
    }
    return envUrl
  }
  return import.meta.env.PROD ? '/api' : 'http://localhost:5000/api'
}

const api = axios.create({
  baseURL: getBaseURL(),
  withCredentials: true,
  ...(useBackend ? {} : { adapter: localDbAdapter }),
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
})

// Request Interceptor: Attach access token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

// Response Interceptor: Handle 401s with single-flight refresh token rotation
let isRefreshing = false
let failedQueue = []

const processQueue = (error, token = null) => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error)
    else resolve(token)
  })
  failedQueue = []
}

const AUTH_SKIP_REFRESH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/google',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
]

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    const status = error.response?.status
    const requestUrl = originalRequest?.url || ''

    const shouldSkipRefresh =
      !originalRequest ||
      originalRequest._retry ||
      AUTH_SKIP_REFRESH_PATHS.some((path) => requestUrl.includes(path))

    if (status === 401 && !shouldSkipRefresh) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject })
        }).then((newToken) => {
          originalRequest.headers.Authorization = `Bearer ${newToken}`
          return api(originalRequest)
        })
      }

      originalRequest._retry = true
      isRefreshing = true

      try {
        const refreshRes = await api.post('/auth/refresh')
        const { token: newToken, user } = refreshRes.data.data
        localStorage.setItem('token', newToken)
        window.dispatchEvent(new CustomEvent('auth:refreshed', { detail: { token: newToken, user } }))
        processQueue(null, newToken)
        originalRequest.headers.Authorization = `Bearer ${newToken}`
        return api(originalRequest)
      } catch (refreshError) {
        processQueue(refreshError, null)
        localStorage.removeItem('token')
        window.dispatchEvent(new Event('auth:unauthorized'))
        return Promise.reject(refreshError)
      } finally {
        isRefreshing = false
      }
    }

    if (status === 401 && requestUrl.includes('/auth/refresh')) {
      localStorage.removeItem('token')
      window.dispatchEvent(new Event('auth:unauthorized'))
    }

    return Promise.reject(error)
  }
)

export default api
