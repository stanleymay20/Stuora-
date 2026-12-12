import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measure} from '../scripts/check-jobsearch-de.mjs';
test('Coverage rejects text-only matches, duplicates, withdrawals, stale and ambiguous dates', () => {
  const ad={id:'a', removed:false, workplace_address:{country:'Tyskland'},
    application_deadline:'2026-12-13T10:00:00+01:00', publication_date:'2026-12-10T10:00:00Z'};
  const now='2026-12-12T10:00:00.000Z';
  assert.deepEqual(measure({hits:[ad,ad,{...ad,id:'b',removed:true},
    {...ad,id:'c',workplace_address:{country:'Sverige'},headline:'Tyskland'},
    {...ad,id:'d',application_deadline:now},{...ad,id:'e',application_deadline:null},
    {...ad,id:'f',removed_date:now}]},Date.parse(now)),{
    checkedUTC:now,sampled:7,germanNonRemoved:3,unknownDeadline:1,activeDated:1,publishedWithinWeek:1});
  assert.throws(()=>measure({}), /Unexpected/);
});
