// Server-side validation. The browser form uses the same rules (public/app.js), but the server NEVER trusts it.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const NAME_RE = /^[\p{L}][\p{L}\p{M} .'-]*$/u;
const PHONE_RE = /^\+?[0-9][0-9 -]{7,14}[0-9]$/;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function validateApplication(body) {
  const errors = [];
  if (!isPlainObject(body)) return { errors: [{ field: 'body', message: 'Request body must be a JSON object' }], value: {} };

  const name = typeof body.applicant_name === 'string' ? body.applicant_name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 80) errors.push({ field: 'applicant_name', message: 'Name must be 2-80 characters' });
  else if (!NAME_RE.test(name)) errors.push({ field: 'applicant_name', message: 'Name can contain letters, spaces, . \' and - only' });

  const email = typeof body.applicant_email === 'string' ? body.applicant_email.trim().toLowerCase() : '';
  if (!email) errors.push({ field: 'applicant_email', message: 'Email is required' });
  else if (email.length > 254 || !EMAIL_RE.test(email)) errors.push({ field: 'applicant_email', message: 'Enter a valid email address' });

  let phone = null;
  if (body.phone !== undefined && body.phone !== null && body.phone !== '') {
    if (typeof body.phone !== 'string' || !PHONE_RE.test(body.phone.trim()))
      errors.push({ field: 'phone', message: 'Phone must be 9-16 digits (optional + prefix, spaces or dashes allowed)' });
    else phone = body.phone.trim();
  }

  let message = null;
  if (body.message !== undefined && body.message !== null && body.message !== '') {
    if (typeof body.message !== 'string' || body.message.trim().length > 500)
      errors.push({ field: 'message', message: 'Message must be text of at most 500 characters' });
    else message = body.message.trim();
  }

  if (body.consent !== true) errors.push({ field: 'consent', message: 'You must agree before submitting' });

  return { errors, value: errors.length ? {} : { applicant_name: name, applicant_email: email, phone, message } };
}

module.exports = { validateApplication, EMAIL_RE, NAME_RE, PHONE_RE };
