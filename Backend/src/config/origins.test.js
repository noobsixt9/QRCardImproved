/*
 * Run with: node --test src/config/origins.test.js
 * Which browser origins may call the API (CORS), in development and in production.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { isAllowedOrigin, clientBaseUrl, surfaceBaseUrl, adminOriginOnly } = require('./origins')

function withEnv(values, run) {
  const names = ['NODE_ENV', 'CLIENT_BASE_URL', 'SITE_URL', 'APP_URL', 'ADMIN_URL', 'CORS_ALLOWED_ORIGINS', 'CORS_ALLOW_LOCALHOST']
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]))
  for (const name of names) delete process.env[name]
  Object.assign(process.env, values)
  try { return run() } finally {
    for (const name of names) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  }
}

test('nothing is reflected: a missing, "null" or unknown origin is not on the list', () => {
  for (const NODE_ENV of ['development', 'production']) {
    // The site's addresses come from the environment: nothing is built into the code.
    withEnv({ NODE_ENV, SITE_URL: 'https://qrcard.dev', CORS_ALLOWED_ORIGINS: 'https://www.qrcard.dev' }, () => {
      for (const origin of [undefined, null, '', 'null', '*', 'https://evil.example', 'https://qrcard.dev.evil.example', 'https://evilqrcard.dev', 'http://qrcard.dev', 'https://qrcard.dev:8443', 42, {}]) {
        assert.equal(isAllowedOrigin(origin), false, `${NODE_ENV}: ${String(origin)}`)
      }
      assert.equal(isAllowedOrigin('https://qrcard.dev'), true)
      assert.equal(isAllowedOrigin('https://www.qrcard.dev'), true)
    })
    // With nothing configured, no production address is trusted at all.
    withEnv({ NODE_ENV }, () => {
      for (const origin of ['https://qrcard.dev', 'https://www.qrcard.dev', 'https://app.qrcard.dev', 'https://backend-onrender-qbu7.onrender.com']) {
        assert.equal(isAllowedOrigin(origin), false, `${NODE_ENV}: ${origin}`)
      }
    })
  }
})

test('localhost is trusted in development only', () => {
  withEnv({ NODE_ENV: 'development' }, () => {
    assert.equal(isAllowedOrigin('http://localhost:5173'), true)
    assert.equal(isAllowedOrigin('http://localhost:5181'), true)
    assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true)
    // Things that only start like localhost are other hosts.
    for (const origin of ['http://localhost:5173.evil.example', 'http://localhost.evil.example', 'http://localhost:80@evil.example', 'https://localhost:5173', 'http://localhost:5173/', 'http://localhost:abc']) {
      assert.equal(isAllowedOrigin(origin), false, origin)
    }
  })
  withEnv({ NODE_ENV: 'production' }, () => {
    assert.equal(isAllowedOrigin('http://localhost:5173'), false)
    assert.equal(isAllowedOrigin('http://localhost:3000'), false)
    assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), false)
    assert.equal(isAllowedOrigin('https://abc.ngrok-free.app'), false)
  })
  // The explicit switch for a developer working against the live API.
  withEnv({ NODE_ENV: 'production', CORS_ALLOW_LOCALHOST: 'true' }, () => {
    assert.equal(isAllowedOrigin('http://localhost:5173'), true)
    assert.equal(isAllowedOrigin('http://localhost.evil.example'), false)
  })
})

test('production origins come from the environment, matched whole', () => {
  withEnv({ NODE_ENV: 'production', CLIENT_BASE_URL: 'https://app.example.np', CORS_ALLOWED_ORIGINS: 'https://one.example.np/, https://two.example.np' }, () => {
    for (const origin of ['https://app.example.np', 'https://one.example.np', 'https://two.example.np']) assert.equal(isAllowedOrigin(origin), true, origin)
    for (const origin of ['https://three.example.np', 'https://app.example.np.evil.example', 'http://app.example.np', 'https://sub.app.example.np']) assert.equal(isAllowedOrigin(origin), false, origin)
  })
})

test('links are only ever built from a trusted origin or the configured address', () => {
  withEnv({ NODE_ENV: 'production', CLIENT_BASE_URL: 'https://qrcard.dev/', CORS_ALLOWED_ORIGINS: 'https://www.qrcard.dev' }, () => {
    assert.equal(clientBaseUrl({ headers: { origin: 'https://evil.example' } }), 'https://qrcard.dev')
    assert.equal(clientBaseUrl({ headers: { origin: 'http://localhost:5173' } }), 'https://qrcard.dev')
    assert.equal(clientBaseUrl({ headers: { origin: 'https://www.qrcard.dev' } }), 'https://www.qrcard.dev')
    assert.equal(clientBaseUrl({ headers: {} }), 'https://qrcard.dev')
  })
})

/* ── Three addresses ─────────────────────────────────────────────────────────────────────── */

const SPLIT = { NODE_ENV: 'production', SITE_URL: 'https://qrcard.dev', APP_URL: 'https://app.qrcard.dev', ADMIN_URL: 'https://admin.qrcard.dev' }
const LOCAL_SPLIT = { NODE_ENV: 'development', SITE_URL: 'http://localhost:5173', APP_URL: 'http://app.localhost:5173', ADMIN_URL: 'http://admin.localhost:5173' }

test('split mode: the three configured addresses are allowed, and nothing that only resembles them', () => {
  withEnv(SPLIT, () => {
    for (const origin of ['https://qrcard.dev', 'https://app.qrcard.dev', 'https://admin.qrcard.dev']) assert.equal(isAllowedOrigin(origin), true, origin)
    for (const origin of ['https://www.qrcard.dev', 'https://api.qrcard.dev', 'https://admin.qrcard.dev.evil.example', 'http://admin.qrcard.dev', 'https://admin.qrcard.dev:8443', 'http://localhost:5173', 'http://admin.localhost:5173', 'https://abc.ngrok-free.app']) {
      assert.equal(isAllowedOrigin(origin), false, origin)
    }
  })
  withEnv({ ...SPLIT, CORS_ALLOWED_ORIGINS: 'https://www.qrcard.dev' }, () => assert.equal(isAllowedOrigin('https://www.qrcard.dev'), true))
})

test('names under .localhost are local addresses in development, never in production', () => {
  withEnv({ NODE_ENV: 'development' }, () => {
    for (const origin of ['http://app.localhost:5173', 'http://admin.localhost:5173', 'http://admin.localhost', 'http://a.b.localhost:5181']) assert.equal(isAllowedOrigin(origin), true, origin)
    for (const origin of ['http://app.localhost.evil.example', 'http://app.localhost:5173.evil.example', 'http://applocalhost:5173', 'http://-.localhost:5173', 'http://app.localhost:5173/', 'https://app.localhost:5173', 'http://app.localhost:80@evil.example', 'http://APP.localhost:5173']) {
      assert.equal(isAllowedOrigin(origin), false, origin)
    }
  })
  withEnv({ NODE_ENV: 'production' }, () => {
    for (const origin of ['http://app.localhost:5173', 'http://admin.localhost:5173']) assert.equal(isAllowedOrigin(origin), false, origin)
  })
})

test('a link back goes to the surface it belongs to, never to another surface\'s origin', () => {
  withEnv(SPLIT, () => {
    const from = (origin) => ({ headers: origin ? { origin } : {} })
    // Payment returns belong to the app, whoever asks and from wherever.
    for (const origin of [undefined, 'https://app.qrcard.dev', 'https://qrcard.dev', 'https://admin.qrcard.dev', 'https://evil.example']) {
      assert.equal(surfaceBaseUrl('app', from(origin)), 'https://app.qrcard.dev', String(origin))
      assert.equal(surfaceBaseUrl('site', from(origin)), 'https://qrcard.dev', String(origin))
      assert.equal(surfaceBaseUrl('admin', from(origin)), 'https://admin.qrcard.dev', String(origin))
    }
    assert.equal(clientBaseUrl(from('https://app.qrcard.dev')), 'https://qrcard.dev')
    assert.throws(() => surfaceBaseUrl('vendor', from()), /Unknown surface/)
  })
  // One address: as before, the trusted origin the caller is on, else the configured one.
  withEnv({ NODE_ENV: 'development', CLIENT_BASE_URL: 'http://localhost:5173' }, () => {
    assert.equal(surfaceBaseUrl('app', { headers: { origin: 'http://app.localhost:5173' } }), 'http://app.localhost:5173')
    assert.equal(surfaceBaseUrl('app', { headers: { origin: 'https://abc.ngrok-free.app' } }), 'https://abc.ngrok-free.app')
    assert.equal(surfaceBaseUrl('app', { headers: { origin: 'https://evil.example' } }), 'http://localhost:5173')
    assert.equal(surfaceBaseUrl('admin', { headers: {} }), 'http://localhost:5173')
  })
})

test('the admin API answers a browser only from the admin address (split mode)', () => {
  const ask = (origin) => {
    const res = { code: null, body: null, status(code) { this.code = code; return this }, json(body) { this.body = body; return this } }
    let passed = false
    adminOriginOnly({ headers: origin === undefined ? {} : { origin } }, res, () => { passed = true })
    return passed ? 'next' : res.code
  }
  for (const env of [SPLIT, LOCAL_SPLIT]) {
    withEnv(env, () => {
      assert.equal(ask(env.ADMIN_URL), 'next')
      // No Origin: the server's own tools, curl, tests. Left to the sign-in and role checks.
      assert.equal(ask(undefined), 'next')
      for (const origin of [env.APP_URL, env.SITE_URL, 'https://evil.example', `${env.ADMIN_URL}.evil.example`, 'null', 'http://localhost:9999']) assert.equal(ask(origin), 403, origin)
    })
  }
  // One address: the rule does not exist.
  withEnv({ NODE_ENV: 'production', CLIENT_BASE_URL: 'https://qrcard.dev' }, () => {
    for (const origin of ['https://qrcard.dev', 'https://evil.example', undefined]) assert.equal(ask(origin), 'next', String(origin))
  })
  withEnv({ NODE_ENV: 'development', SITE_URL: 'http://localhost:5173', APP_URL: 'http://localhost:5173', ADMIN_URL: 'http://localhost:5173' }, () => {
    assert.equal(ask('http://localhost:5173'), 'next')
    assert.equal(ask('http://app.localhost:5173'), 'next')
  })
})
