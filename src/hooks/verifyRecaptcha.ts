import type { CollectionBeforeValidateHook } from 'payload'
import { APIError } from 'payload'

const MIN_SCORE = Number(process.env.RECAPTCHA_MIN_SCORE ?? 0.5)

/**
 * Verifies a reCAPTCHA v3 token (sent in the `x-recaptcha-token` header)
 * before a form submission is created. Only applies to public REST requests,
 * so Local API / admin usage is unaffected.
 */
export const verifyRecaptcha: CollectionBeforeValidateHook = async ({ req, operation, data }) => {
  if (operation !== 'create') return data

  // Local API calls (seeds, server code) have no REST context.
  if (!req.headers || !req.url) return data

  const secret = process.env.RECAPTCHA_SECRET_KEY
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      req.payload.logger.error('RECAPTCHA_SECRET_KEY is not set; rejecting form submission')
      throw new APIError('Form protection is not configured.', 500)
    }
    return data // allow in local dev without keys
  }

  const token = req.headers.get('x-recaptcha-token')
  if (!token) throw new APIError('Spam check failed. Please try again.', 400)

  let result: { success: boolean; score?: number; action?: string }
  try {
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token }),
    })
    result = await res.json()
  } catch (err) {
    req.payload.logger.error({ err }, 'reCAPTCHA verification request failed')
    throw new APIError('Could not verify spam check. Please try again.', 503)
  }

  if (!result.success || result.action !== 'form_submit' || (result.score ?? 0) < MIN_SCORE) {
    req.payload.logger.warn({ score: result.score }, 'Form submission rejected by reCAPTCHA')
    throw new APIError('Spam check failed. Please try again.', 400)
  }

  return data
}
