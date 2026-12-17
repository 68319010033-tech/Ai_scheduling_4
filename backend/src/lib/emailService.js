export function createEmailService(config) {
  const sentLog = []

  async function sendPasswordResetEmail({ toEmail, toName, resetToken, resetUrl }) {
    const payload = {
      toEmail,
      toName: toName || toEmail,
      resetUrl,
      subject: 'Reset your AI Scheduling 4 password',
    }

    if (typeof config.emailTransport === 'function') {
      const result = await config.emailTransport({ ...payload, resetToken })
      sentLog.push({ ...payload, resetToken, mode: 'custom', sentAt: new Date().toISOString() })
      return { sent: true, mode: 'custom', result }
    }

    if (config.nodeEnv === 'test' || !config.brevoApiKey || !config.brevoSenderEmail) {
      sentLog.push({ ...payload, resetToken, mode: 'dry_run', sentAt: new Date().toISOString() })
      return { sent: false, mode: 'dry_run' }
    }

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': config.brevoApiKey,
      },
      body: JSON.stringify({
        sender: {
          name: config.brevoSenderName || 'AI Scheduling 4',
          email: config.brevoSenderEmail,
        },
        to: [{ email: toEmail, name: toName || toEmail }],
        subject: payload.subject,
        htmlContent: `
          <div style="font-family:sans-serif;line-height:1.6;max-width:520px;margin:auto">
            <h2>Password Reset Request</h2>
            <p>Hello ${escapeHtml(toName || toEmail)},</p>
            <p>We received a request to reset your password for <strong>AI Scheduling 4</strong>.</p>
            <p><a href="${escapeHtml(resetUrl)}" style="display:inline-block;padding:10px 18px;background:#0f766e;color:#ffffff;text-decoration:none;border-radius:6px">Reset Password</a></p>
            <p>Or use this reset token directly: <code>${escapeHtml(resetToken)}</code></p>
            <p style="color:#64748b;font-size:12px">This link expires in 30 minutes. If you did not request this, you can safely ignore this email.</p>
          </div>
        `,
      }),
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => '')
      throw new Error(`Brevo email delivery failed with status ${response.status}: ${errText.slice(0, 200)}`)
    }

    sentLog.push({ ...payload, mode: 'brevo', sentAt: new Date().toISOString() })
    return { sent: true, mode: 'brevo' }
  }

  return {
    sendPasswordResetEmail,
    getSentLog: () => sentLog,
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
