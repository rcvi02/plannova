import nodemailer from 'nodemailer'

const createTransporter = () => {
  if (!process.env.EMAIL_HOST || !process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    if (!process.env.RESEND_API_KEY) {
      console.warn('⚠️  Email not configured — emails will be logged to console only')
    }
    return null
  }

  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: parseInt(process.env.EMAIL_PORT, 10) || 587,
    secure: parseInt(process.env.EMAIL_PORT, 10) === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  })
}

export const transporter = createTransporter()

export const sendEmail = async ({ to, subject, html }) => {
  const from = process.env.EMAIL_FROM || 'Plannova <noreply@plannova.app>'

  // Prefer Resend HTTP API when configured (reliable on Render Free where SMTP may be blocked)
  if (process.env.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: Array.isArray(to) ? to : [to], subject, html }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      throw new Error(`Resend email failed (${res.status}): ${errBody}`)
    }
    return res.json()
  }

  if (!transporter) {
    console.log(`📧 [EMAIL MOCK] To: ${to} | Subject: ${subject}`)
    return { messageId: 'mock-id' }
  }

  return transporter.sendMail({ from, to, subject, html })
}

export default transporter
