# Bounty Desk

Check a public GitHub bounty before spending a day on it. Compare the original price with later updates, prize rules and prerequisites. Every example links back to its source. No accounts are needed for the case files.

## Use it

Open **[Bounty-Desk.html](Bounty-Desk.html)** in a current browser. Select **Listing only**, switch to **With checks**, then try a question in English or Chinese. Change cases to compare the same question across projects. Select **Full review** to see all the evidence.

- **What could stop me from starting?** brings forward status changes and conditions.
- **Who actually offered this amount?** focuses on price and provenance. A comment may come from a contributor.
- **What should I ask the maintainer?** surfaces a next step. Copying a question never sends it.
- **How it works → Try offline import** runs a fictional $250 example through the import view. One pull request was filtered out in the local adapter. This example has no remote links.

**Check issue** and **Refresh from GitHub** make anonymous, read-only requests to GitHub for a public issue and up to one comment page. Long threads use the final page and show an incomplete-evidence notice. The four dated case files remain available for comparison. A separate linked policy or dependency is checked by hand only in the dated examples.

## How it works

A small bilingual classifier runs locally on the question alone. It learns a softmax classifier on TF-IDF vectors from hand-labelled examples, then selects a view for money, blockers or follow-up. A weak or close match falls back to the complete review. Separate rules read the issue text and comment metadata. They never mark payment as received. Inspect **OpenUI source** under a result to see the exact program sent to the [OpenUI renderer](https://www.openui.com/docs/openui-lang/renderer).

The app composes five [OpenUI components](https://www.openui.com/docs/openui-lang/defining-components) with fixed enums, booleans and evidence indices. The renderer assembles a different report when the question, evidence or mode changes. User and provider text stays outside the program. The local model is a text classifier, with no generative language model or cloud inference. The app does not write to GitHub or store session lists.

## Optional issue source

[The Node adapter](source/README.md) can produce a JSON file for **Import Monid JSON**. Run `node source/monid.mjs` for an offline example or use [the included sample](monid-example.json). The UI treats imports as unverified. Importing replaces the temporary list. Input is limited to 100 issues and 2 MB. Only import public, sanitized material. An untrusted file can misstate its origin or contents.

The simulator uses a synthetic provider response. Authenticated Monid requests and billing have not been tested. The page never calls Monid and holds no API key. For a matching completed import, the green summary shows the estimate and cost reported in the file for the whole query, in USD to six decimal places. A missing cost stays unknown. A reported zero is shown as zero. The amount in the issue is a separate figure. A completed adapter export with no retained issues shows an empty-page summary, including filtered PRs, whether another page is reported and available query costs. It does not request another page. Clear the session list or select a case to return to the examples. Refreshing a case checks its public discussion on GitHub and does not rerun the import.

The adapter uses [endpoint search](https://monid.ai/docs/api-reference/discover/semantic-endpoint-search-ranked-cards) and [inspection](https://monid.ai/docs/api-reference/inspect/get-full-endpoint-details) to compare fixed per-call prices. When authorized to run, it sends the [estimated cost limit](https://monid.ai/docs/api-reference/runs/start-an-endpoint-run) and makes one attempt. This limit applies to the estimate. Actual charges and credit availability need separate verification. A simulated response in the test suite exercises the path from a provider response through the import to the bilingual interface without a network request.

## Rebuild and test

Tested with Node.js 24.15.0 and npm. From this directory run

```sh
npm ci --legacy-peer-deps --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

The build creates a self-contained HTML file and third-party license notices. The test suite uses local fixtures for API calls. Keep [THIRD-PARTY.txt](THIRD-PARTY.txt) with the HTML when copying it.

## Limits

Dollar signs are treated as possible USD mentions unless a known non-USD currency is detected. The first amount can be unrelated to the reward. English wording, dates, Markdown, negation and unseen comments can all affect a result. An issue author may lack authority to pay. Verify current terms, funding, acceptance criteria and payment arrangements with the project owner. This tool reviews public listings only. It does not evaluate a person's eligibility, recommend candidates or verify account balances.

Created with assistance from Codex. Case files are condensed public observations dated December 16, 2026. They contain no private correspondence.
