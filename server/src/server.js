import 'dotenv/config'
import app from './app.js'
import connectDB from './config/db.js'
import { initCronJobs } from './jobs/cronJobs.js'

const PORT = process.env.PORT || 5000

const validateRequiredEnv = () => {
  const missing = []
  if (!process.env.JWT_SECRET) missing.push('JWT_SECRET')
  if (!process.env.JWT_REFRESH_SECRET) missing.push('JWT_REFRESH_SECRET')
  if (process.env.NODE_ENV === 'production' && !process.env.MONGODB_URI) {
    missing.push('MONGODB_URI')
  }
  if (missing.length > 0) {
    console.error(`❌ Missing required environment variables: ${missing.join(', ')}`)
    process.exit(1)
  }
}

const startServer = async () => {
  validateRequiredEnv()
  await connectDB()

  const server = app.listen(PORT, () => {
    console.log(`\n🚀 Plannova API running on port ${PORT}`)
    console.log(`📍 Environment: ${process.env.NODE_ENV}`)
    console.log(`🌍 Client URL: ${process.env.CLIENT_URL}`)
    console.log(`\n📋 API Routes:`)
    console.log(`   GET  http://localhost:${PORT}/api/health`)
    console.log(`   POST http://localhost:${PORT}/api/auth/register`)
    console.log(`   POST http://localhost:${PORT}/api/auth/login`)
  })

  initCronJobs()

  // Graceful shutdown
  process.on('SIGTERM', () => {
    console.log('\n⚡ SIGTERM received. Shutting down gracefully...')
    server.close(() => {
      console.log('✅ Server closed.')
      process.exit(0)
    })
  })

  process.on('unhandledRejection', (err) => {
    console.error('💥 Unhandled rejection:', err.message)
    server.close(() => process.exit(1))
  })
}

startServer()
