/**
 * Outbound email for verification codes.
 *
 * Free providers only, chosen by whichever key is present:
 *   BREVO_API_KEY  -> Brevo transactional API (300/day free)
 *   RESEND_API_KEY -> Resend (100/day free)
 * MAIL_FROM is the verified sender address, MAIL_FROM_NAME the display name.
 * With no key the mailer reports itself as not configured and registration
 * refuses cleanly instead of creating an account nobody can activate.
 */
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const RESEND_URL = 'https://api.resend.com/emails';

export const mailProvider = () =>
  process.env.BREVO_API_KEY ? 'brevo' : process.env.RESEND_API_KEY ? 'resend' : '';

export const mailFrom = () => (process.env.MAIL_FROM || '').trim();

export const mailConfigured = () => Boolean(mailProvider() && mailFrom());

function buildMessage({ to, name, code, lang }) {
  const ar = lang !== 'en';
  const subject = ar ? `كود تأكيد ZAYA AI: ${code}` : `Your ZAYA AI code: ${code}`;
  const minutes = 15;
  const text = ar
    ? `أهلاً ${name || ''}\n\nكود تأكيد إيميلك في ZAYA AI: ${code}\nالكود صالح ${minutes} دقيقة، ولو مش انت اللي طلبته تجاهله.\n\nZAYA AI`
    : `Hi ${name || ''}\n\nYour ZAYA AI verification code: ${code}\nIt expires in ${minutes} minutes. If you didn't ask for it, ignore this email.\n\nZAYA AI`;
  const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;background:#0b1220;padding:28px">
  <div style="max-width:440px;margin:0 auto;background:#101827;border:1px solid #223052;border-radius:16px;padding:26px;color:#eaf1fb">
    <div style="font-size:15px;letter-spacing:.14em;color:#70d6ff;font-weight:700">ZAYA AI</div>
    <p style="margin:16px 0 8px;font-size:15px">${ar ? 'كود تأكيد إيميلك:' : 'Your verification code:'}</p>
    <div style="font-size:34px;font-weight:800;letter-spacing:.28em;color:#70d6ff;margin:6px 0 14px">${code}</div>
    <p style="margin:0;font-size:13px;color:#94a3b8">${
      ar ? `الكود صالح ${minutes} دقيقة. لو مش انت اللي طلبته، تجاهل الرسالة.` : `Valid for ${minutes} minutes. If you didn't ask for it, ignore this email.`
    }</p>
  </div>
</div>`;
  return { subject, text, html };
}

/**
 * @returns {Promise<{sent:boolean, reason?:string}>} never throws
 */
export async function sendVerificationEmail({ to, name, code, lang }) {
  const provider = mailProvider();
  const from = mailFrom();
  if (!provider || !from) return { sent: false, reason: 'mail_not_configured' };

  const { subject, text, html } = buildMessage({ to, name, code, lang });
  const fromName = process.env.MAIL_FROM_NAME || 'ZAYA AI';

  try {
    const url = provider === 'brevo' ? BREVO_URL : RESEND_URL;
    const headers =
      provider === 'brevo'
        ? { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' }
        : { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' };
    const body =
      provider === 'brevo'
        ? {
            sender: { email: from, name: fromName },
            to: [{ email: to, name: name || to }],
            subject,
            htmlContent: html,
            textContent: text,
          }
        : { from: `${fromName} <${from}>`, to: [to], subject, html, text };

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`[zaya] mail ${provider} failed status=${res.status} ${detail.slice(0, 200)}`);
      return { sent: false, reason: `mail_${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.error(`[zaya] mail ${provider} error code=${err?.name || 'ERROR'}`);
    return { sent: false, reason: 'mail_error' };
  }
}
