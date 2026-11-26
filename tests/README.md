# PHDMusafir QA tests

Two suites that exercise the running application end to end:

| Suite | File | What it covers |
| --- | --- | --- |
| API | `api.test.js` | 128 checks: auth, stories, journal posts, comments, bookmarks, journals, admin images, map data, validation, access control, injection, rate limiting, security headers |
| Browser | `e2e.py` | ~60 checks with Playwright + Chrome: sign-up / login, write → review → publish, comments, navigation, stored XSS, responsive layout (375 / 768 px), axe-core accessibility scan, performance |

Both write their results to JSON (`results-api.json`, `results-e2e.json`) and the browser suite saves screenshots to `screenshots/`.

## 1. Install

```bash
cd tests && npm install                 # axe-core + mingo
pip install playwright && python3 -m playwright install chromium
```

## 2. Start the stack (test mode)

The suites create users, posts and comments, so **never point them at production data**. Use a throwaway database:

- a local MongoDB (`mongodb://127.0.0.1:27017/phdmusafir_qa`), **or**
- the bundled in-memory stand-in: `npm run db:fake` (listens on 27017; data is lost on exit).

Start the API with Cloudinary replaced by an offline stub, so uploads work without credentials and image clean-up can be checked:

```bash
cd server
export MONGODB_URI=mongodb://127.0.0.1:27017/phdmusafir_qa JWT_SECRET=test-secret \
       CLIENT_ORIGINS=http://127.0.0.1:5173,http://localhost:5173 \
       ADMIN_EMAIL=qa-admin@example.com ADMIN_PASSWORD='Qa-admin-pass-2026'
npm run seed:admin
node -r ../tests/support/mock-cloudinary.js server.js
```

Build and serve the client against that API:

```bash
cd client
VITE_API_URL=http://localhost:5000/api npx vite build && npx vite preview --port 5173 --host 127.0.0.1
```

## 3. Run

```bash
cd tests
export ADMIN_EMAIL=qa-admin@example.com ADMIN_PASSWORD='Qa-admin-pass-2026'
npm run test:api     # or: cd server && npm test
npm run test:e2e     # set CHROME=/path/to/chrome to use an installed Chrome
```

Restart the API before running the API suite again: the login rate limiter (5 failed attempts per account, 100 auth requests per IP per 15 minutes) is intentionally triggered by the brute-force test and its counters live in memory.
