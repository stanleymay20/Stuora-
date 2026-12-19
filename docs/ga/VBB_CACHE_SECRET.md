# VBB cache secret

`VBB_CACHE_HMAC_SECRET` is an Edge Function secret of `external-data`. It only turns typed stops into cache keys that nobody can test guesses against. It opens nothing.

| Situation | Behaviour |
|---|---|
| Not set | No caching. Searches work and ask VBB every time |
| Under 32 characters, fewer than 10 different characters, or equal to any other secret of the function | Refused: no caching |
| Valid | Stops are kept 7 days, stop-to-stop trips 60 seconds |
| Cache table unreachable | Searches work without the cache |

There is never a fallback to the service-role key or to plain text. The start-up log says `transitCache: on`, `off` or `refused`, never the value. Per-member and platform limits, and the pause after VBB refuses us, work in every case.

**Set it (owner).** Use a different value for staging and production:

1. Create it on your computer: `openssl rand -base64 48`
2. Paste it into Supabase > Edge Functions > Secrets. Never into chat, the repository or CI.
3. Redeploy `external-data` and look for `transitCache: on`.

**Rotate it** yearly, at once after suspected exposure, or when someone with access leaves: replace the value and redeploy. No overlap period is needed. The old rows can no longer be found, stops are looked up once again, and expired rows are deleted by later cache writes. During the change, instances with the old and new value simply do not share answers.

**After suspected exposure**, also delete the old rows with `delete from private.external_cache where provider in ('vbb-place','vbb-trip');`. Someone with the secret **and** the table could test which stops were searched in the past week. The rows name no member, and never an address.
