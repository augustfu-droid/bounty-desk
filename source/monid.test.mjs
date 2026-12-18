import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listIssues, normalizeIssues, demoFixture, validateRepo } from './monid.mjs';

const repo = 'demo-owner/demo-repository';
const route = { provider: 'litescrape', endpoint: '/github/issues' };
const price = { type: 'PER_CALL', amount: { value: 0.00015, currency: 'USD' } };
const schema = { type: 'object', required: ['owner', 'repo'], properties: { owner: { type: 'string' }, repo: { type: 'string' }, state: { type: 'string', enum: ['open', 'closed', 'all'] }, limit: { type: 'integer', minimum: 1, maximum: 100 } } };
const inspected = { ...route, providerName: 'Litescrape', price, method: 'POST', input: { body: schema, bodyType: 'json' } };
const completed = () => ({ ...route, status: 'COMPLETED', providerResponse: { httpStatus: 200 }, output: demoFixture(repo), billing: { reportedCost: { value: 150, unit: 'MICRO_DOLLAR', currency: 'USD' } } });
const discovery = (card = { ...route, price }) => ({ items: [card], total: 1 });
// Fail if production fetch is accidentally reached. Every live path below uses a mock.
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { throw Error('Real network is forbidden in these tests'); };
test.after(() => { globalThis.fetch = originalFetch; });
function harness({ discover, inspect, run, runStatus = 200, failureAt, rawAt, rawBody, httpAt, httpStatus = 500 } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    assert.ok(url.startsWith('https://api.monid.ai/v1/'));
    const path = new URL(url).pathname.slice('/v1/'.length);
    assert.ok(['discover/endpoints', 'inspect', 'run'].includes(path));
    if (path === 'run') assert.equal(calls.filter(c => c.path === 'run').length, 0, 'Never retry a run');
    calls.push({ path, body: JSON.parse(options.body), redirect: options.redirect });
    if (path === failureAt) throw new Error('Synthetic secret-like error must not escape');
    const payload = path === 'discover/endpoints' ? (discover ?? discovery()) : path === 'inspect' ? (inspect ?? inspected) : (run ?? completed());
    return new Response(path === rawAt ? rawBody : JSON.stringify(payload), { status: path === httpAt ? httpStatus : path === 'run' ? runStatus : 200 });
  };
  return { calls, fetchImpl };
}
function live(h, extra = {}) { return listIssues({ repo, apiKey: 'synthetic-test-key', live: true, allowPaidRun: true, fetchImpl: h.fetchImpl, ...extra }); }

test('default is explicitly synthetic with zero network and zero charges', async () => {
  const r = await listIssues({ fetchImpl: () => { throw Error('Must not call'); } });
  assert.equal(r.audit.mode, 'offline-fixture'); assert.equal(r.audit.networkRequests, 0);
  assert.equal(r.audit.possibleCharge, false); assert.equal(r.audit.candidatesOnly, true);
  assert.equal(r.issues.length, 1); assert.equal(r.audit.dropped.pullRequest, 1);
});
test('live empty key and invalid repo stop before network', async () => {
  const h = harness();
  for (const apiKey of ['', ' ', undefined, 'bad\nkey']) await assert.rejects(live(h, { apiKey }), { code: 'MISSING_API_KEY' });
  for (const value of ['https://github.com/demo/repo', 'owner/repo?x=1', 'owner/repo/extra', '../x', 'x/y,z', ' x/y']) assert.throws(() => validateRepo(value));
  assert.equal(h.calls.length, 0);
});
test('budget and limit validation happen offline', async () => {
  for (const maxCostUsd of [-1, NaN, Infinity, 0.002, 0.0000001, 0.0001501, '0.00015', null]) await assert.rejects(listIssues({ maxCostUsd }), { code: 'INVALID_BUDGET' });
  await assert.rejects(listIssues({ limit: 101 }), { code: 'INVALID_LIMIT' });
  await assert.rejects(listIssues({ allowPaidRun: true }), { code: 'LIVE_REQUIRED' });
});
test('free preflight uses fixed route, no paid run without second switch', async () => {
  const h = harness(); const r = await live(h, { allowPaidRun: false });
  assert.deepEqual(h.calls.map(c => c.path), ['discover/endpoints', 'inspect']);
  assert.deepEqual(h.calls[0].body, { q: 'Litescrape List GitHub Issues /github/issues', limit: 5, readonly: true, flatten: true });
  assert.equal(r.audit.status, 'preflight-only'); assert.equal(r.issues.length, 0);
  assert.equal(r.audit.runAttempts, 0); assert.equal(r.audit.preflightVerified, true);
});
test('over-budget discovery, variable price, mismatched price and schema stop', async () => {
  const cases = [
    [{ discover: discovery({ ...route, price: { ...price, amount: { ...price.amount, value: 0.0002 } } }) }, 'BUDGET_EXCEEDED', 1],
    [{ discover: discovery({ ...route, price: { ...price, type: 'PER_RESULT' } }) }, 'PRICE_UNVERIFIED', 1],
    [{ inspect: { ...inspected, price: { ...price, amount: { ...price.amount, value: 0.0001 } } } }, 'PRICE_CHANGED', 2],
    [{ inspect: { ...inspected, input: { body: { ...schema, allOf: [] }, bodyType: 'json' } } }, 'SCHEMA_UNVERIFIED', 2],
    [{ inspect: { ...inspected, input: null } }, 'SCHEMA_UNVERIFIED', 2],
    [{ discover: { items: [], total: 0 } }, 'ROUTE_UNVERIFIED', 1],
  ];
  for (const [options, code, count] of cases) { const h = harness(options); await assert.rejects(live(h), { code }); assert.equal(h.calls.length, count); }
});
test('mock synchronous run is bounded and records actual billing separately', async () => {
  const h = harness(); const r = await live(h);
  assert.deepEqual(h.calls.map(c => c.path), ['discover/endpoints', 'inspect', 'run']);
  assert.deepEqual(h.calls[2].body, { ...route, input: { body: { owner: 'demo-owner', repo: 'demo-repository', state: 'open', limit: 30 } }, maxCost: 0.00015 });
  assert.ok(h.calls.every(c => c.redirect === 'error'));
  assert.equal(r.audit.runAttempts, 1); assert.equal(r.audit.actualCostUsd, 0.00015);
  assert.equal(r.audit.syncGuaranteed, false); assert.equal(r.issues.length, 1);
  assert.deepEqual(Object.keys(r.issues[0]), ['url', 'title', 'state', 'body', 'updatedAt']);
  assert.ok(!JSON.stringify(r).includes('synthetic-test-key'));
});
test('202 stops with possible-charge audit, no polling or retry', async () => {
  const h = harness({ runStatus: 202, run: { runId: 'synthetic-run', status: 'RUNNING' } });
  await assert.rejects(live(h), e => e.code === 'ASYNC_ACCEPTED' && e.audit.possibleCharge && e.audit.runAttempts === 1);
  assert.equal(h.calls.length, 3);
});
test('failure stops after single attempt and redacts upstream error', async () => {
  for (const failureAt of ['discover/endpoints', 'inspect', 'run']) {
    const h = harness({ failureAt });
    await assert.rejects(live(h), e => e.code === 'REQUEST_FAILED' && !e.message.includes('secret-like') && e.audit.possibleCharge === (failureAt === 'run'));
    assert.equal(h.calls.filter(c => c.path === failureAt).length, 1);
  }
});
test('completed lifecycle with upstream error is not success', async () => {
  const h = harness({ run: { ...route, status: 'COMPLETED', providerResponse: { httpStatus: 404 }, output: demoFixture(repo) } });
  await assert.rejects(live(h), { code: 'RUN_UNVERIFIED' }); assert.equal(h.calls.length, 3);
});
test('missing billing is unknown; excessive actual billing stops after the attempt', async () => {
  const base = { ...route, status: 'COMPLETED', providerResponse: { httpStatus: 200 }, output: demoFixture(repo) };
  const h = harness({ run: base }); const r = await live(h);
  assert.equal(r.audit.actualCostUsd, null); assert.equal(r.audit.quotedCostUsd, 0.00015);
  const expensive = harness({ run: { ...base, billing: { reportedCost: { value: 1000, unit: 'MICRO_DOLLAR', currency: 'USD' } } } });
  await assert.rejects(live(expensive), e => e.code === 'ACTUAL_COST_EXCEEDED' && e.audit.possibleCharge);
  assert.equal(expensive.calls.length, 3);
});
test('malformed metadata and unproved parameters fail closed', async () => {
  const malformed = harness({ discover: { items: { filter: 'invalid' }, total: 1 } });
  await assert.rejects(live(malformed), { code: 'ROUTE_UNVERIFIED' });
  const noOwner = harness({ inspect: { ...inspected, input: { body: { ...schema, required: ['repo'] }, bodyType: 'json' } } });
  await assert.rejects(live(noOwner), { code: 'SCHEMA_UNVERIFIED' });
  assert.equal(noOwner.calls.length, 2);
});
test('only exact public-format issue URLs survive; no PR, private, foreign or duplicate rows', () => {
  const item = demoFixture(repo).issues[0];
  const output = { issues: [item, item, { ...item, private: true }, { ...item, is_pull_request: true }, { ...item, html_url: `https://github.com/${repo}/pull/3` }, { ...item, html_url: 'https://evil.example/issues/1' }, { ...item, html_url: 'https://github.com/other-owner/other-repo/issues/4' }, { ...item, html_url: `https://github.com/${repo}/issues/5?token=never` }, { ...item, is_pull_request: undefined }] };
  const r = normalizeIssues(output, repo);
  assert.equal(r.issues.length, 1); assert.deepEqual(r.dropped, { pullRequest: 2, invalid: 4, duplicate: 1, private: 1 });
});
test('empty results and missing dates are explicit', () => {
  assert.deepEqual(normalizeIssues({ issues: [] }, repo).issues, []);
  const r = normalizeIssues({ issues: [{ ...demoFixture(repo).issues[0], updated_at: 'bad', body: null }] }, repo);
  assert.equal(r.issues[0].updatedAt, null); assert.equal(r.issues[0].body, '');
  assert.throws(() => normalizeIssues({ data: [] }, repo));
});
test('CLI default works with empty environment and no network credential', () => {
  const file = fileURLToPath(new URL('./monid.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [file], { encoding: 'utf8', env: {} });
  assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(r.stdout).audit.networkRequests, 0);
  const bad = spawnSync(process.execPath, [file, '--api-key', 'synthetic'], { encoding: 'utf8', env: {} });
  assert.equal(bad.status, 1); assert.ok(!bad.stderr.includes('synthetic'));
});

test('authorization requires true booleans and a fixture cannot cross into live mode', async () => {
  const h = harness();
  for (const value of ['true', 'false', 1, null, {}]) {
    await assert.rejects(live(h, { live: value }), { code: 'INVALID_AUTHORIZATION' });
    await assert.rejects(live(h, { allowPaidRun: value }), { code: 'INVALID_AUTHORIZATION' });
  }
  await assert.rejects(live(h, { fixture: demoFixture(repo) }), { code: 'FIXTURE_IN_LIVE' });
  assert.equal(h.calls.length, 0);
  const offline = await listIssues({ apiKey: 'synthetic-test-key' });
  assert.equal(offline.audit.networkRequests, 0);
});

test('maxCost preserves six-decimal budgets exactly, including zero and the hard ceiling', async () => {
  for (const maxCostUsd of [0, 0.000001, 0.00015, 0.000249, 0.001]) {
    const fixed = { type: 'PER_CALL', amount: { value: maxCostUsd, currency: 'USD' } };
    const h = harness({ discover: discovery({ ...route, price: fixed }), inspect: { ...inspected, price: fixed }, run: { ...completed(), billing: { reportedCost: { value: Math.round(maxCostUsd * 1_000_000), unit: 'MICRO_DOLLAR', currency: 'USD' } } } });
    const result = await live(h, { maxCostUsd });
    assert.equal(h.calls[2].body.maxCost, maxCostUsd);
    assert.equal(result.audit.serverMaxCostUsd, maxCostUsd);
    assert.equal(result.audit.actualCostUsd, maxCostUsd);
  }
  const h = harness();
  await assert.rejects(live(h, { maxCostUsd: 0 }), { code: 'BUDGET_EXCEEDED' });
  assert.equal(h.calls.length, 1);
});

test('server maxCost refusal is a single attempt with no retry and no reported charge', async () => {
  const h = harness({ runStatus: 400, run: { code: 400, errorCode: 'MAX_COST_EXCEEDED', message: 'synthetic secret-like upstream text' } });
  await assert.rejects(live(h), error => error.code === 'MAX_COST_EXCEEDED' && error.audit.runAttempts === 1 && error.audit.possibleCharge === false && !error.message.includes('secret-like'));
  assert.equal(h.calls.length, 3);
  assert.equal(h.calls[2].body.maxCost, 0.00015);
});

test('prices reject old shape, qualifiers, malformed amounts and mixed pricing evidence', async () => {
  const invalidPrices = [
    { type: 'PER_CALL', amount: 0.00015, currency: 'USD' },
    { ...price, amount: { value: '0.00015', currency: 'USD' } },
    { ...price, amount: { value: -1, currency: 'USD' } },
    { ...price, amount: { value: 0.00015, currency: 'EUR' } },
    { ...price, amount: { value: null, currency: 'USD' } },
    ...['PER_RESULT', 'METERED', 'PER_UNIT', 'TIERED'].map(type => ({ ...price, type })),
    ...['flatFee', 'default', 'selectors', 'variants', 'tiers', 'per', 'period', 'unit', 'unknownFee'].map(key => ({ ...price, [key]: [] })),
    { ...price, notes: ['A condition changes billing'] }, { ...price, notes: null },
  ];
  for (const invalid of invalidPrices) {
    const h = harness({ discover: discovery({ ...route, price: invalid }) });
    await assert.rejects(live(h), { code: 'PRICE_UNVERIFIED' });
    assert.equal(h.calls.length, 1);
  }
});

test('ambiguous, deprecated, unavailable and substituted routes never run', async () => {
  for (const card of [
    { ...route, provider: 'Litescrape', price }, { ...route, endpoint: 'github/issues', price },
    { ...route, price, providerName: 'Another Provider' }, { ...route, price, deprecation: {} },
    { ...route, price, metrics: { status: 'outage' } }, { ...route, price, offer: {} },
    { ...route, price, alternatives: [{ endpoint: '/another' }] }, { ...route, price, tags: ['promotion'] },
  ]) {
    const h = harness({ discover: discovery(card) });
    await assert.rejects(live(h), { code: 'ROUTE_UNVERIFIED' });
    assert.equal(h.calls.length, 1);
  }
  for (const discover of [{ results: [{ ...route, price }] }, { items: [{ ...route, price }] }, { items: [{ ...route, price }, { ...route, price }], total: 2 }]) {
    const h = harness({ discover });
    await assert.rejects(live(h), { code: 'ROUTE_UNVERIFIED' });
    assert.equal(h.calls.length, 1);
  }
  const h = harness({ inspect: { ...inspected, endpoint: '/github/search' } });
  await assert.rejects(live(h), { code: 'ROUTE_UNVERIFIED' });
  assert.equal(h.calls.length, 2);
});

test('GET uses verified queryParams; no assumed flat input or unknown schema constraints', async () => {
  const h = harness({ inspect: { ...inspected, method: 'GET', input: { queryParams: schema, pathParams: {} } } });
  await live(h);
  assert.deepEqual(h.calls[2].body.input, { queryParams: { owner: 'demo-owner', repo: 'demo-repository', state: 'open', limit: 30 } });
  const invalid = [
    { ...inspected, input: undefined, inputSchema: schema }, { ...inspected, method: 'DELETE' },
    ...[{ body: schema }, { body: schema, bodyType: 'form' }, { body: schema, bodyType: 'json', unknown: {} },
      { body: schema, bodyType: 'json', pathParams: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
      { body: schema, bodyType: 'json', queryParams: schema },
      { body: { ...schema, additionalProperties: {} }, bodyType: 'json' },
      { body: { ...schema, properties: { ...schema.properties, limit: { type: 'integer', maximum: '100' } } }, bodyType: 'json' },
      { body: { ...schema, properties: { ...schema.properties, owner: { type: 'string', pattern: '[' } } }, bodyType: 'json' },
      { body: { ...schema, properties: { ...schema.properties, owner: { type: 'string', minLength: null } } }, bodyType: 'json' },
    ].map(input => ({ ...inspected, input })),
  ];
  for (const inspect of invalid) {
    const mock = harness({ inspect });
    await assert.rejects(live(mock), { code: 'SCHEMA_UNVERIFIED' });
    assert.equal(mock.calls.length, 2);
  }
});

test('terminal lifecycle and synthetic estimated output are not provider success', async () => {
  const invalid = [
    ...['BLOCKED', 'TIMED_OUT', 'FAILED', 'RUNNING', 'completed'].map(status => ({ ...completed(), status })),
    { ...completed(), provider: 'other' }, { ...completed(), providerResponse: { httpStatus: 200, error: 'failure' } },
    { ...completed(), output: { ...demoFixture(repo), billingBasis: 'ESTIMATED' } },
  ];
  for (const run of invalid) {
    const h = harness({ run });
    await assert.rejects(live(h), error => error.code === 'RUN_UNVERIFIED' && error.audit.possibleCharge);
    assert.equal(h.calls.length, 3);
  }
});

test('reportedCost accepts documented units and rejects invalid or legacy billing', async () => {
  for (const unit of ['MICRO_DOLLAR', 'CENT', 'DOLLAR']) {
    const h = harness({ run: { ...completed(), billing: { reportedCost: { value: 0, currency: 'USD', unit } } } });
    assert.equal((await live(h)).audit.actualCostUsd, 0);
  }
  for (const unit of ['CENT', 'DOLLAR']) {
    const h = harness({ run: { ...completed(), billing: { reportedCost: { value: 1, currency: 'USD', unit } } } });
    await assert.rejects(live(h), { code: 'ACTUAL_COST_EXCEEDED' });
    assert.equal(h.calls.length, 3);
  }
  for (const billing of [{}, { actualCost: { value: 150, unit: 'MICRO_DOLLAR', currency: 'USD' } },
    ...[{ value: 0.1 }, { value: -1 }, { value: '150' }, { value: Number.MAX_SAFE_INTEGER + 1 }, { unit: 'UNKNOWN' }, { currency: 'EUR' }].map(change => ({ reportedCost: { value: 150, unit: 'MICRO_DOLLAR', currency: 'USD', ...change } }))]) {
    const h = harness({ run: { ...completed(), billing } });
    await assert.rejects(live(h), { code: 'BILLING_UNVERIFIED' });
    assert.equal(h.calls.length, 3);
  }
});

test('HTTP errors, malformed JSON and oversized bodies stop without retries', async () => {
  for (const status of [400, 402, 408, 409, 410, 429, 500]) {
    const h = harness({ runStatus: status });
    await assert.rejects(live(h), error => error.code === 'HTTP_ERROR' && error.audit.runAttempts === 1);
    assert.equal(h.calls.length, 3);
  }
  for (const rawAt of ['discover/endpoints', 'inspect', 'run']) {
    for (const rawBody of ['{invalid json', ' '.repeat(1_048_577)]) {
      const h = harness({ rawAt, rawBody });
      await assert.rejects(live(h), { code: 'INVALID_RESPONSE' });
      assert.equal(h.calls.filter(call => call.path === rawAt).length, 1);
    }
  }
});

test('wrong output, excessive rows and changed run price remain failures after the attempt', async () => {
  for (const output of [{ data: [] }, { ...demoFixture(repo), error: 'provider failure' }]) {
    const h = harness({ run: { ...completed(), output } });
    await assert.rejects(live(h), { code: 'OUTPUT_UNVERIFIED' });
    assert.equal(h.calls.length, 3);
  }
  const tooMany = harness();
  await assert.rejects(live(tooMany, { limit: 1 }), { code: 'OUTPUT_LIMIT_EXCEEDED' });
  assert.equal(tooMany.calls.length, 3);
  const changed = harness({ run: { ...completed(), price: { ...price, amount: { ...price.amount, value: 0.0001 } } } });
  await assert.rejects(live(changed), { code: 'PRICE_CHANGED' });
  assert.equal(changed.calls.length, 3);
});
