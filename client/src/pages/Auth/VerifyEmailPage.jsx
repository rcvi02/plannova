import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, XCircle } from 'lucide-react'
import api from '@/utils/api'
import { ButtonLoader } from '@/components/ui/Loader'

export default function VerifyEmailPage() {
  const { token } = useParams()
  const [status, setStatus] = useState('verifying') // verifying | success | error
  const [message, setMessage] = useState('Verifying your email address...')

  useEffect(() => {
    let active = true
    const verify = async () => {
      try {
        const res = await api.post(`/auth/verify-email/${token}`)
        if (!active) return
        setStatus('success')
        setMessage(res.data?.message || 'Email verified successfully.')
      } catch (err) {
        if (!active) return
        setStatus('error')
        setMessage(err.response?.data?.message || 'Invalid or expired verification link.')
      }
    }
    if (token) verify()
    else {
      setStatus('error')
      setMessage('Missing verification token.')
    }
    return () => { active = false }
  }, [token])

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-page)]">
      <div className="w-full max-w-md rounded-3xl p-8 border border-[var(--border)] bg-[var(--bg-surface)] text-center shadow-lg">
        {status === 'verifying' && (
          <div className="flex flex-col items-center gap-4">
            <ButtonLoader color="var(--accent)" />
            <h2 className="text-xl font-bold text-[var(--text-primary)]">Verifying Email</h2>
            <p className="text-sm text-[var(--text-secondary)]">{message}</p>
          </div>
        )}
        {status === 'success' && (
          <div className="flex flex-col items-center gap-4">
            <CheckCircle2 size={44} className="text-emerald-500" />
            <h2 className="text-xl font-bold text-[var(--text-primary)]">Email Verified</h2>
            <p className="text-sm text-[var(--text-secondary)]">{message}</p>
            <Link to="/login" className="btn btn-primary w-full py-3 rounded-xl text-sm font-semibold mt-2">
              Continue to Login
            </Link>
          </div>
        )}
        {status === 'error' && (
          <div className="flex flex-col items-center gap-4">
            <XCircle size={44} className="text-rose-500" />
            <h2 className="text-xl font-bold text-[var(--text-primary)]">Verification Failed</h2>
            <p className="text-sm text-[var(--text-secondary)]">{message}</p>
            <Link to="/login" className="btn btn-primary w-full py-3 rounded-xl text-sm font-semibold mt-2">
              Back to Login
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
