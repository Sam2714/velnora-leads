# Velnora Leads

> A zero-credit local lead-generation dashboard for marketing agencies.

A low-credit prospecting dashboard for a marketing agency. It gathers public local-business records from OpenStreetMap, accepts CSV uploads, deduplicates records, scores lead completeness, and stores a simple outreach pipeline.

## Start

1. In this folder, run `npm start`.
2. Open `http://localhost:3030`.
3. Set a market such as `Pune, India`, save it, then select **Refresh public data**.

No package install or API key is needed. The server persists its working data in `data.json` (created on first use).

## Verify before use

Run `npm run check` to validate the server and browser JavaScript syntax.

## Refresh and cost controls

- Pick daily, every 2 days, or every 3 days in the dashboard. The refresh scheduler works while the server is running; use a system task scheduler to keep it running continuously.
- The public source only requests openly listed business metadata. It does not collect private LinkedIn details, infer personal emails, or scrape restricted platforms.
- CSV is the best low-cost way to add leads from directories, referrals, event lists, or a paid supplier you already use.
- Keep paid enrichment as an optional later integration, with a quota/budget cap and explicit API key in environment variables—not in source code.

## CSV columns

`name, category, city, address, website, email, phone, notes`

Records are matched on normalized website, phone, or business name + city. Existing records are refreshed rather than duplicated.
