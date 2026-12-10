const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { ApiError } = require('./errors');
const internshipsRouter = require('./routes/internships');

function limiter(limit, windowMs, message) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7', // sends RateLimit-* headers; Retry-After is added when blocked
    legacyHeaders: false,
    handler: (req, res, next) => next(new ApiError(429, 'RATE_LIMITED', message)),
  });
}

function createApp(db, { apiLimit = 300, applyLimit = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const app = express();
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

  // Secure headers: CSP (scripts/styles only from this origin), nosniff, frame protection, no X-Powered-By, ...
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: true, directives: { 'upgrade-insecure-requests': null } },
    })
  );

  app.use(express.json({ limit: '10kb' })); // small body limit
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/health', (req, res) => res.json({ success: true, data: { status: 'ok' } }));

  const apiLimiter = limiter(apiLimit, windowMs, 'Too many requests. Please try again later.');
  const applyLimiter = limiter(applyLimit, windowMs, 'Too many applications from this connection. Please try again later.');
  app.use('/api', apiLimiter);
  app.use('/api/internships', internshipsRouter(db, { applyLimiter }));

  app.use((req, res, next) => next(new ApiError(404, 'NOT_FOUND', 'Route not found')));

  // Central error handler - same JSON shape for every error, no stack traces leaked
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') err = new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON');
    if (err.type === 'entity.too.large') err = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
    if (!(err instanceof ApiError)) {
      console.error(err);
      err = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong on the server');
    }
    res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
  });

  return app;
}

module.exports = { createApp };
