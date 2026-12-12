import { Platform } from 'react-native';

export const REPORT_EMAIL = 'report@zainaxes.com';
export const CONTACT_EMAIL = 'contact@zainaxes.com';

const FORMSUBMIT_AJAX_BASE = 'https://formsubmit.co/ajax';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface FormSubmitReportPayload {
  trackId?: string | null;
  trackTitle?: string | null;
  itemUrl?: string | null;
  reason: string;
  details?: string;
  reporterEmail?: string;
}

export interface FormSubmitContactPayload {
  name: string;
  email: string;
  subject?: string;
  message: string;
}

async function postToFormSubmit(
  recipientEmail: string,
  body: Record<string, string>
): Promise<void> {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;

  try {
    const res = await fetch(`${FORMSUBMIT_AJAX_BASE}/${recipientEmail}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller?.signal,
    });

    const data = await res.json().catch(() => null);
    const isSuccess =
      res.ok &&
      (data?.success === true ||
        data?.success === 'true' ||
        typeof data?.message === 'string');

    if (!isSuccess) {
      throw new Error(
        data?.message || `Failed to send email (HTTP ${res.status}).`
      );
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Please try again or email directly.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function sendReportViaFormSubmit(
  payload: FormSubmitReportPayload
): Promise<void> {
  const safeReason = (payload.reason || 'Content report').trim().slice(0, 160);
  const safeTitle = (payload.trackTitle || 'General / Rights Request')
    .trim()
    .slice(0, 300);
  const safeDetails = (payload.details || '').trim().slice(0, 2000);
  const safeEmail = (payload.reporterEmail || '').trim().slice(0, 160);

  if (safeEmail && !EMAIL_REGEX.test(safeEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  const pageUrl =
    payload.itemUrl ||
    (Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.location.href
      : 'Taffarus Mobile App');

  const fields: Record<string, string> = {
    _subject: `[Taffarus Report] ${safeReason} — ${safeTitle}`.slice(0, 180),
    _template: 'table',
    _captcha: 'false',
    _honey: '',
    Reason: safeReason,
    Item: safeTitle,
    Item_ID: payload.trackId || 'N/A',
    Source_URL: pageUrl,
    Details: safeDetails || 'No additional details provided.',
    Reporter_Email: safeEmail || 'Not provided',
    Platform: Platform.OS,
    Submitted_At: new Date().toISOString(),
  };

  if (safeEmail) {
    fields._replyto = safeEmail;
  }

  await postToFormSubmit(REPORT_EMAIL, fields);
}

export async function sendContactViaFormSubmit(
  payload: FormSubmitContactPayload
): Promise<void> {
  const safeName = payload.name.trim().slice(0, 120);
  const safeEmail = payload.email.trim().slice(0, 160);
  const safeSubject = (payload.subject || 'General Inquiry')
    .trim()
    .slice(0, 160);
  const safeMessage = payload.message.trim().slice(0, 3000);

  if (!safeName) {
    throw new Error('Please enter your name.');
  }
  if (!safeEmail || !EMAIL_REGEX.test(safeEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!safeMessage) {
    throw new Error('Please enter a message.');
  }

  const fields: Record<string, string> = {
    _subject: `[Taffarus Contact] ${safeSubject}`.slice(0, 180),
    _template: 'table',
    _captcha: 'false',
    _replyto: safeEmail,
    _honey: '',
    Name: safeName,
    Email: safeEmail,
    Subject: safeSubject,
    Message: safeMessage,
    Platform: Platform.OS,
    Submitted_At: new Date().toISOString(),
  };

  await postToFormSubmit(CONTACT_EMAIL, fields);
}
