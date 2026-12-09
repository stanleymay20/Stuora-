# IMPORTANT — GISMATE commercial sustainability and Business Hub

Date: 9 December 2026
Status: Founder-priority strategy; proposed pricing and implementation backlog, not validated revenue or permission to launch billing.
Related release: draft PR #56; see [GA rollout pack](GISMATE_GA_ROLLOUT.md).

## Purpose
GISMATE must become financially self-sustaining, not merely a technically finished application. Keep registration and essential community services free to everyone eligible (16+); university verification remains optional and only unlocks student-exclusive opportunities. Prefer businesses paying to reach the community over charging members to participate. Prioritize B2B sales and customer acquisition alongside beta preparation.

## Proposed revenue models (EUR, illustrative; validate willingness to pay)
| Product | Proposed price |
|---|---:|
| Employer job advertisement | 19–49/post |
| Founding business partner | 29/month |
| Business subscription | 49/month starting point; test 29–99 |
| Sponsored offers | 25–99/month |
| Featured housing | 4.99–19.99 |
| Marketplace boost | 1.99–4.99 |
| Event ticket commission | 3–5% subject to legal/payment review |
| Affiliate commissions | Negotiated, disclosed |
| Optional Plus | 4.99/month |
| Institution | 199–999/month |
| Sponsored career events | 250–2,000/event |

Free: housing, marketplace, jobs, events, trips, messaging, general communities, optional university verification, limited AI, subject to safety and actual qualified features.
Plus: expanded AI allowance, CV/cover-letter support, interview prep, search alerts, ad-free experience.
Business: verified profile, defined job posting and promotion quotas, sponsored offers/events, aggregate campaign analytics and billing.
Institution: community management, announcements, aggregate engagement analytics and career services; no access to private student records by default.
Do not charge jobseekers to apply. Keep unpaid listings useful. Avoid dark patterns, selling personal data and personalized ads to minors. Label sponsored content visibly. Never promise reach, applications or conversions not supported by actual metrics.

## Initial sustainability targets
- EUR 100/month gross: initial infrastructure target, not full business break-even; three EUR 49 business customers produce EUR 147 gross.
- EUR 500/month: early commercial traction; 20 founding partners at EUR 29 = EUR 580/month (EUR 6,960 annualized if retained).
- EUR 2,500/month local expansion, EUR 10,000 national, EUR 50,000+ international: aspirational milestones, not forecasts.
- Example: 1,000 active users, 3% Plus conversion, 10 businesses and 10 incremental EUR 19 job posts = EUR 829.70/month gross (avoid double-counting bundled ads). Track recurring revenue separately from one-off fees.
- Proposed initial budget: domains ~EUR 15/year (unapproved), eligible free hosting/email, Supabase paid capacity only with owner approval, AI usage EUR 10–30 and monitoring EUR 10–20/month indicative, Apple membership renewal subject to verification. Include VAT, transaction/store fees, refunds, support, legal/accounting, moderation, storage and variable AI costs in actual unit economics. No purchase authorized by this document.

## P0 business validation — parallel to beta readiness
- [ ] Interview prospective businesses in Berlin, Potsdam and Brandenburg: restaurants, care employers, hotels, accommodation providers, language/driving schools, startups, event organizers and universities.
- [ ] Validate demand, acceptable pricing and distribution; recruit founding partners without promising unqualified features or collecting payments before legal/operational clearance.
- [ ] Track leads, qualified conversations, pilot commitments, conversion, churn, MRR, contribution margin and customer acquisition cost. Measure genuine active users and engagement.
- [ ] Define founding partner offer: EUR 29/month proposed, limited initial cohort of 20, explicit deliverables and cancellation terms. No fabricated testimonials or commitments.

## P1 Business Hub — inspect existing implementation first; do not rebuild
- [ ] Audit existing Business navigation, publisher roles, offers, job moderation, company verification and analytics. Reuse existing code and preserve Uni/Life/Business structure.
- [ ] Design verified business accounts, role-based dashboards, job publishing and offers, sponsored placement review, campaign limits, aggregate analytics, and admin moderation.
- [ ] Design server-authoritative entitlement and billing ledger, subscriptions, invoices, webhook signature verification, idempotency, refund/cancellation workflows and audit trails. Evaluate Stripe or suitable provider; use sandbox only until explicit launch authorization.
- [ ] Implement per-product quotas, transparent pricing, labeled ads, fraud safeguards, moderation and consent controls. No client-trusted payment status.
- [ ] Review German/EU tax and invoicing, consumer/marketplace obligations, GDPR, DSA advertising rules and Apple/Google billing rules for each SKU and platform before enabling purchases. Event payments/commissions require separate payment-flow and liability review.
- [ ] Define unit economics and cost guardrails for AI and other usage; no unbounded spend. Test permissions, cross-tenant isolation, webhook replay, subscription expiry, refunds, abuse, accessibility and privacy.

## Release constraints
Revenue strategy is important but must not bypass GA/security/legal gates or delay core beta unnecessarily. Keep billing and monetization feature-flagged off until verified readiness and explicit owner authorization. No additional expenditure, live charges, production changes, paid campaigns, or disruption to other projects without approval. Use actual evidence; update this document and the issue as decisions are validated.
