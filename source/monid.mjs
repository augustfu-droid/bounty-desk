import { pathToFileURL } from 'node:url';

const API = 'https://api.monid.ai/v1/';
const ROUTE = Object.freeze({ provider: 'litescrape', endpoint: '/github/issues' });
const HARD_CAP_USD = 0.001;
export const SOURCES = Object.freeze([
  'https://monid.ai/tools/github',
  'https://monid.ai/tools/litescrape',
  'https://litescrape.com/docs/github-issues',
  'https://monid.ai/docs/api-reference/discover/semantic-endpoint-search-ranked-cards',
  'https://monid.ai/docs/api-reference/inspect/get-full-endpoint-details',
  'https://monid.ai/docs/api-reference/runs/start-an-endpoint-run',
  'https://monid.ai/openapi.json',
]);

export class MonidError extends Error {
  constructor(code, message, audit) {
    super(message);
    this.name = 'MonidError';
    this.code = code;
    this.audit = structuredClone(audit);
  }
}

export function validateRepo(repo) {
  if (typeof repo !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(repo)) {
    throw new TypeError('repo must be exactly one owner/repository; URLs, queries and lists are not accepted.');
  }
  return repo;
}

// Synthetic examples only. No fetched issue, person, token or claimed reward.
export function demoFixture(repo = 'demo-owner/demo-repository') {
  validateRepo(repo);
  return { issues: [
    { html_url: `https://github.com/${repo}/issues/1`, title: '[DEMO] Improve keyboard navigation', state: 'open', body: 'Synthetic $250 bounty. Confirm scope, eligibility and funding with the maintainer before work.', updated_at: '2026-01-01T00:00:00Z', is_pull_request: false },
    { html_url: `https://github.com/${repo}/pull/2`, title: '[DEMO] Excluded pull request', state: 'open', body: '', updated_at: '2026-01-01T00:00:00Z', is_pull_request: true },
  ], pagination: { has_more: false } };
}

export function normalizeIssues(output, repo) {
  validateRepo(repo);
  if (!isObject(output) || !Array.isArray(output.issues) || output.error != null || output.error_code != null || output.billingBasis === 'ESTIMATED') throw new TypeError('Expected successful provider output.issues array.');
  const issues = [], seen = new Set();
  const dropped = { pullRequest: 0, invalid: 0, duplicate: 0, private: 0 };
  for (const item of output.issues) {
    if (!item || typeof item !== 'object') { dropped.invalid++; continue; }
    if (item.private === true || item.repository?.private === true || item.visibility === 'private') { dropped.private++; continue; }
    if (item.is_pull_request === true || item.pull_request != null) { dropped.pullRequest++; continue; }
    let url;
    try { url = new URL(item.html_url); } catch { dropped.invalid++; continue; }
    if (url.pathname.toLowerCase().startsWith(`/${repo.toLowerCase()}/pull/`)) { dropped.pullRequest++; continue; }
    const path = url.pathname.split('/');
    if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password || url.search || url.hash || path.length !== 5 || `${path[1]}/${path[2]}`.toLowerCase() !== repo.toLowerCase() || path[3] !== 'issues' || !/^[1-9]\d*$/.test(path[4]) || item.is_pull_request !== false || typeof item.title !== 'string' || !item.title.trim() || !['open', 'closed'].includes(item.state) || (item.body != null && typeof item.body !== 'string')) {
      dropped.invalid++; continue;
    }
    const canonical = `https://github.com/${repo}/issues/${path[4]}`;
    if (seen.has(canonical)) { dropped.duplicate++; continue; }
    seen.add(canonical);
    issues.push({ url: canonical, title: item.title, state: item.state, body: item.body ?? '', updatedAt: typeof item.updated_at === 'string' && Number.isFinite(Date.parse(item.updated_at)) ? item.updated_at : null });
  }
  return { issues, dropped, hasMore: output.pagination?.has_more === true };
}

// Intentionally small JSON Schema validator: unfamiliar constraints stop the run.
function matchesSchema(schema, value) {
  if (!isObject(schema)) return false;
  if (Object.keys(schema).length === 0) return isObject(value) && Object.keys(value).length === 0;
  const supported = new Set(['$schema', '$id', 'title', 'description', 'default', 'examples', 'type', 'properties', 'required', 'additionalProperties', 'enum', 'const', 'minimum', 'maximum', 'minLength', 'maxLength', 'pattern']);
  if (Object.keys(schema).some(key => !supported.has(key))) return false;
  if ('enum' in schema && (!Array.isArray(schema.enum) || !schema.enum.includes(value))) return false;
  if ('const' in schema && schema.const !== value) return false;
  const constraints = { properties: ['object'], required: ['object'], additionalProperties: ['object'], minimum: ['number', 'integer'], maximum: ['number', 'integer'], minLength: ['string'], maxLength: ['string'], pattern: ['string'] };
  if (Object.entries(constraints).some(([key, types]) => key in schema && !types.includes(schema.type))) return false;
  if (schema.type === 'object') {
    if (!isObject(value) || ('properties' in schema && !isObject(schema.properties))) return false;
    if ('additionalProperties' in schema && typeof schema.additionalProperties !== 'boolean') return false;
    if ('required' in schema && (!Array.isArray(schema.required) || schema.required.some(key => typeof key !== 'string' || !Object.hasOwn(value, key)))) return false;
    return Object.entries(value).every(([key, val]) => Object.hasOwn(schema.properties ?? {}, key) && matchesSchema(schema.properties[key], val));
  }
  if (schema.type === 'string') {
    if (['minLength', 'maxLength'].some(key => key in schema && (!Number.isSafeInteger(schema[key]) || schema[key] < 0)) || ('pattern' in schema && typeof schema.pattern !== 'string')) return false;
    if (typeof value !== 'string' || (schema.minLength != null && value.length < schema.minLength) || (schema.maxLength != null && value.length > schema.maxLength)) return false;
    try { return !schema.pattern || new RegExp(schema.pattern).test(value); } catch { return false; }
  }
  if (schema.type === 'integer' || schema.type === 'number') return !['minimum', 'maximum'].some(key => key in schema && !Number.isFinite(schema[key])) && typeof value === 'number' && Number.isFinite(value) && (schema.type !== 'integer' || Number.isInteger(value)) && (schema.minimum == null || value >= schema.minimum) && (schema.maximum == null || value <= schema.maximum);
  return false;
}

function isObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }

function priceOf(price, maxCostUsd, fail) {
  if (!isObject(price) || Object.keys(price).some(key => !['type', 'amount', 'notes'].includes(key)) || price.type !== 'PER_CALL' || !isObject(price.amount) || Object.keys(price.amount).some(key => !['value', 'currency'].includes(key)) || price.amount.currency !== 'USD' || !Number.isFinite(price.amount.value) || price.amount.value < 0 || ('notes' in price && (!Array.isArray(price.notes) || price.notes.length !== 0))) fail('PRICE_UNVERIFIED', 'Only an unqualified fixed USD per-call price is accepted.');
  if (price.amount.value > maxCostUsd) fail('BUDGET_EXCEEDED', 'Quoted price exceeds the explicit per-run budget.');
  return price.amount.value;
}

function verifiedInput(inspected, parameters, fail) {
  const schema = inspected.input;
  const location = inspected.method === 'GET' ? 'queryParams' : inspected.method === 'POST' ? 'body' : null;
  if (!location || !isObject(schema) || Object.keys(schema).some(key => !['body', 'queryParams', 'pathParams', 'bodyType'].includes(key)) || (location === 'body' && schema.bodyType !== 'json') || (location === 'queryParams' && 'bodyType' in schema)) fail('SCHEMA_UNVERIFIED', 'Inspect must prove a GET query or POST JSON input layout.');
  const selected = schema[location];
  if (!matchesSchema(selected, parameters) || !selected.required?.includes('owner') || !selected.required.includes('repo')) fail('SCHEMA_UNVERIFIED', 'Inspect schema does not prove bounded owner/repo/state/limit input is valid.');
  for (const other of ['body', 'queryParams', 'pathParams'].filter(key => key !== location)) {
    if (other in schema && (!matchesSchema(schema[other], {}) || Object.keys(schema[other].properties ?? {}).some(key => Object.hasOwn(parameters, key)))) fail('SCHEMA_UNVERIFIED', 'Other input locations are required, ambiguous or not understood.');
  }
  return { [location]: parameters };
}

function verifyRouteMetadata(metadata, fail) {
  if (metadata?.provider !== ROUTE.provider || metadata?.endpoint !== ROUTE.endpoint || (metadata.providerName !== undefined && metadata.providerName !== 'Litescrape') || metadata.deprecation != null || metadata.metrics?.status === 'outage' || metadata.offer != null || (metadata.alternatives !== undefined && (!Array.isArray(metadata.alternatives) || metadata.alternatives.length !== 0)) || (metadata.tags !== undefined && (!Array.isArray(metadata.tags) || metadata.tags.includes('promotion')))) fail('ROUTE_UNVERIFIED', 'Route identity, availability or unconditional pricing is not verified.');
}

function reportedCostOf(billing, fail) {
  if (billing === undefined || billing === null) return null;
  const cost = billing.reportedCost;
  const units = { MICRO_DOLLAR: 1_000_000, CENT: 100, DOLLAR: 1 };
  if (!isObject(billing) || Object.keys(billing).some(key => key !== 'reportedCost') || !isObject(cost) || Object.keys(cost).some(key => !['value', 'currency', 'unit'].includes(key)) || cost.currency !== 'USD' || !Number.isSafeInteger(cost.value) || cost.value < 0 || !Object.hasOwn(units, cost.unit)) fail('BILLING_UNVERIFIED', 'Reported billing is malformed or uses an unsupported unit.');
  return cost.value / units[cost.unit];
}

async function boundedJson(response) {
  if (!response.body) throw new Error('Missing body');
  const reader = response.body.getReader();
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 1_048_576) { await reader.cancel(); throw new Error('Oversized response'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Default is synthetic and offline. live=true permits free preflight only;
 * allowPaidRun=true additionally permits one /run attempt per invocation. */
export async function listIssues({ repo = 'demo-owner/demo-repository', apiKey, fetchImpl = globalThis.fetch, live = false, allowPaidRun = false, maxCostUsd = 0.00015, limit = 30, fixture, timeoutMs = 30_000 } = {}) {
  validateRepo(repo);
  const audit = { mode: live ? 'live-preflight' : 'offline-fixture', repo, ...ROUTE, sources: [...SOURCES], observedAt: new Date().toISOString(), networkRequests: 0, runAttempts: 0, possibleCharge: false, quotedCostUsd: null, actualCostUsd: null, budgetUsd: maxCostUsd, candidatesOnly: true, publicVisibility: live ? 'public-scraper-contract; not independently verified' : 'synthetic', syncGuaranteed: false };
  const fail = (code, message) => { throw new MonidError(code, message, audit); };
  if (typeof live !== 'boolean' || typeof allowPaidRun !== 'boolean') fail('INVALID_AUTHORIZATION', 'live and allowPaidRun must be explicit booleans.');
  if (!Number.isFinite(maxCostUsd) || maxCostUsd < 0 || maxCostUsd > HARD_CAP_USD || Number(maxCostUsd.toFixed(6)) !== maxCostUsd) fail('INVALID_BUDGET', 'Budget must be between 0 and 0.001 USD with at most six decimal places; it is never rounded up.');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail('INVALID_LIMIT', 'limit must be an integer between 1 and 100.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) fail('INVALID_TIMEOUT', 'Timeout must be between 1 and 60000 milliseconds.');
  if (!live) {
    if (allowPaidRun) fail('LIVE_REQUIRED', 'A paid run additionally requires live=true.');
    const result = normalizeIssues(fixture ?? demoFixture(repo), repo);
    return { issues: result.issues, audit: { ...audit, status: 'synthetic-demo', dropped: result.dropped, hasMore: result.hasMore } };
  }
  if (fixture !== undefined) fail('FIXTURE_IN_LIVE', 'A fixture cannot be supplied in live mode.');
  if (typeof apiKey !== 'string' || !apiKey.trim() || /\s/.test(apiKey)) fail('MISSING_API_KEY', 'A nonempty Monid API key is required for live mode.');
  if (typeof fetchImpl !== 'function') fail('INVALID_FETCH', 'fetchImpl must be a fetch-compatible function.');
  const post = async (path, body) => {
    audit.networkRequests++;
    let response;
    try { response = await fetchImpl(`${API}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }); }
    catch { fail('REQUEST_FAILED', 'Request failed or timed out; no automatic retry. A run may already be billed.'); }
    if (response.status === 202) fail('ASYNC_ACCEPTED', 'Server accepted an asynchronous run; stopped without polling. A charge may have occurred.');
    if (response.status !== 200) {
      if (path === 'run' && response.status === 400) {
        let error;
        try { error = await boundedJson(response); } catch { fail('INVALID_RESPONSE', 'Response was not bounded valid JSON; stopped without retry.'); }
        if (error?.code === 400 && error?.errorCode === 'MAX_COST_EXCEEDED') {
          audit.possibleCharge = false;
          fail('MAX_COST_EXCEEDED', 'Server rejected the estimated cost before saving or charging the run.');
        }
      }
      fail('HTTP_ERROR', `Monid returned HTTP ${Number(response.status)}; stopped without retry.`);
    }
    try { return await boundedJson(response); } catch { fail('INVALID_RESPONSE', 'Response was not bounded valid JSON; stopped without retry.'); }
  };
  const discovery = await post('discover/endpoints', { q: 'Litescrape List GitHub Issues /github/issues', limit: 5, readonly: true, flatten: true });
  const routes = Array.isArray(discovery?.items) && Number.isInteger(discovery.total) && discovery.total >= discovery.items.length ? discovery.items.filter(item => item?.provider === ROUTE.provider && item?.endpoint === ROUTE.endpoint) : null;
  if (!Array.isArray(routes) || routes.length !== 1) fail('ROUTE_UNVERIFIED', 'Discovery must return exactly one matching Litescrape GitHub Issues route.');
  verifyRouteMetadata(routes[0], fail);
  const discoverPrice = priceOf(routes[0].price, maxCostUsd, fail);
  const inspected = await post('inspect', ROUTE);
  verifyRouteMetadata(inspected, fail);
  const inspectPrice = priceOf(inspected.price, maxCostUsd, fail);
  if (inspectPrice !== discoverPrice) fail('PRICE_CHANGED', 'Discover and inspect disagree on price; stopped.');
  audit.quotedCostUsd = inspectPrice;
  const [owner, name] = repo.split('/');
  const input = verifiedInput(inspected, { owner, repo: name, state: 'open', limit }, fail);
  audit.preflightVerified = true;
  if (!allowPaidRun) return { issues: [], audit: { ...audit, status: 'preflight-only' } };
  audit.mode = 'live'; audit.runAttempts = 1; audit.possibleCharge = true;
  audit.serverMaxCostUsd = maxCostUsd;
  const run = await post('run', { ...ROUTE, input, maxCost: maxCostUsd });
  if (run?.provider !== ROUTE.provider || run?.endpoint !== ROUTE.endpoint || run?.status !== 'COMPLETED' || run?.providerResponse?.httpStatus !== 200 || run.providerResponse.error != null || run.output?.billingBasis === 'ESTIMATED') fail('RUN_UNVERIFIED', 'Run was not a completed successful provider response from the verified route.');
  audit.actualCostUsd = reportedCostOf(run.billing, fail);
  if (audit.actualCostUsd !== null && audit.actualCostUsd > maxCostUsd) fail('ACTUAL_COST_EXCEEDED', 'Reported cost exceeded the preflight budget; no further requests made.');
  if (run.price !== undefined && priceOf(run.price, maxCostUsd, fail) !== inspectPrice) fail('PRICE_CHANGED', 'Run price differs from the inspected quote; no further requests made.');
  let result;
  try { result = normalizeIssues(run.output, repo); } catch { fail('OUTPUT_UNVERIFIED', 'Run output did not match the documented issue envelope.'); }
  if (run.output.issues.length > limit) fail('OUTPUT_LIMIT_EXCEEDED', 'Provider returned more rows than the inspected limit.');
  return { issues: result.issues, audit: { ...audit, status: 'completed', dropped: result.dropped, hasMore: result.hasMore } };
}

async function cli() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Offline: node source/monid.mjs [--repo owner/repository]\nFree preflight: node source/monid.mjs --live --repo owner/repository --max-cost-usd 0.00015\nOne run attempt: add --allow-paid-run. Key: MONID_API_KEY environment variable only.\nNo pagination, retries or polling. Server may return 202; charges may occur.');
    return;
  }
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--live' || arg === '--allow-paid-run') { const name = arg === '--live' ? 'live' : 'allowPaidRun'; if (name in options) throw new Error('Duplicate flag.'); options[name] = true; }
    else if (['--repo', '--max-cost-usd', '--limit'].includes(arg)) {
      const name = { '--repo': 'repo', '--max-cost-usd': 'maxCostUsd', '--limit': 'limit' }[arg];
      if (name in options || i + 1 >= args.length) throw new Error('Missing or duplicate option.');
      options[name] = name === 'repo' ? args[++i] : Number(args[++i]);
    } else throw new Error('Unknown option. Use --help. API keys are accepted only from the environment.');
  }
  if (options.live && (!options.repo || options.maxCostUsd === undefined)) throw new Error('Live CLI requires --repo and --max-cost-usd.');
  if (options.live) options.apiKey = process.env.MONID_API_KEY;
  console.log(JSON.stringify(await listIssues(options), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli().catch(error => { console.error(JSON.stringify({ error: error.code ?? 'INVALID_REQUEST', message: error.message, ...(error.audit ? { audit: error.audit } : {}) }, null, 2)); process.exitCode = 1; });
}
