# ADR-011: public SEO/AEO/GEO can proceed independently

Status: Proposed.

Accountable owner: Frontend lead and content owner — unassigned; actual delivery assignee must be confirmed.

Updated: 2026-11-28.

[Decision log](../../PLAN.md#decision-log) · [Execution sequence](../EXECUTION.md) · [ADR index](README.md)

Run public discovery work alongside backend milestones once truthful product copy is available. Server-render meaningful home/about content; keep existing animations as client islands and public rendering independent of auth bootstrap. Add accurate typed metadata, configured canonical origin, social previews and public-only sitemap/robots. Next.js 15 supports [metadata](https://nextjs.org/docs/15/app/api-reference/functions/generate-metadata), [sitemap](https://nextjs.org/docs/15/app/api-reference/file-conventions/metadata/sitemap) and [robots](https://nextjs.org/docs/15/app/api-reference/file-conventions/metadata/robots) server exports.

Correct unrelated Vidhya AI/ERP claims and broken CTAs without inventing features, ratings, prices, contacts or statistics. Use concise visible answers explaining the real QR workflow and limitations. Only matching visible facts go into relevant JSON-LD; safely escape serialized markup. Google documents no special AI text/schema requirement or guarantee of indexing, rankings or citations; `llms.txt` is optional experimentation, not a release gate. See [AI search guidance](https://developers.google.com/search/docs/appearance/ai-features) and [structured-data policy](https://developers.google.com/search/docs/appearance/structured-data/sd-policies).

Private/auth routes, APIs, QR resources and exports stay out of discovery artifacts. Enforce auth and private/no-store, plus appropriate noindex; robots guidance is not a data boundary and crawl-blocking can hide noindex. See [noindex behavior](https://developers.google.com/search/docs/crawling-indexing/block-indexing). Target mobile/desktop p75 LCP <=2.5 s, INP <=200 ms and CLS <=0.1; verify production HTML, links and lab performance, then field data/Search Console after deployment. [Web Vitals](https://web.dev/articles/vitals) defines these thresholds; a Lighthouse score alone proves neither field quality nor ranking.
