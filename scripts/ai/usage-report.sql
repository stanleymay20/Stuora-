-- What the assistant really used, from the budget ledger (kept for two days). Read-only and
-- without any student data. Compare "used_tokens" with the provider's own console for the same
-- UTC day: if the console shows more, the limits in private.ai_provider_limits are too high.
-- "over_reserved" must be 0: a call that used more than it reserved means the estimate is wrong.
select l.provider,
  count(r.id) as calls,
  count(r.id) filter (where r.settled_at is null) as unsettled,
  coalesce(sum(r.tokens), 0) as reserved_tokens,
  coalesce(sum(r.used_tokens), 0) as used_tokens,
  count(r.id) filter (where r.used_tokens > r.tokens) as over_reserved,
  max(round(r.used_tokens::numeric / r.tokens, 2)) as highest_used_share,
  case when b.day_start = date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' then b.day_requests else 0 end as day_requests_used,
  l.day_requests as day_requests_limit,
  case when b.day_start = date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' then b.day_tokens else 0 end as day_tokens_used,
  l.day_tokens as day_tokens_limit
from private.ai_provider_limits l
left join private.ai_provider_budget b using (provider)
left join private.ai_provider_reservations r using (provider)
group by l.provider, l.day_requests, l.day_tokens, b.day_start, b.day_requests, b.day_tokens
order by l.provider
