const express = require('express');
const { ApiError } = require('../errors');
const { validateApplication } = require('../validate');

const SORTABLE = ['id', 'title', 'domain', 'mode', 'openings'];

const toApi = (r) => ({
  id: r.id, title: r.title, domain: r.domain, mode: r.mode, location: r.location,
  skills: JSON.parse(r.skills || '[]'),
  openings: r.openings,
  accepting_applications: r.openings > 0,
});

function intParam(raw, name, { min, max, fallback }) {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid query parameter', [{ field: name, message: `${name} must be an integer between ${min} and ${max}` }]);
  return n;
}

const oneString = (v, name, max = 100) => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length > max)
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid query parameter', [{ field: name, message: `${name} must be a string of at most ${max} characters` }]);
  return v.trim();
};

module.exports = function internshipsRouter(db, { applyLimiter }) {
  const router = express.Router();

  // Distinct values for the filter dropdowns
  router.get('/filters', (req, res) => {
    const domains = db.prepare('SELECT DISTINCT domain FROM internships ORDER BY domain').all().map((r) => r.domain);
    const modes = db.prepare('SELECT DISTINCT mode FROM internships ORDER BY mode').all().map((r) => r.mode);
    res.json({ success: true, data: { domains, modes } });
  });

  // List: ?page=1&limit=6&q=node&domain=UI/UX&mode=Remote&sort=title&order=asc
  router.get('/', (req, res) => {
    const page = intParam(req.query.page, 'page', { min: 1, max: 100000, fallback: 1 });
    const limit = intParam(req.query.limit, 'limit', { min: 1, max: 50, fallback: 6 });
    const q = oneString(req.query.q, 'q');
    const domain = oneString(req.query.domain, 'domain');
    const mode = oneString(req.query.mode, 'mode');

    const sort = req.query.sort === undefined ? 'id' : req.query.sort;
    if (!SORTABLE.includes(sort))
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid query parameter', [{ field: 'sort', message: `sort must be one of: ${SORTABLE.join(', ')}` }]);
    const order = String(req.query.order || 'asc').toLowerCase();
    if (!['asc', 'desc'].includes(order))
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid query parameter', [{ field: 'order', message: 'order must be asc or desc' }]);

    // Every user value is bound as a parameter (?). Only whitelisted column names are placed in the SQL text.
    const where = [];
    const params = [];
    if (q) {
      const like = `%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
      where.push("(LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(domain) LIKE ? ESCAPE '\\' OR LOWER(location) LIKE ? ESCAPE '\\' OR LOWER(skills) LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like);
    }
    if (domain) { where.push('LOWER(domain) = LOWER(?)'); params.push(domain); }
    if (mode) { where.push('LOWER(mode) = LOWER(?)'); params.push(mode); }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const total = db.prepare(`SELECT COUNT(*) AS n FROM internships ${clause}`).get(...params).n;
    const rows = db
      .prepare(`SELECT * FROM internships ${clause} ORDER BY ${sort} ${order.toUpperCase()}, id ASC LIMIT ? OFFSET ?`)
      .all(...params, limit, (page - 1) * limit);

    res.json({ success: true, data: rows.map(toApi), meta: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) } });
  });

  const getOr404 = (id) => {
    const row = db.prepare('SELECT * FROM internships WHERE id = ?').get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Internship not found');
    return row;
  };

  router.get('/:id', (req, res) => res.json({ success: true, data: toApi(getOr404(req.params.id)) }));

  // Apply - strict rate limit + server-side validation
  router.post('/:id/applications', applyLimiter, (req, res) => {
    if (!req.is('application/json')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the request as application/json');
    const internship = getOr404(req.params.id);
    const { errors, value } = validateApplication(req.body);
    if (errors.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Validation failed', errors);
    if (internship.openings <= 0) throw new ApiError(409, 'APPLICATIONS_CLOSED', 'This internship is no longer accepting applications');

    try {
      const info = db
        .prepare('INSERT INTO applications (internship_id, applicant_name, applicant_email, phone, message) VALUES (?, ?, ?, ?, ?)')
        .run(internship.id, value.applicant_name, value.applicant_email, value.phone, value.message);
      const row = db.prepare('SELECT id, internship_id, applicant_name, created_at FROM applications WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json({ success: true, data: row });
    } catch (e) {
      if (/constraint/i.test(String(e.message))) throw new ApiError(409, 'DUPLICATE_APPLICATION', 'You have already applied to this internship with this email');
      throw e;
    }
  });

  return router;
};
