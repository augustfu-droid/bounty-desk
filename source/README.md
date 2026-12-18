# Monid issue import

Read public GitHub issues from one repository. The default run uses an in-memory example and makes no network requests. Node.js 24 is sufficient.

```sh
node source/monid.mjs
node --test source/monid.test.mjs
```

## Import a file

Open **Import Monid JSON** in Bounty Desk and select a sanitized export. Try `monid-example.json` first. A successful export contains `issues` and `audit`. Each issue carries a public URL, title, state, body and optional update date. The audit records dropped rows and whether another page may exist. The page treats all file contents as unverified.

## Optional authenticated preflight

Use this only with permission to send a public repository name to Monid. Set `MONID_API_KEY` in your own environment. Keep it out of files, browser code and command arguments. Replace the example with one public repository.

```sh
node source/monid.mjs --live --repo demo-owner/demo-repository --max-cost-usd 0.00015
```

This checks the route, input format and price without calling the run endpoint. Confirm available credits and your spending authorization separately. Adding `--allow-paid-run` enables **one potentially billable attempt**. Each invocation has its own budget. There are no automatic retries, redirects, additional pages or polls.

For library use, call `listIssues({repo, apiKey, live, allowPaidRun, maxCostUsd, limit})`. Both flags default to false. A run requires both flags to be true. The default budget is USD 0.00015 and the maximum is USD 0.001 per invocation. The limit defaults to 30 rows and accepts 1 to 100. Supply `fixture` for offline tests or inject `fetchImpl` for a mock transport. Errors expose a code and an audit summary.

## How the checks work

1. [Endpoint discovery](https://monid.ai/docs/api-reference/discover/semantic-endpoint-search-ranked-cards) takes a query in `q` and returns `items`. The adapter requests read-only, flattened results. It requires one exact match for the candidate provider `litescrape` and endpoint `/github/issues`.
2. [Inspection](https://monid.ai/docs/api-reference/inspect/get-full-endpoint-details) must agree with discovery on the route and a single fixed USD price per call within budget. Variable pricing, additional pricing conditions, unsupported schemas and ambiguous matches stop the run. The adapter checks the provider's declared schema for `owner`, `repo`, `state` and `limit`. It sends a verified JSON POST through `input.body` or a verified GET through `input.queryParams`.
3. [Run](https://monid.ai/docs/api-reference/runs/start-an-endpoint-run) receives the validated budget in `maxCost` with up to six decimal places. **This limits the estimate.** The provider may charge for a run that times out. A response of HTTP 202 indicates acceptance with an unresolved outcome. Check the account before considering another attempt. Success requires HTTP 200, a matching completed route, provider HTTP 200 and a valid issue payload. Synthetic estimated results are rejected.
4. The [OpenAPI contract](https://monid.ai/openapi.json) defines the reported charge in `billing.reportedCost`. The adapter converts whole microdollars, cents or dollars into `audit.actualCostUsd`. Missing billing stays unknown. Malformed billing and costs over budget cause an error after the attempt. This cannot reverse a charge.
5. Only explicit issue rows with `is_pull_request: false` and a matching GitHub issue URL are retained. Pull requests, duplicates, invalid rows, foreign repositories and explicit private flags are excluded. A URL alone cannot prove public visibility. Verify the discussion, eligibility and payment terms before taking on work.

## Evidence and limits

The [Monid GitHub catalog](https://monid.ai/tools/github) lists the [Litescrape GitHub Issues tool](https://litescrape.com/docs/github-issues) at USD 0.00015 per call on December 16, 2026. The tests use synthetic data. Authenticated routing, provider ID, schema, live price, response timing, billing and enforcement of the estimate limit remain untested. No account or real run was needed for these tests.
