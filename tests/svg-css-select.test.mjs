import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import test from 'node:test';

// package.json overrides css-select to 7 under react-native-svg (GHSA-42h4-gpjh-8xhf and five more in domutils).
// This runs react-native-svg's REAL <style> inliner (lib/commonjs/css/css.js) on real SVG source with the installed
// css-select, so an incompatible override fails here. Only the React Native view layer is stubbed.
const require = createRequire(import.meta.url);
const load = Module._load;
function inliner() {
  Module._load = function (request, parent, ...rest) {
    if (request === './xmlTags') return { tags: new Proxy({}, { get: (_, tag) => tag }) };
    if (request === 'react-native-svg') return load.call(this, require.resolve('react-native-svg/lib/commonjs/xml.js'), parent, ...rest);
    if (request === 'react-native' || request === './utils/fetchData') return {};
    return load.call(this, request, parent, ...rest);
  };
  try {
    const { inlineStyles } = require('react-native-svg/lib/commonjs/css/css.js');
    const { parse } = require('react-native-svg/lib/commonjs/xml.js');
    return svg => parse(svg, inlineStyles);
  } finally { Module._load = load; }
}
const styles = ast => {
  const out = {}, seen = new Set();
  (function walk(n) {
    if (!n || typeof n !== 'object' || seen.has(n)) return;
    seen.add(n);
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.props?.id) out[n.props.id] = n.props.style ?? {};
    walk(n.children); walk(n.props?.children);
  })(ast);
  return out;
};

test('the patched css-select is the one react-native-svg loads', () => {
  const svg = createRequire(require.resolve('react-native-svg/package.json'));
  const select = createRequire(svg.resolve('css-select'));
  const version = r => JSON.parse(require('node:fs').readFileSync(r, 'utf8')).version;
  const dir = p => p.replace(/(node_modules\/[^/]+)\/(?!.*node_modules\/).*/, '$1/package.json');
  assert.match(version(dir(svg.resolve('css-select'))), /^7\./);
  assert.ok(version(dir(select.resolve('domutils'))).localeCompare('4.1.0', undefined, { numeric: true }) >= 0);
});

// Expected values = the output of css-select 5.2.2 + domutils 3.2.2 (the versions before the override), compared 23 Dec.
test('SVG <style> rules reach the right elements: tag, class, id, child, sibling, attribute, order, inline style', () => {
  assert.deepEqual(styles(inliner()(`<svg xmlns="http://www.w3.org/2000/svg"><style>
    rect { fill: red; stroke: black }
    .hot { fill: orange }
    #one { stroke-width: 3 }
    g > circle { fill: blue }
    rect + circle { stroke: green }
    path[id="attr"] { opacity: 0.5 }
    .late { fill: pink } .late { fill: teal }
  </style>
    <rect id="plain"/><rect id="one" class="hot"/><circle id="sib"/>
    <g id="grp"><circle id="kid"/><path id="attr"/></g>
    <path id="late" class="late"/><rect id="inline" style="fill: white"/><ellipse id="none"/></svg>`)), {
    plain: { fill: 'red', stroke: 'black' },
    one: { fill: 'orange', stroke: 'black', strokeWidth: '3' },
    sib: { stroke: 'green' },
    grp: {},
    kid: { fill: 'blue' },
    attr: { opacity: '0.5' },
    late: { fill: 'teal' },
    inline: { fill: 'white', stroke: 'black' },
    none: {},
  });
});
