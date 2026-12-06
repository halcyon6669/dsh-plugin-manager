/* Headless tests for dsh-offline-market (merged plugin).
 * - Host half: load real index.js with stubbed node:fs/zlib/cordis services.
 * - Client half: load real client.js in a vm with a tiny React hook shim.
 * No DSH instance required.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const zlib = require('zlib');

const DIR = fs.existsSync(path.join(__dirname, 'index.js'))
  ? __dirname
  : path.join(__dirname, 'dsh-offline-market');
const hostSrc = fs.readFileSync(path.join(DIR, 'index.js'), 'utf8');
const clientSrc = fs.readFileSync(path.join(DIR, 'client.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8'));

let passed = 0, failed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ok  - ' + name); }
  catch (e) { failed++; console.log('  FAIL- ' + name + ': ' + (e && e.stack || e)); }
}

// ---------------------------------------------------------------------------
// Build a fake .tgz: a gzip of a tar containing package/package.json.
// ---------------------------------------------------------------------------
function tarHeader(name, size) {
  const h = Buffer.alloc(512, 0);
  h.write(name, 0, 100, 'utf8');
  h.write('0000644\0', 100, 8, 'utf8');
  h.write('0000000\0', 108, 8, 'utf8');
  h.write('0000000\0', 116, 8, 'utf8');
  h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'utf8');
  h.write('00000000000\0', 136, 12, 'utf8');
  h[156] = '0'.charCodeAt(0);
  h.write('ustar\0', 257, 6, 'utf8');
  h.write('00', 263, 2, 'utf8');
  return h;
}
function makeTgz(pkg) {
  const json = Buffer.from(JSON.stringify(pkg), 'utf8');
  const pad = Buffer.alloc((512 - (json.length % 512)) % 512, 0);
  const tar = Buffer.concat([tarHeader('package/package.json', json.length), json, pad, Buffer.alloc(1024, 0)]);
  return zlib.gzipSync(tar);
}

// ---------------------------------------------------------------------------
// HOST tests
// ---------------------------------------------------------------------------
console.log('\nHost half:');
ok('index.js has no forbidden bare imports', () => {
  assert.ok(!/from ['"]zod['"]/.test(hostSrc), 'must not import zod');
  assert.ok(!/from ['"]semver['"]/.test(hostSrc), 'must not import semver');
});
ok('index.js reads error.diagnostic (fixes bare operation-error)', () => {
  // One helper now maps a ManagementError to user-facing text; every payload
  // that can fail must go through it rather than re-implementing the fallback.
  assert.ok(/function describeFailure\(err\)/.test(hostSrc), 'describeFailure missing');
  assert.ok(/err\.diagnostic \|\| err\.message \|\| code/.test(hostSrc),
    'describeFailure must fall back diagnostic -> message -> code');
  assert.ok(/const detail = describeFailure\(result && result\.error\)/.test(hostSrc),
    'installPayload must use describeFailure');
  assert.ok(/const detail = describeFailure\(result && result\.error\)/.test(hostSrc));
  assert.ok(!/err\.diagnostic \|\| err\.message \|\| err\.code/.test(hostSrc),
    'no second copy of the fallback chain');
});
ok('index.js uses sidecar state instead of configEditor writes for source', () => {
  assert.ok(/STATE_FILE = '\.dsh-offline-market\.json'/.test(hostSrc));
  assert.ok(/route === '\/upgrade'/.test(hostSrc));
});

const norm = (f) => String(f).replace(/\\/g, '/');
const virtualFiles = {
  '/dir/demo-1.0.0.tgz': makeTgz({ name: 'demo-plugin', version: '1.0.0' }),
  '/dir/demo-1.1.0.tgz': makeTgz({ name: 'demo-plugin', version: '1.1.0' }),
  '/dir/demo-0.9.0.tgz': makeTgz({ name: 'demo-plugin', version: '0.9.0' }),
  '/dir/other-2.0.0.tgz': makeTgz({ name: 'other-plugin', version: '2.0.0' }),
  '/dir/broken.tgz': Buffer.from('not a tgz'),
};
const fsStub = {
  readFileSync: (f) => {
    const key = norm(f);
    if (virtualFiles[key] === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return virtualFiles[key];
  },
  readdirSync: (d) => {
    const dir = norm(d);
    return Object.keys(virtualFiles).filter(f => f.startsWith(dir + '/')).map(f => ({
      name: path.basename(f), isFile: () => true,
    }));
  },
  mkdirSync: () => {},
  writeFileSync: (f, buf) => { virtualFiles[norm(f)] = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf)); },
  unlinkSync: (f) => {
    const key = norm(f);
    if (virtualFiles[key] === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    delete virtualFiles[key];
  },
};
let remoteBuffer = makeTgz({ name: 'remote-plugin', version: '3.2.1' });
// Stand-in registry: package name → dist-tags payload. The host resolves update
// state through `/-/package/<name>/dist-tags`, so tests declare what a package
// publishes with serveVersion(); names never declared answer 404.
const registry = { tags: {}, byHost: {}, calls: [], delayMs: 0, inFlight: 0, maxInFlight: 0, hang: new Set(), fail: new Set() };
const serveVersion = (name, version) => { registry.tags[name] = { latest: version }; };
const fetchStub = async (url) => {
  const text = String(url);
  if (text.includes('missing.tgz')) return { ok: false, status: 404 };
  if (text.includes('/-/package/')) {
    registry.calls.push(text);
    const match = /\/-\/package\/(.+?)\/dist-tags$/.exec(text);
    const pkg = match ? decodeURIComponent(match[1]) : '';
    const host = /^(https?:\/\/[^/]+)/.exec(text);
    const perHost = host && registry.byHost[host[1]];
    if (registry.hang.has(pkg)) return new Promise(() => {});
    if (registry.delayMs) {
      registry.inFlight++;
      registry.maxInFlight = Math.max(registry.maxInFlight, registry.inFlight);
      await new Promise(r => setTimeout(r, registry.delayMs));
      registry.inFlight--;
    }
    if (host && registry.fail.has(host[1])) throw new Error('fetch failed');
    const tags = (perHost ? perHost[pkg] : registry.tags[pkg]);
    if (!tags) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => tags };
  }
  return {
    ok: true, status: 200,
    arrayBuffer: async () => remoteBuffer.buffer.slice(remoteBuffer.byteOffset, remoteBuffer.byteOffset + remoteBuffer.byteLength),
  };
};

(async () => {
  try {
    const code = hostSrc
      .replace(/^import .*$/gm, '')
      .replace(/export const inject/g, 'const inject')
      .replace(/export function apply/g, 'function apply');
    const factory = new Function(
      'readdirSync', 'readFileSync', 'basename', 'join', 'gunzipSync',
      'mkdirSync', 'writeFileSync', 'unlinkSync', 'fetch', 'URL', 'Buffer',
      code + '\nreturn { apply, inject };'
    );
    const hostMod = factory(
      fsStub.readdirSync, fsStub.readFileSync, path.basename, path.join, zlib.gunzipSync,
      fsStub.mkdirSync, fsStub.writeFileSync, fsStub.unlinkSync, fetchStub, URL, Buffer
    );

    const routes = {};
    const bundlesData = [
      { name: 'demo-plugin', version: '1.0.0', installed: true, availability: 'profile', enabled: true, removable: true },
      { name: 'fresh-plugin', version: '0.1.0', installed: true, availability: 'profile', enabled: true, removable: true },
      { name: 'dsh-offline-market', version: '1.1.0', installed: true, availability: 'profile', enabled: true, removable: true },
      { name: '@halcyon6669/dsh-plugin-manager', version: '1.2.0', installed: true, availability: 'profile', enabled: true, removable: true },
      { name: 'dsh-base', version: '0.0.1', installed: true, availability: 'installation', enabled: true, removable: false },
    ];
    const ctx = {
      pluginManager: {
        listBundles: async () => bundlesData,
        installBundle: async (spec, opts) => {
          ctx.lastInstall = { spec, opts };
          return { application: 'applied', changed: true, version: '1.1.0' };
        },
      },
      configEditor: { edit: async (entry, mutate) => {
        ctx.editorCalled = true;
        const next = mutate(config);
        // Keep the legacy /config test config-stable; registry-persistence test writes back.
        if (next.registry !== undefined) Object.assign(config, { registry: next.registry });
      } },
      fiber: { entry: {} },
      get: (name) => ctx[name],
      effect: (fn) => fn(),
      webServer: { register: ({ path, handler }) => { routes[path] = handler; return () => {}; } },
    };
    const config = { tgzDir: '/dir', registry: '' };
    hostMod.apply(ctx, config);
    const handler = routes['/plugins/offline-market/api'];
    ok('registers webServer prefix route', () => assert.ok(handler, 'route registered'));

    function req(method, url, body) {
      const request = {
        method, url,
        async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)); },
      };
      let status, payload;
      const response = {
        writeHead: (s) => { status = s; },
        end: (text) => { payload = JSON.parse(text); },
      };
      return handler(request, response).then(() => ({ status, payload }));
    }

    // --- GET /bundles: unified list ---
    const bundles = await req('GET', '/plugins/offline-market/api/bundles');
    ok('GET /bundles returns ok', () => assert.strictEqual(bundles.payload.ok, true));
    ok('marks installed-with-newer as update', () => {
      const row = bundles.payload.rows.find(r => r.name === 'demo-plugin');
      assert.ok(row, 'demo-plugin present');
      assert.strictEqual(row.status, 'update');
      assert.strictEqual(row.installed, '1.0.0');
      assert.strictEqual(row.available, '1.1.0');
    });
    ok('marks brand-new tgz as install', () => {
      const row = bundles.payload.rows.find(r => r.name === 'other-plugin');
      assert.ok(row, 'other-plugin present');
      assert.strictEqual(row.status, 'install');
    });
    ok('lists installed plugin with no tgz and no source as current', () => {
      const row = bundles.payload.rows.find(r => r.name === 'fresh-plugin');
      assert.ok(row, 'fresh-plugin must be listed');
      assert.strictEqual(row.status, 'current');
      assert.strictEqual(row.installed, '0.1.0');
      assert.strictEqual(row.basename, '');
      assert.strictEqual(row.spec, '');
    });
    ok('rows carry enabled and removable from listBundles', () => {
      const row = bundles.payload.rows.find(r => r.name === 'demo-plugin');
      assert.strictEqual(row.enabled, true);
      assert.strictEqual(typeof row.removable, 'boolean');
    });
    ok('never lists itself (old or new name) or installation-provided bundles', () => {
      const names = bundles.payload.rows.map(r => r.name);
      assert.ok(!names.includes('dsh-offline-market'), 'must not list itself under the legacy name');
      assert.ok(!names.includes('@halcyon6669/dsh-plugin-manager'), 'must not list itself under the new name');
      assert.ok(!names.includes('dsh-base'), 'must not list installation bundles');
    });
    ok('reports scan stats with ms/checked/cached', () => {
      const s = bundles.payload.stats;
      assert.strictEqual(typeof s.ms, 'number');
      assert.strictEqual(s.checked, 2);   // demo + fresh; self and installation are excluded
      assert.strictEqual(s.cached, 0);
    });
    ok('skips broken tgz and scans 5', () => {
      assert.strictEqual(bundles.payload.skipped, 1);
      assert.strictEqual(bundles.payload.scanned, 5);
    });
    ok('sorts update before install', () => {
      const statuses = bundles.payload.rows.map(r => r.status);
      assert.strictEqual(statuses.indexOf('update') < statuses.indexOf('install'), true, statuses.join(','));
    });
    ok('file: spec absolute with forward slashes', () => {
      const spec = bundles.payload.rows[0].spec;
      assert.ok(spec.startsWith('file:/dir/'), 'spec=' + spec);
      assert.ok(!spec.includes('\\'));
    });

    // --- GET /updates alias: only updates ---
    const updates = await req('GET', '/plugins/offline-market/api/updates');
    ok('GET /updates alias returns only update rows', () => {
      assert.strictEqual(updates.payload.count, 1);
      assert.strictEqual(updates.payload.rows[0].name, 'demo-plugin');
      assert.ok(!updates.payload.rows.some(r => r.name === 'other-plugin'));
    });

    // --- config ---
    const cfg = await req('GET', '/plugins/offline-market/api/config');
    ok('GET /config returns configured dir', () => assert.strictEqual(cfg.payload.tgzDir, '/dir'));
    const setCfg = await req('POST', '/plugins/offline-market/api/config', { tgzDir: '/newdir' });
    ok('POST /config persists via configEditor', () => {
      assert.strictEqual(setCfg.payload.ok, true);
      assert.ok(ctx.editorCalled);
    });

    // --- registry config ---
    const cfgReg = await req('GET', '/plugins/offline-market/api/config');
    ok('GET /config exposes registry unchanged across tgzDir edit', () => {
      assert.strictEqual(typeof cfgReg.payload.registry, 'string');
      assert.strictEqual(cfgReg.payload.registry, '');
      assert.strictEqual(cfgReg.payload.tgzDir, '/dir');
    });
    const setReg = await req('POST', '/plugins/offline-market/api/config', { registry: 'https://npm.example.test/' });
    ok('POST /config persists registry and keeps tgzDir', () => {
      assert.strictEqual(setReg.payload.ok, true);
      assert.strictEqual(setReg.payload.registry, 'https://npm.example.test/');
      assert.strictEqual(setReg.payload.tgzDir, '/dir');
      assert.strictEqual(setReg.payload.restarting, true);
    });
    const badCfg = await req('POST', '/plugins/offline-market/api/config', {});
    ok('POST /config with no settings -> 400', () => {
      assert.strictEqual(badCfg.status, 400);
      assert.strictEqual(badCfg.payload.error, '没有要保存的设置。');
    });

    // --- POST /install-npm ---
    const npmInstall = await req('POST', '/plugins/offline-market/api/install-npm', { name: 'dsh-db-mcp' });
    ok('install-npm installs by bare name with registry', () => {
      assert.strictEqual(npmInstall.payload.ok, true);
      assert.strictEqual(ctx.lastInstall.spec, 'dsh-db-mcp');
      assert.strictEqual(ctx.lastInstall.opts.registry, 'https://npm.example.test/');
      assert.strictEqual(ctx.lastInstall.opts.enabled, true);
      assert.ok(ctx.lastInstall.opts.requestId, 'requestId present');
      assert.strictEqual(npmInstall.payload.spec, 'dsh-db-mcp');
      assert.strictEqual(npmInstall.payload.registry, 'https://npm.example.test/');
    });
    const badNpm = await req('POST', '/plugins/offline-market/api/install-npm', { name: '  ' });
    ok('install-npm rejects empty name', () => assert.strictEqual(badNpm.status, 400));

    // --- POST /install (local tgz) ---
    const installed = await req('POST', '/plugins/offline-market/api/install', { file: '/dir/demo-1.1.0.tgz' });
    ok('POST /install calls installBundle with file: spec + enabled', () => {
      assert.strictEqual(installed.payload.ok, true);
      assert.strictEqual(ctx.lastInstall.spec, 'file:/dir/demo-1.1.0.tgz');
      assert.strictEqual(ctx.lastInstall.opts.enabled, true);
    });
    const badInstall = await req('POST', '/plugins/offline-market/api/install', { file: '' });
    ok('POST /install rejects empty file', () => assert.strictEqual(badInstall.status, 400));

    // --- install-url now refuses non-tgz specs ---
    const npmViaUrl = await req('POST', '/plugins/offline-market/api/install-url', { url: 'some-npm-package@1.2.3' });
    ok('install-url refuses a bare npm spec', () => {
      assert.strictEqual(npmViaUrl.status, 400);
      assert.ok(/npm/.test(npmViaUrl.payload.error));
    });

    // --- POST /install-url: remote tgz with no dir → 400 ---
    let noDir;
    const routes2 = {};
    const ctx2 = { ...ctx, webServer: { register: ({ path, handler }) => { routes2[path] = handler; } } };
    hostMod.apply(ctx2, { tgzDir: '' });
    const handler2 = routes2['/plugins/offline-market/api'];
    const r2 = await handler2(
      { method: 'POST', url: '/plugins/offline-market/api/install-url', async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ url: 'http://x/remote.tgz' })); } },
      { writeHead(s) { noDir = { status: s }; }, end(t) { noDir.payload = JSON.parse(t); } }
    );
    ok('remote tgz without configured dir → 400 with hint', () => {
      assert.strictEqual(noDir.status, 400);
      assert.ok(/目录/.test(noDir.payload.error));
    });

    // unconfigured scan → configured:false
    let unconf;
    await handler2(
      { method: 'GET', url: '/plugins/offline-market/api/bundles', async *[Symbol.asyncIterator](){} },
      { writeHead(){}, end(t){ unconf = JSON.parse(t); } }
    );
    ok('unconfigured dir returns configured:false with installed profile rows', () => {
      assert.strictEqual(unconf.configured, false);
      assert.strictEqual(unconf.count, 2);
      assert.ok(unconf.rows.some(r => r.name === 'fresh-plugin' && r.status === 'current'));
    });

    // --- POST /install-url: remote tgz with dir → download, local install, remember source ---
    const viaUrl = await req('POST', '/plugins/offline-market/api/install-url', {
      url: 'http://example.test/remote-plugin-3.2.1.tgz', requestId: 'test-1',
    });
    ok('remote tgz downloaded to versioned filename', () => {
      assert.ok(virtualFiles['/dir/remote-plugin-3.2.1.tgz'], 'file written');
      assert.strictEqual(viaUrl.payload.downloaded.filename, 'remote-plugin-3.2.1.tgz');
      assert.strictEqual(viaUrl.payload.downloaded.name, 'remote-plugin');
      assert.strictEqual(viaUrl.payload.downloaded.version, '3.2.1');
    });
    ok('remote tgz installed via local file: spec', () => {
      assert.strictEqual(ctx.lastInstall.spec, 'file:/dir/remote-plugin-3.2.1.tgz');
      assert.strictEqual(ctx.lastInstall.opts.requestId, 'test-1');
    });
    ok('install-url remembers source URL in sidecar', () => {
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.strictEqual(state.sources['remote-plugin'], 'http://example.test/remote-plugin-3.2.1.tgz');
      assert.strictEqual(state.files['remote-plugin'], '/dir/remote-plugin-3.2.1.tgz');
    });
    const cfgWithSources = await req('GET', '/plugins/offline-market/api/config');
    ok('GET /config exposes remembered sources', () => {
      assert.strictEqual(cfgWithSources.payload.sources['remote-plugin'], 'http://example.test/remote-plugin-3.2.1.tgz');
    });

    // --- upgrade falls back to the registry when no source is recorded ---
    ctx.pluginManager.listVersions = async () => ({
      status: 'listed', installed: '0.1.0', registry: 'https://npm.example.test/',
      attempts: [], versions: [{ version: '0.2.0', tags: ['latest'], prerelease: false, bundle: true }], omitted: 0,
    });
    ctx.pluginManager.updateBundle = async (name, version, opts) => {
      ctx.lastUpdate = { name, version, opts };
      return { from: '0.1.0', to: version, step: 'install',
        result: { application: 'applied', changed: true, stage: 'install', target: name, version } };
    };
    const viaRegistry = await req('POST', '/plugins/offline-market/api/upgrade', { name: 'fresh-plugin' });
    ok('upgrade without recorded source uses updateBundle', () => {
      assert.strictEqual(viaRegistry.payload.ok, true);
      assert.strictEqual(viaRegistry.payload.via, 'registry');
      assert.strictEqual(ctx.lastUpdate.version, '0.2.0');
      assert.strictEqual(ctx.lastUpdate.opts.registry, 'https://npm.example.test/');
    });
    ctx.pluginManager.listVersions = async () => { throw new Error('ECONNREFUSED registry.internal.example:4873 token=secret'); };
    // The host logs the detailed error to DSH logs via console.error; suppress that
    // expected noise in the test only (the assertion below proves it is not returned).
    const savedConsoleError = console.error;
    console.error = () => {};
    let offline;
    try {
      offline = await req('POST', '/plugins/offline-market/api/upgrade', { name: 'fresh-plugin' });
    } finally {
      console.error = savedConsoleError;
    }
    ok('upgrade with unreachable registry returns ok:false but 200 with a stable localized error', () => {
      assert.strictEqual(offline.status, 200);
      assert.strictEqual(offline.payload.ok, false);
      assert.strictEqual(offline.payload.error, '无法从 npm 源读取版本，请检查 registry 设置或稍后重试。');
      assert.ok(!/registry\.internal\.example|ECONNREFUSED|token=secret/.test(offline.payload.error), 'raw upstream error must not leak');
    });

    // --- repeated /bundles reuses the version cache ---
    serveVersion('fresh-plugin', '0.2.0');
    const warm = await req('GET', '/plugins/offline-market/api/bundles');
    const again = await req('GET', '/plugins/offline-market/api/bundles');
    const forced = await req('GET', '/plugins/offline-market/api/bundles?force=1');
    ok('first scan of a new registry is all misses', () => {
      assert.strictEqual(warm.payload.stats.cached, 0);
      assert.ok(warm.payload.stats.checked > 0);
    });
    ok('second scan reports cache hits, force bypasses them', () => {
      assert.ok(again.payload.stats.cached > 0, 'cached=' + again.payload.stats.cached);
      assert.strictEqual(again.payload.stats.checked, warm.payload.stats.checked);
      assert.strictEqual(forced.payload.stats.cached, 0);
    });
    const viaUpdates = await req('GET', '/plugins/offline-market/api/updates');
    ok('/updates keeps registry-newer rows', () => {
      const row = viaUpdates.payload.rows.find(r => r.name === 'fresh-plugin');
      assert.ok(row, 'registry-newer fresh-plugin must appear in /updates');
      assert.strictEqual(row.status, 'registry');
      assert.strictEqual(row.available, '0.2.0');
    });

    // --- /upgrade: source now serves a newer version → download, install, delete old ---
    remoteBuffer = makeTgz({ name: 'remote-plugin', version: '3.3.0' });
    const upgraded = await req('POST', '/plugins/offline-market/api/upgrade', {
      name: 'remote-plugin', requestId: 'upg-1',
    });
    ok('upgrade downloads newest from source and installs via file:', () => {
      assert.strictEqual(upgraded.payload.ok, true);
      assert.strictEqual(upgraded.payload.downloaded.version, '3.3.0');
      assert.strictEqual(ctx.lastInstall.spec, 'file:/dir/remote-plugin-3.3.0.tgz');
      assert.strictEqual(ctx.lastInstall.opts.requestId, 'upg-1');
    });
    ok('upgrade deletes superseded tgz', () => {
      assert.ok(virtualFiles['/dir/remote-plugin-3.3.0.tgz'], 'new file kept');
      assert.ok(!virtualFiles['/dir/remote-plugin-3.2.1.tgz'], 'old file removed');
      assert.ok(upgraded.payload.deleted.includes('/dir/remote-plugin-3.2.1.tgz'));
    });
    ok('upgrade updates sidecar file pointer', () => {
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.strictEqual(state.files['remote-plugin'], '/dir/remote-plugin-3.3.0.tgz');
    });

    // reflect the successful upgrade in the mocked installed list
    bundlesData.push({ name: 'remote-plugin', version: '3.3.0', installed: true });
    // --- /upgrade: source returns same version → no pointless reinstall ---
    const sameVersion = await req('POST', '/plugins/offline-market/api/upgrade', { name: 'remote-plugin' });
    ok('upgrade with same version returns upToDate (no reinstall, no red error)', () => {
      assert.strictEqual(sameVersion.payload.ok, true);
      assert.strictEqual(sameVersion.payload.upToDate, true);
      assert.ok(/无需更新/.test(sameVersion.payload.message));
    });

    // --- /upgrade: source returns older version → refused ---
    const installedEntry = bundlesData.find(b => b.name === 'remote-plugin');
    installedEntry.version = '9.9.9';
    remoteBuffer = makeTgz({ name: 'remote-plugin', version: '3.3.0' });
    const olderVersion = await req('POST', '/plugins/offline-market/api/upgrade', { name: 'remote-plugin' });
    ok('upgrade with older-than-installed version returns upToDate, no reinstall', () => {
      assert.strictEqual(olderVersion.payload.ok, true);
      assert.strictEqual(olderVersion.payload.upToDate, true);
      assert.ok(/不高于/.test(olderVersion.payload.message));
    });

    // --- install error exposes diagnostic ---
    ctx.pluginManager.installBundle = async () => ({
      application: 'failed', changed: false,
      error: { code: 'operation-error', diagnostic: 'ERR_PNPM_FETCH_404 package not found' },
    });
    const failedInstall = await req('POST', '/plugins/offline-market/api/install', { file: '/dir/demo-1.1.0.tgz' });
    ok('failed install surfaces error.diagnostic, not bare code', () => {
      assert.strictEqual(failedInstall.payload.ok, false);
      assert.ok(/ERR_PNPM_FETCH_404/.test(failedInstall.payload.error), failedInstall.payload.error);
      assert.ok(!/^operation-error$/.test(failedInstall.payload.error));
    });

    // A compatibility refusal carries no diagnostic — only the code and the
    // requirement list — so it must be spelled out instead of leaking the code.
    ctx.pluginManager.installBundle = async () => ({
      application: 'failed', changed: false,
      error: {
        code: 'incompatible-version',
        incompatible: [{
          name: 'dsh-better-sidebar', version: '0.34.0-alpha.3',
          runtimeVersion: '0.2.2-rc.5',
          requirements: { 'engines.dsh': '>=0.2.3-alpha.3 <0.3.0' },
        }],
      },
    });
    const incompatibleInstall = await req('POST', '/plugins/offline-market/api/install', { file: '/dir/demo-1.1.0.tgz' });
    ok('an incompatible-version refusal explains itself instead of showing the code', () => {
      const message = String(incompatibleInstall.payload.error || '');
      assert.strictEqual(incompatibleInstall.payload.ok, false);
      assert.ok(!/^incompatible-version$/.test(message), 'bare code leaked: ' + message);
      assert.ok(/不兼容/.test(message), 'no plain-language reason: ' + message);
      assert.ok(/0\.34\.0-alpha\.3/.test(message), 'refused version missing: ' + message);
      assert.ok(/0\.2\.2-rc\.5/.test(message), 'runtime version missing: ' + message);
      assert.ok(/engines\.dsh/.test(message), 'requirement missing: ' + message);
      assert.ok(/禁用更新/.test(message), 'no way out offered: ' + message);
    });

    // Task 7 tests use the ordinary successful installer.
    ctx.pluginManager.installBundle = async (spec, opts) => {
      ctx.lastInstall = { spec, opts };
      return { application: 'applied', changed: true, version: '1.1.0' };
    };

    // --- POST /ignore: 禁用更新 ---
    const ignored = await req('POST', '/plugins/offline-market/api/ignore', { name: 'demo-plugin', ignored: true });
    ok('POST /ignore writes ignored flag to sidecar', () => {
      assert.strictEqual(ignored.payload.ok, true);
      assert.strictEqual(ignored.payload.ignored, true);
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.strictEqual(state.ignored['demo-plugin'], true);
    });
    const ignoredBundles = await req('GET', '/plugins/offline-market/api/bundles');
    ok('fresh /bundles after /ignore reports ignored, current and no update', () => {
      const row = ignoredBundles.payload.rows.find(r => r.name === 'demo-plugin');
      assert.ok(row, 'demo-plugin present');
      assert.strictEqual(row.ignored, true);
      assert.strictEqual(row.status, 'current');
      assert.strictEqual(row.available, null);
    });
    const unignored = await req('POST', '/plugins/offline-market/api/ignore', { name: 'demo-plugin', ignored: false });
    ok('POST /ignore false clears the flag', () => {
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.ok(!state.ignored['demo-plugin']);
    });
    const badIgnore = await req('POST', '/plugins/offline-market/api/ignore', { name: '' });
    ok('POST /ignore without name -> 400', () => assert.strictEqual(badIgnore.status, 400));
    ok('rows expose ignored flag', () => {
      const row = bundles.payload.rows.find(r => r.name === 'demo-plugin');
      assert.strictEqual(row.ignored, false);
    });

    // --- POST /enable ---
    ctx.pluginManager.setBundleEnabled = async (name, enabled) => {
      ctx.lastEnable = { name, enabled };
      return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
    };
    const disabled = await req('POST', '/plugins/offline-market/api/enable', { name: 'demo-plugin', enabled: false });
    ok('POST /enable forwards enabled=false to setBundleEnabled', () => {
      assert.strictEqual(disabled.payload.ok, true);
      assert.strictEqual(ctx.lastEnable.name, 'demo-plugin');
      assert.strictEqual(ctx.lastEnable.enabled, false);
      assert.strictEqual(disabled.payload.enabled, false);
    });
    const reEnabled = await req('POST', '/plugins/offline-market/api/enable', { name: 'demo-plugin', enabled: true });
    ok('POST /enable forwards enabled=true', () => {
      assert.strictEqual(ctx.lastEnable.enabled, true);
      assert.strictEqual(reEnabled.payload.enabled, true);
    });
    const badEnable = await req('POST', '/plugins/offline-market/api/enable', { name: 'demo-plugin' });
    ok('POST /enable without boolean enabled -> 400', () => assert.strictEqual(badEnable.status, 400));
    const selfEnable = await req('POST', '/plugins/offline-market/api/enable', { name: 'dsh-offline-market', enabled: false });
    ok('refuses to disable itself (legacy name)', () => {
      assert.strictEqual(selfEnable.status, 400);
      assert.ok(/offline-market/.test(selfEnable.payload.error));
    });
    const selfEnableNew = await req('POST', '/plugins/offline-market/api/enable', { name: '@halcyon6669/dsh-plugin-manager', enabled: false });
    ok('refuses to disable itself (new scoped name)', () => {
      assert.strictEqual(selfEnableNew.status, 400);
      assert.ok(/dsh-plugin-manager/.test(selfEnableNew.payload.error));
    });

    // --- POST /delete-file ---
    virtualFiles['/dir/remote-plugin-3.3.0.tgz'] = makeTgz({ name: 'remote-plugin', version: '3.3.0' });
    const deleted = await req('POST', '/plugins/offline-market/api/delete-file', { name: 'remote-plugin' });
    ok('delete-file removes the recorded tgz and clears files pointer', () => {
      assert.strictEqual(deleted.payload.ok, true);
      assert.ok(!virtualFiles['/dir/remote-plugin-3.3.0.tgz'], 'file gone');
      assert.ok(deleted.payload.deleted.includes('/dir/remote-plugin-3.3.0.tgz'));
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.ok(!state.files['remote-plugin']);
    });
    ok('delete-file keeps the remembered source URL', () => {
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.strictEqual(state.sources['remote-plugin'], 'http://example.test/remote-plugin-3.2.1.tgz');
    });
    const noFile = await req('POST', '/plugins/offline-market/api/delete-file', { name: 'just-installed' });
    ok('delete-file with no local file -> 400', () => {
      assert.strictEqual(noFile.status, 400);
      assert.ok(/没有本地/.test(noFile.payload.error));
    });
    virtualFiles['/dir/demo-0.9.0.tgz'] = makeTgz({ name: 'demo-plugin', version: '0.9.0' });
    const scoped = await req('POST', '/plugins/offline-market/api/delete-file', { name: 'demo-plugin' });
    ok('delete-file removes every tgz of that package and nothing else', () => {
      assert.ok(!virtualFiles['/dir/demo-0.9.0.tgz']);
      assert.ok(virtualFiles['/dir/other-2.0.0.tgz'], 'unrelated tgz survives');
    });

    // --- POST /batch ---
    ctx.pluginManager.setBundleEnabled = async (name, enabled) => {
      if (name === 'fresh-plugin') throw new Error('boom');
      ctx.lastEnable = { name, enabled };
      return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
    };
    const batchDisable = await req('POST', '/plugins/offline-market/api/batch', {
      action: 'disable', names: ['demo-plugin', 'fresh-plugin', 'other-plugin'],
    });
    ok('batch disable continues past a failing row', () => {
      assert.strictEqual(batchDisable.status, 200);
      assert.strictEqual(batchDisable.payload.ok, true);
      assert.strictEqual(batchDisable.payload.action, 'disable');
      assert.strictEqual(batchDisable.payload.okCount, 2);
      assert.strictEqual(batchDisable.payload.failCount, 1);
      const failed = batchDisable.payload.results.find(r => r.name === 'fresh-plugin');
      assert.strictEqual(failed.ok, false);
      assert.ok(/boom/.test(failed.message));
      assert.strictEqual(batchDisable.payload.results.filter(r => r.ok).length, 2);
    });
    const batchEmpty = await req('POST', '/plugins/offline-market/api/batch', { action: 'enable', names: [] });
    ok('batch with empty names -> 400', () => assert.strictEqual(batchEmpty.status, 400));
    const batchBad = await req('POST', '/plugins/offline-market/api/batch', { action: 'nuke', names: ['a'] });
    ok('batch with unknown action -> 400', () => {
      assert.strictEqual(batchBad.status, 400);
      assert.ok(/未知/.test(batchBad.payload.error));
    });
    const batchBadNames = await req('POST', '/plugins/offline-market/api/batch', { action: 'enable', names: 'demo-plugin' });
    ok('batch with non-array names -> 400', () => assert.strictEqual(batchBadNames.status, 400));

    // Self-protection must hold in /batch too: it calls runEnable directly,
    // bypassing the guard in the /enable route.
    let selfEnableCalls = 0;
    ctx.pluginManager.setBundleEnabled = async (name, enabled) => {
      selfEnableCalls++;
      ctx.lastEnable = { name, enabled };
      return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
    };
    const batchSelf = await req('POST', '/plugins/offline-market/api/batch', {
      action: 'disable', names: ['dsh-offline-market', 'demo-plugin'],
    });
    ok('batch refuses to disable itself and continues other rows', () => {
      assert.strictEqual(batchSelf.status, 200);
      assert.strictEqual(batchSelf.payload.ok, true);
      assert.strictEqual(batchSelf.payload.okCount, 1);
      assert.strictEqual(batchSelf.payload.failCount, 1);
      const failed = batchSelf.payload.results.find(r => r.name === 'dsh-offline-market');
      assert.strictEqual(failed.ok, false);
      assert.strictEqual(failed.message, '不能在本插件自己的页面里启用或禁用 dsh-offline-market。');
      assert.strictEqual(selfEnableCalls, 1, 'must not call setBundleEnabled for itself');
      assert.strictEqual(ctx.lastEnable.name, 'demo-plugin');
    });
    const batchSelfEnable = await req('POST', '/plugins/offline-market/api/batch', {
      action: 'enable', names: ['dsh-offline-market'],
    });
    ok('batch refuses to enable itself (legacy name)', () => {
      assert.strictEqual(batchSelfEnable.status, 200);
      assert.strictEqual(batchSelfEnable.payload.failCount, 1);
      assert.strictEqual(batchSelfEnable.payload.results[0].message, '不能在本插件自己的页面里启用或禁用 dsh-offline-market。');
      assert.strictEqual(selfEnableCalls, 1, 'still no self-disable/enable call');
    });
    const batchSelfNew = await req('POST', '/plugins/offline-market/api/batch', {
      action: 'disable', names: ['@halcyon6669/dsh-plugin-manager'],
    });
    ok('batch refuses to act on itself under the new scoped name', () => {
      assert.strictEqual(batchSelfNew.status, 200);
      assert.strictEqual(batchSelfNew.payload.failCount, 1);
      assert.strictEqual(batchSelfNew.payload.results[0].message, '不能在本插件自己的页面里启用或禁用 @halcyon6669/dsh-plugin-manager。');
      assert.strictEqual(selfEnableCalls, 1, 'still no self-disable/enable call');
    });

    // Other actions: each dispatches to the shared runXxx and reports ok/message.
    ctx.pluginManager.setBundleEnabled = async (name, enabled) => {
      ctx.lastEnable = { name, enabled };
      return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
    };
    const batchEnable = await req('POST', '/plugins/offline-market/api/batch', { action: 'enable', names: ['demo-plugin'] });
    ok('batch enable forwards enabled=true', () => {
      assert.strictEqual(batchEnable.payload.okCount, 1);
      assert.strictEqual(ctx.lastEnable.enabled, true);
    });
    // A returned (not thrown) failed result must surface its diagnostic.
    ctx.pluginManager.setBundleEnabled = async () => ({
      application: 'failed', changed: false,
      error: { message: 'ENABLE_REFUSED_BY_DSH' },
    });
    const batchFailedEnable = await req('POST', '/plugins/offline-market/api/batch', { action: 'enable', names: ['demo-plugin'] });
    ok('batch surfaces error from a returned failed enable result', () => {
      assert.strictEqual(batchFailedEnable.status, 200);
      assert.strictEqual(batchFailedEnable.payload.ok, true);
      assert.strictEqual(batchFailedEnable.payload.failCount, 1);
      const row = batchFailedEnable.payload.results[0];
      assert.strictEqual(row.ok, false);
      assert.ok(/ENABLE_REFUSED_BY_DSH/.test(row.message), 'message=' + JSON.stringify(row.message));
    });
    ctx.pluginManager.setBundleEnabled = async (name, enabled) => {
      ctx.lastEnable = { name, enabled };
      return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
    };
    // Use a bundle that is genuinely current: no local tgz, no source, no registry.
    bundlesData.push({ name: 'quiet-plugin', version: '1.0.0', installed: true, availability: 'profile' });
    ctx.pluginManager.listVersions = async () => ({ status: 'refused', reason: 'offline', attempts: [] });
    const currentRow = (await req('GET', '/plugins/offline-market/api/bundles')).payload.rows
      .find(r => r.name === 'quiet-plugin');
    ok('quiet-plugin is a current row for batch update', () => {
      assert.ok(currentRow, 'quiet-plugin listed');
      assert.strictEqual(currentRow.status, 'current');
    });
    const batchUpdateCurrent = await req('POST', '/plugins/offline-market/api/batch', { action: 'update', names: ['quiet-plugin'] });
    ok('batch update of a current row is ok with message', () => {
      assert.strictEqual(batchUpdateCurrent.status, 200);
      assert.strictEqual(batchUpdateCurrent.payload.okCount, 1);
      assert.strictEqual(batchUpdateCurrent.payload.results[0].message, '已是最新，无需更新。');
    });
    // Restore a locally-updatable tgz and clear the ignored flag set by the
    // /ignore test (ignored rows skip all update checks).
    virtualFiles['/dir/demo-1.1.0.tgz'] = makeTgz({ name: 'demo-plugin', version: '1.1.0' });
    await req('POST', '/plugins/offline-market/api/ignore', { name: 'demo-plugin', ignored: false });
    const demoEntry = bundlesData.find(b => b.name === 'demo-plugin');
    demoEntry.version = '1.0.0';
    const localRow = (await req('GET', '/plugins/offline-market/api/bundles')).payload.rows
      .find(r => r.name === 'demo-plugin');
    ok('demo-plugin is a locally-updatable row', () => {
      assert.strictEqual(localRow.status, 'update');
      assert.ok(norm(localRow.file).startsWith('/dir/demo-'));
    });
    const batchUpdateLocal = await req('POST', '/plugins/offline-market/api/batch', { action: 'update', names: ['demo-plugin'] });
    ok('batch update of a locally-updatable row installs from local tgz', () => {
      assert.strictEqual(batchUpdateLocal.status, 200);
      assert.strictEqual(batchUpdateLocal.payload.okCount, 1);
      assert.ok(String(ctx.lastInstall.spec).startsWith('file:/dir/demo-'));
    });

    // registry row: no remembered source, newer version on the registry.
    bundlesData.push({ name: 'registry-plugin', version: '1.0.0', installed: true, availability: 'profile' });
    serveVersion('registry-plugin', '1.2.0');
    ctx.pluginManager.listVersions = async () => ({
      status: 'listed', versions: [{ version: '1.2.0' }], attempts: [],
    });
    const registryRow = (await req('GET', '/plugins/offline-market/api/bundles')).payload.rows
      .find(r => r.name === 'registry-plugin');
    ok('registry-plugin is a registry-updatable row', () => {
      assert.strictEqual(registryRow.status, 'registry');
      assert.strictEqual(registryRow.available, '1.2.0');
    });
    const batchUpdateRegistry = await req('POST', '/plugins/offline-market/api/batch', { action: 'update', names: ['registry-plugin'] });
    ok('batch update of a registry row calls updateBundle', () => {
      assert.strictEqual(batchUpdateRegistry.status, 200);
      assert.strictEqual(batchUpdateRegistry.payload.okCount, 1);
      assert.strictEqual(ctx.lastUpdate.name, 'registry-plugin');
      assert.strictEqual(ctx.lastUpdate.version, '1.2.0');
      assert.ok(/npm 源/.test(batchUpdateRegistry.payload.results[0].message));
    });

    // source row: remembered source URL serves a newer version.
    remoteBuffer = makeTgz({ name: 'remote-plugin', version: '3.4.0' });
    bundlesData.push({ name: 'remote-plugin', version: '3.3.0', installed: true, availability: 'profile' });
    const sourceRow = (await req('GET', '/plugins/offline-market/api/bundles')).payload.rows
      .find(r => r.name === 'remote-plugin');
    ok('remote-plugin is a source-updatable row', () => {
      assert.strictEqual(sourceRow.status, 'source');
      assert.strictEqual(sourceRow.available, '3.4.0');
    });
    const batchUpdateSource = await req('POST', '/plugins/offline-market/api/batch', { action: 'update', names: ['remote-plugin'] });
    ok('batch update of a source row downloads and installs from source', () => {
      assert.strictEqual(batchUpdateSource.status, 200);
      assert.strictEqual(batchUpdateSource.payload.okCount, 1);
      assert.ok(String(ctx.lastInstall.spec).startsWith('file:/dir/remote-plugin-3.4.0.tgz'));
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.strictEqual(state.synced['remote-plugin'], '3.4.0');
    });

    ctx.pluginManager.removeBundle = async (name) => {
      ctx.lastRemove = name;
      return { application: 'applied', changed: true };
    };
    const batchRemove = await req('POST', '/plugins/offline-market/api/batch', { action: 'remove', names: ['demo-plugin'] });
    ok('batch remove calls removeBundle and clears sidecar', () => {
      assert.strictEqual(batchRemove.status, 200);
      assert.strictEqual(batchRemove.payload.okCount, 1);
      assert.strictEqual(ctx.lastRemove, 'demo-plugin');
      const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
      assert.ok(!state.sources['demo-plugin']);
      assert.ok(!state.files['demo-plugin']);
      assert.ok(!state.synced['demo-plugin']);
    });

    virtualFiles['/dir/other-2.0.0.tgz'] = makeTgz({ name: 'other-plugin', version: '2.0.0' });
    const batchDeleteFile = await req('POST', '/plugins/offline-market/api/batch', { action: 'delete-file', names: ['other-plugin'] });
    ok('batch delete-file removes the local tgz', () => {
      assert.strictEqual(batchDeleteFile.status, 200);
      assert.strictEqual(batchDeleteFile.payload.okCount, 1);
      assert.ok(!virtualFiles['/dir/other-2.0.0.tgz']);
    });

    // --- cold scan registry checks are concurrent and time-bounded ---
    {
      const many = Array.from({ length: 12 }, (_, i) => ({
        name: 'conc-' + i, version: '1.0.0', installed: true,
        availability: 'profile', enabled: true, removable: true,
      }));
      for (const item of many) serveVersion(item.name, '1.1.0');
      registry.delayMs = 80;
      registry.inFlight = 0;
      registry.maxInFlight = 0;
      const parallelRoutes = {};
      const parallelConfig = { tgzDir: '', registry: 'https://registry.test/' };
      const parallelCtx = {
        pluginManager: {
          listBundles: async () => many,
          listVersions: async () => { throw new Error('listVersions must not run'); },
        },
        configEditor: { edit: async () => {} },
        fiber: { entry: {} }, get: () => undefined, effect: (fn) => fn(),
        webServer: { register: ({ path, handler }) => { parallelRoutes[path] = handler; return () => {}; } },
      };
      hostMod.apply(parallelCtx, parallelConfig);
      const parallelRequest = async (url) => {
        const request = { method: 'GET', url, async *[Symbol.asyncIterator]() {} };
        let payload;
        const response = { writeHead: () => {}, end: (text) => { payload = JSON.parse(text); } };
        await parallelRoutes['/plugins/offline-market/api'](request, response);
        return payload;
      };
      const t0 = Date.now();
      const parallelResult = await parallelRequest('/plugins/offline-market/api/bundles');
      const parallelMs = Date.now() - t0;
      const peak = registry.maxInFlight;
      registry.delayMs = 0;
      ok('cold /bundles checks plugins concurrently', () => {
        assert.ok(peak > 1, 'maxInFlight=' + peak + ' (checks ran serially)');
      });
      ok('cold /bundles bounds the registry fan-out', () => {
        assert.ok(peak <= 12, 'maxInFlight=' + peak + ' (unbounded fan-out)');
        assert.ok(parallelMs < 700, 'elapsed=' + parallelMs + 'ms (serial-looking)');
      });
      ok('parallel scan still returns every row', () => {
        assert.strictEqual(parallelResult.rows.length, 12);
      });
    }

    // --- dist-tags fast path replaces the slow listVersions lookup ---
    {
      const fastRoutes = {};
      const fastConfig = { tgzDir: '', registry: 'https://registry.test/' };
      let listVersionsCalls = 0;
      const fastCtx = {
        pluginManager: {
          listBundles: async () => [
            { name: 'dist-tags-plugin', version: '1.0.0', installed: true,
              availability: 'profile', enabled: true, removable: true },
          ],
          listVersions: async () => {
            listVersionsCalls++;
            throw new Error('the slow path must not run for dist-tags rows');
          },
        },
        configEditor: { edit: async () => {} },
        fiber: { entry: {} }, get: () => undefined, effect: (fn) => fn(),
        webServer: { register: ({ path, handler }) => { fastRoutes[path] = handler; return () => {}; } },
      };
      hostMod.apply(fastCtx, fastConfig);
      const request = { method: 'GET', url: '/plugins/offline-market/api/bundles',
        async *[Symbol.asyncIterator]() {} };
      let payload;
      const response = { writeHead: () => {}, end: (text) => { payload = JSON.parse(text); } };
      serveVersion('dist-tags-plugin', '2.0.0');
      registry.calls.length = 0;
      await fastRoutes['/plugins/offline-market/api'](request, response);
      const fastRow = payload.rows.find(r => r.name === 'dist-tags-plugin');
      ok('dist-tags resolves the newest version without listVersions', () => {
        assert.ok(fastRow, 'row present');
        assert.strictEqual(fastRow.available, '2.0.0');
        assert.strictEqual(fastRow.status, 'registry');
        assert.strictEqual(listVersionsCalls, 0, 'listVersions was called ' + listVersionsCalls + ' times');
      });
      ok('dist-tags honours the configured registry host', () => {
        assert.ok(registry.calls.length > 0, 'the fast path never ran');
        assert.ok(/^https:\/\/registry\.test\/-\/package\//.test(registry.calls[0]),
          'unexpected url: ' + registry.calls[0]);
      });
    }

    // --- with no registry configured the mirror is asked first ---
    {
      const unsetRoutes = {};
      const unsetCtx = {
        pluginManager: {
          listBundles: async () => [
            { name: 'mirror-plugin', version: '1.0.0', installed: true,
              availability: 'profile', enabled: true, removable: true },
          ],
          listVersions: async () => { throw new Error('listVersions must not run'); },
        },
        configEditor: { edit: async () => {} },
        fiber: { entry: {} }, get: () => undefined, effect: (fn) => fn(),
        webServer: { register: ({ path, handler }) => { unsetRoutes[path] = handler; return () => {}; } },
      };
      hostMod.apply(unsetCtx, { tgzDir: '', registry: '' });
      const request = { method: 'GET', url: '/plugins/offline-market/api/bundles',
        async *[Symbol.asyncIterator]() {} };
      let payload;
      const response = { writeHead: () => {}, end: (text) => { payload = JSON.parse(text); } };
      registry.tags['mirror-plugin'] = undefined;
      registry.byHost['https://registry.npmmirror.com'] = { 'mirror-plugin': { latest: '3.1.0' } };
      registry.calls.length = 0;
      await unsetRoutes['/plugins/offline-market/api'](request, response);
      const row = payload.rows.find(r => r.name === 'mirror-plugin');
      ok('an unset registry asks the mirror first', () => {
        assert.ok(registry.calls.length > 0, 'no registry call was made');
        assert.ok(registry.calls[0].startsWith('https://registry.npmmirror.com/-/package/'),
          'first call went to ' + registry.calls[0]);
        assert.strictEqual(row.status, 'registry');
        assert.strictEqual(row.available, '3.1.0');
      });
      ok('an answered mirror lookup never reaches the upstream registry', () => {
        assert.strictEqual(registry.calls.length, 1,
          'expected a single lookup, saw ' + registry.calls.length + ': ' + registry.calls.join(', '));
      });
      delete registry.byHost['https://registry.npmmirror.com'];

      // A host that answers 404 has answered: the package is simply not there,
      // so the upstream registry is not asked again on every scan.
      unsetCtx.pluginManager.listBundles = async () => [
        { name: 'absent-plugin', version: '1.0.0', installed: true,
          availability: 'profile', enabled: true, removable: true },
      ];
      registry.calls.length = 0;
      await unsetRoutes['/plugins/offline-market/api'](request, response);
      const absentRow = payload.rows.find(r => r.name === 'absent-plugin');
      ok('a package the mirror does not publish settles without asking upstream', () => {
        assert.deepStrictEqual(
          registry.calls.map(c => (/^https?:\/\/[^/]+/.exec(c) || [''])[0]),
          ['https://registry.npmmirror.com']);
        assert.strictEqual(absentRow.status, 'current');
        assert.strictEqual(absentRow.available, null);
      });

      // A host that never answered is a different thing: ask the next one.
      // A fresh package name keeps earlier cached answers out of the way.
      unsetCtx.pluginManager.listBundles = async () => [
        { name: 'upstream-plugin', version: '1.0.0', installed: true,
          availability: 'profile', enabled: true, removable: true },
      ];
      registry.byHost['https://registry.npmjs.org'] = { 'upstream-plugin': { latest: '3.2.0' } };
      registry.fail.add('https://registry.npmmirror.com');
      registry.calls.length = 0;
      await unsetRoutes['/plugins/offline-market/api'](request, response);
      const fallbackRow = payload.rows.find(r => r.name === 'upstream-plugin');
      ok('an unreachable mirror falls back to the upstream registry', () => {
        const hosts = registry.calls.map(c => (/^https?:\/\/[^/]+/.exec(c) || [''])[0]);
        assert.deepStrictEqual(hosts, ['https://registry.npmmirror.com', 'https://registry.npmjs.org']);
        assert.strictEqual(fallbackRow.status, 'registry');
        assert.strictEqual(fallbackRow.available, '3.2.0');
      });
      registry.fail.delete('https://registry.npmmirror.com');
      delete registry.byHost['https://registry.npmjs.org'];
    }

    // --- a package with no dist-tags must not fall back to the slow path ---
    {
      const fallbackRoutes = {};
      const fallbackConfig = { tgzDir: '', registry: 'https://registry.test/' };
      let fallbackCalls = 0;
      const fallbackCtx = {
        pluginManager: {
          listBundles: async () => [
            { name: 'no-tags-plugin', version: '1.0.0', installed: true,
              availability: 'profile', enabled: true, removable: true },
          ],
          listVersions: async () => {
            fallbackCalls++;
            return { status: 'listed', versions: [{ version: '1.5.0' }], attempts: [] };
          },
        },
        configEditor: { edit: async () => {} },
        fiber: { entry: {} }, get: () => undefined, effect: (fn) => fn(),
        webServer: { register: ({ path, handler }) => { fallbackRoutes[path] = handler; return () => {}; } },
      };
      hostMod.apply(fallbackCtx, fallbackConfig);
      const request = { method: 'GET', url: '/plugins/offline-market/api/bundles',
        async *[Symbol.asyncIterator]() {} };
      let payload;
      const response = { writeHead: () => {}, end: (text) => { payload = JSON.parse(text); } };
      await fallbackRoutes['/plugins/offline-market/api'](request, response);
      const fallbackRow = payload.rows.find(r => r.name === 'no-tags-plugin');
      ok('a package without dist-tags stays current without calling listVersions', () => {
        assert.strictEqual(fallbackCalls, 0, 'listVersions ran ' + fallbackCalls + ' time(s)');
        assert.strictEqual(fallbackRow.status, 'current');
        assert.strictEqual(fallbackRow.available, null);
      });
    }

    // --- a prerelease tag must never outrank a published stable release ---
    // dsh-better-sidebar publishes latest=0.33.0 next to alpha=0.34.0-alpha.3.
    // Offering the alpha turned a routine batch update into a string of
    // `incompatible-version` refusals, because that alpha asks for a newer DSH
    // runtime than the one actually running.
    {
      const stableRoutes = {};
      const stableCtx = {
        pluginManager: {
          listBundles: async () => [
            { name: 'stable-plugin', version: '0.32.0', installed: true,
              availability: 'profile', enabled: true, removable: true },
            { name: 'only-beta-plugin', version: '0.9.0', installed: true,
              availability: 'profile', enabled: true, removable: true },
          ],
        },
        configEditor: { edit: async () => {} },
        fiber: { entry: {} }, get: () => undefined, effect: (fn) => fn(),
        webServer: { register: ({ path, handler }) => { stableRoutes[path] = handler; return () => {}; } },
      };
      hostMod.apply(stableCtx, { tgzDir: '', registry: 'https://registry.test/' });
      registry.tags['stable-plugin'] = { latest: '0.33.0', alpha: '0.34.0-alpha.3', beta: '0.34.0-beta.1' };
      registry.tags['only-beta-plugin'] = { beta: '1.0.0-beta.1' };
      const request = { method: 'GET', url: '/plugins/offline-market/api/bundles',
        async *[Symbol.asyncIterator]() {} };
      let payload;
      const response = { writeHead: () => {}, end: (text) => { payload = JSON.parse(text); } };
      await stableRoutes['/plugins/offline-market/api'](request, response);
      const stableRow = payload.rows.find(r => r.name === 'stable-plugin');
      const betaRow = payload.rows.find(r => r.name === 'only-beta-plugin');
      ok('a published stable release outranks a newer prerelease tag', () => {
        assert.strictEqual(stableRow.status, 'registry');
        assert.strictEqual(stableRow.available, '0.33.0',
          'offered ' + stableRow.available + ', which is a prerelease');
      });
      ok('a package with only prereleases still offers the newest one', () => {
        assert.strictEqual(betaRow.status, 'registry');
        assert.strictEqual(betaRow.available, '1.0.0-beta.1');
      });
    }

    // --- a hung registry lookup must not hang the whole scan ---
    {
      const hungRoutes = {};
      const hungConfig = { tgzDir: '', registry: 'https://registry.test/', checkTimeoutMs: 250 };
      const hungCtx = {
        pluginManager: {
          listBundles: async () => [{ name: 'hung-plugin', version: '1.0.0', installed: true,
            availability: 'profile', enabled: true, removable: true }],
          listVersions: async () => new Promise(() => {}),
        },
        configEditor: { edit: async () => {} },
        fiber: { entry: {} }, get: () => undefined, effect: (fn) => fn(),
        webServer: { register: ({ path, handler }) => { hungRoutes[path] = handler; return () => {}; } },
      };
      hostMod.apply(hungCtx, hungConfig);
      registry.hang.add('hung-plugin');
      const request = { method: 'GET', url: '/plugins/offline-market/api/bundles',
        async *[Symbol.asyncIterator]() {} };
      let payload;
      const response = { writeHead: () => {}, end: (text) => { payload = JSON.parse(text); } };
      const t0 = Date.now();
      let watchdogFired = false;
      const watchdog = new Promise(r => setTimeout(() => { watchdogFired = true; r('watchdog'); }, 2000));
      await Promise.race([
        hungRoutes['/plugins/offline-market/api'](request, response),
        watchdog,
      ]);
      registry.hang.delete('hung-plugin');
      const hungMs = Date.now() - t0;
      ok('a never-resolving registry lookup times out', () => {
        assert.ok(!watchdogFired, 'scan never completed (no timeout)');
        assert.ok(payload && payload.ok, 'the scan must still complete');
        assert.ok(hungMs < 2000, 'elapsed=' + hungMs + 'ms (no timeout)');
      });
      ok('timed-out row falls back to current', () => {
        const row = payload.rows.find(r => r.name === 'hung-plugin');
        assert.ok(row, 'row present');
        assert.strictEqual(row.status, 'current');
        assert.strictEqual(row.available, null);
      });
    }

    // -----------------------------------------------------------------------
    // CLIENT tests
    // -----------------------------------------------------------------------
    console.log('\nClient half:');
    ok('client.js loads as a module', () => {
      assert.ok(/window\.__ModuleLoader__\.load/.test(clientSrc));
    });
    // The loader keys graph rows by package name, so a mismatch between the
    // registered id and package.json makes the bundle re-execute and fail with
    // "duplicate factory registration" instead of registering.
    ok('client module id matches the package name', () => {
      const declared = clientSrc.match(/window\.__ModuleLoader__\.load\(\{\s*id: '([^']+)'/);
      assert.ok(declared, 'client.js declares a module id');
      assert.strictEqual(declared[1], pkg.name, 'module id must equal package.json name');
    });
    ok('bundle patch entry name matches the package name', () => {
      const patchSrc = fs.readFileSync(path.join(DIR, 'cordis.patch.yml'), 'utf8');
      const names = [...patchSrc.matchAll(/^\s*name:\s*'?([^'\n]+)'?\s*$/gm)].map((m) => m[1].trim());
      assert.ok(names.length > 0, 'patch declares at least one name');
      assert.deepStrictEqual(names, [pkg.name], 'every patch entry name must equal package.json name');
    });
    ok('injects only slots', () => assert.ok(/inject: \['slots'\]/.test(clientSrc)));
    ok('registers plugins.tab with own id and order', () => {
      assert.ok(/plugins\.tab/.test(clientSrc));
      assert.ok(/id: 'offline-market'/.test(clientSrc));
      assert.ok(/order: 20/.test(clientSrc));
    });
    ok('uses only the manager endpoints', () => {
      assert.ok(/\/bundles/.test(clientSrc));
      assert.ok(/\/enable/.test(clientSrc));
      assert.ok(/\/remove/.test(clientSrc));
      assert.ok(/\/batch/.test(clientSrc));
      assert.ok(!/\/install-url/.test(clientSrc), 'no remote install endpoint');
      assert.ok(!/\/install'/.test(clientSrc), 'no local install endpoint');
      assert.ok(!/\/upgrade/.test(clientSrc), 'no upgrade endpoint');
      assert.ok(!/\/ignore/.test(clientSrc), 'no ignore endpoint');
      assert.ok(!/\/delete-file/.test(clientSrc), 'no delete-file endpoint');
      assert.ok(!/\/config/.test(clientSrc), 'no config/tgz-directory endpoint');
    });
    ok('tab is labelled 插件管理', () => {
      assert.ok(/label: '插件管理'/.test(clientSrc), 'tab label renamed from 离线更新 / 安装');
      assert.ok(!/离线更新 \/ 安装/.test(clientSrc), 'old tab label removed');
    });
    ok('styles use --dsw-alias-* tokens and data-plugin=module id', () => {
      assert.ok(/--dsw-alias-/.test(clientSrc));
      assert.ok(/tag\.dataset\.plugin = TAG_ID/.test(clientSrc));
      assert.ok(/style\[data-plugin-css="/.test(clientSrc));
    });
    ok('does not hard-inject remote or remote.pluginManager', () => {
      assert.ok(!/inject: \[[^\]]*remote/.test(clientSrc));
    });
    ok('no document.body.appendChild / iframe', () => {
      assert.ok(!/body\.appendChild/.test(clientSrc));
      assert.ok(!/createElement\(['"]iframe/.test(clientSrc));
    });
    ok('no 检查更新 button', () => {
      assert.ok(!/检查更新/.test(clientSrc), 'must not contain a 检查更新 button label');
    });
    ok('per-row 卸载 button using /remove endpoint', () => {
      assert.ok(/route === '\/remove'/.test(hostSrc), 'host has /remove endpoint');
      assert.ok(/removeBundle\(name\)/.test(hostSrc), 'host calls removeBundle');
      assert.ok(/runRemove/.test(clientSrc), 'client has runRemove handler');
      assert.ok(/'\/remove'/.test(clientSrc), 'client posts to /remove');
      assert.ok(/'卸载'/.test(clientSrc), 'uninstall button label present');
    });
    ok('has a plugin-name search box that filters rows', () => {
      assert.ok(/const \[query, setQuery\] = useState\(''\)/.test(clientSrc), 'query state present');
      assert.ok(/placeholder: '按插件名称搜索'/.test(clientSrc), 'search placeholder present');
      assert.ok(/const keyword = query\.trim\(\)\.toLowerCase\(\)/.test(clientSrc), 'keyword normalized');
      assert.ok(/rows\.filter\(\(r\) => String\(r\.name \|\| ''\)\.toLowerCase\(\)\.indexOf\(keyword\) !== -1\)/.test(clientSrc), 'filters by name');
      assert.ok(/visibleRows\.map\(\(row\)/.test(clientSrc), 'list renders filtered rows');
      assert.ok(/没有匹配/.test(clientSrc), 'empty-result message present');
    });
    ok('URL/npm/tgz source UI is gone', () => {
      for (const text of ['从 URL 安装', '从 npm 源安装', '只填远程 .tgz 直链', '只填包名，例如 dsh-db-mcp', '供「更新」使用']) {
        assert.strictEqual(clientSrc.indexOf(text), -1, 'leftover install UI: ' + text);
      }
    });
    ok('top install note, stats line and install buttons are gone', () => {
      for (const text of ['远程 tgz 先下载到本地', '扫描 ', '可更新 ', '可安装 ', '读取 ', 'om-title', 'om-btn-outline', 'om-btn-ghost']) {
        assert.strictEqual(clientSrc.indexOf(text), -1, 'leftover UI: ' + text);
      }
    });
    ok('toolbar has select-all, search and three batch buttons in order', () => {
      const order = ['全选', '按插件名称搜索', '批量启用', '批量禁用', '批量卸载'];
      let cursor = -1;
      for (const label of order) {
        const at = clientSrc.indexOf(label, cursor + 1);
        assert.ok(at > cursor, label + ' out of order');
        cursor = at;
      }
      // 批量更新 / 批量删除文件 were removed from the toolbar; the per-row
      // 更新 / 删除文件 actions remain.
      assert.ok(!/批量更新/.test(clientSrc), 'no batch update button');
      assert.ok(!/批量删除文件/.test(clientSrc), 'no batch delete-file button');
    });
    ok('batch actions post to /batch', () => {
      assert.ok(/'\/batch'/.test(clientSrc));
      assert.ok(/action: action, names: names/.test(clientSrc));
    });
    ok('batch buttons keep the layout class so fills are not overridden', () => {
      // `.om-batch` used to redeclare background/border at the same specificity as
      // `.om-btn`, so a later `.om-batch` rule silently erased the primary fill.
      // Layout and fill must come from `.om-btn`; `.om-batch` only tunes colour.
      const start = clientSrc.indexOf('const CSS = `');
      const end = clientSrc.indexOf('`', start + 'const CSS = `'.length);
      const css = clientSrc.slice(start, end);
      const batchRule = css.match(/\.om-batch\{[^}]*\}/);
      if (batchRule) {
        assert.ok(!/background/.test(batchRule[0]),
          '.om-batch must not declare background — it overrode the primary fill: ' + batchRule[0]);
        assert.ok(!/border:/.test(batchRule[0]),
          '.om-batch must not declare a border shorthand — it overrode the primary border: ' + batchRule[0]);
      }
      for (const label of ['批量启用', '批量禁用', '批量卸载']) {
        const at = clientSrc.indexOf("'" + label + "'");
        assert.ok(at > 0, label + ' button present');
        const tagStart = clientSrc.lastIndexOf("h('button'", at);
        const tag = clientSrc.slice(tagStart, at);
        assert.ok(/className: 'om-btn om-batch /.test(tag),
          label + ' must carry om-btn (layout) plus om-batch (colour): ' + tag.slice(0, 160));
      }
    });
    ok('batch enable is filled and batch remove is a tinted outline', () => {
      const start = clientSrc.indexOf('const CSS = `');
      const end = clientSrc.indexOf('`', start + 'const CSS = `'.length);
      const css = clientSrc.slice(start, end);
      const rule = (sel) => {
        const m = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{[^}]*\\}'));
        return m ? m[0] : '';
      };
      // 批量更新 / 批量删除文件 were removed; 批量启用 stays a solid green pill,
      // 批量禁用 a faint violet outline, 批量卸载 pink/red.
      const enable = rule('.om-batch-enable');
      assert.ok(/background:var\(--dsw-alias-state-success-primary\)/.test(enable),
        '批量启用 must be a filled green button: ' + enable);
      assert.ok(/color:var\(--dsw-alias-bg-base\)/.test(enable),
        '批量启用 text must invert against the fill: ' + enable);
      for (const sel of ['.om-batch-remove']) {
        const body = rule(sel);
        assert.ok(!/background:var\(--dsw-alias-label-primary\)/.test(body),
          sel + ' must stay a tinted outline, not a solid fill: ' + body);
        assert.ok(/background:/.test(body), sel + ' needs a tinted background: ' + body);
        // either currentColor or an explicit status token is fine, but the border
        // must be recoloured — .om-btn's neutral border would otherwise win.
        assert.ok(/border-color:(currentColor|var\(--dsw-alias-[a-z0-9-]+\))/.test(body),
          sel + ' needs its own coloured border: ' + body);
      }
    });
    ok('a selected row is visibly different from an unselected one', () => {
      // Report: "勾选 了 现在还是没有勾选时候的样子" — ticking a row changed
      // nothing on screen. Selection must be visible on the row itself, and the
      // batch buttons must not stay in their disabled tint while rows are
      // selected. Opacity alone is not enough: 批量禁用 is a grey outline, whose
      // enabled and disabled looks are nearly identical.
      const cssStart = clientSrc.indexOf('const CSS = `');
      const cssEnd = clientSrc.indexOf('`', cssStart + 'const CSS = `'.length);
      const css = clientSrc.slice(cssStart, cssEnd);
      const rowRule = /\.om-row\.om-row-selected\{([^}]*)\}/.exec(css);
      assert.ok(rowRule, '.om-row-selected rule present');
      assert.ok(/border-color:var\(--dsw-alias-brand-primary\)/.test(rowRule[1]),
        'a selected row must take the brand border: ' + rowRule[1]);
      assert.ok(/background:var\(--dsw-alias-bg-overlay\)/.test(rowRule[1]),
        'a selected row needs a fill that differs from the unselected row: ' + rowRule[1]);
      assert.ok(/'om-row' \+ \(selected\.has\(row\.name\) \? ' om-row-selected' : ''\)/.test(clientSrc),
        'the row class must switch on selection');
      // The batch buttons are disabled only while nothing is selected, and the
      // disabled tint must be a real visual step away from the enabled look.
      assert.ok(/om-batch\{[^}]*\}/.test(css) === false,
        '.om-batch must not redeclare layout — .om-btn owns it');
      const disabled = /\.om-btn:disabled\{([^}]*)\}/.exec(css);
      assert.ok(disabled, '.om-btn:disabled rule present');
      assert.ok(/opacity:\.\d+/.test(disabled[1]),
        'disabled buttons must be dimmed: ' + disabled[1]);
      // A dimmed green fill still reads as green, so an unavailable batch button
      // kept looking available. It has to drop its colour when disabled.
      const batchDisabled = /\.om-batch:disabled\{([^}]*)\}/.exec(css);
      assert.ok(batchDisabled, '.om-batch:disabled rule present');
      assert.ok(/color:var\(--dsw-alias-state-idle-primary\)/.test(batchDisabled[1]),
        'a disabled batch button must fall back to the idle colour: ' + batchDisabled[1]);
      assert.ok(/border-color:var\(--dsw-alias-border-l2\)/.test(batchDisabled[1]),
        'a disabled batch button must fall back to the neutral border: ' + batchDisabled[1]);
      const disableOn = /\.om-batch-disable\{([^}]*)\}/.exec(css);
      assert.ok(disableOn, '.om-batch-disable rule present');
      assert.ok(/color:var\(--dsw-alias-label-secondary\)/.test(disableOn[1]),
        '批量禁用 must be readable once it becomes available: ' + disableOn[1]);
    });
    ok('the row text column grows instead of floating to the middle', () => {
      // With space-between and a shrink-to-fit text column, the name block was
      // centred between the checkbox and the buttons — nothing like the
      // reference, where the name hugs the checkbox.
      const cssStart = clientSrc.indexOf('const CSS = `');
      const cssEnd = clientSrc.indexOf('`', cssStart + 'const CSS = `'.length);
      const css = clientSrc.slice(cssStart, cssEnd);
      const row = /\.om-row\{([^}]*)\}/.exec(css);
      assert.ok(row, '.om-row rule present');
      assert.ok(!/justify-content:space-between/.test(row[1]),
        '.om-row must not space the name block away from the checkbox');
      const main = /\.om-row-main\{([^}]*)\}/.exec(css);
      assert.ok(main, '.om-row-main rule present');
      assert.ok(/flex:1/.test(main[1]), '.om-row-main must take the free width');
      assert.ok(/className: 'om-row-main'/.test(clientSrc),
        'the name/version/file stack must carry om-row-main');
    });
    ok('row buttons read as chips, not plain text', () => {
      const cssStart = clientSrc.indexOf('const CSS = `');
      const cssEnd = clientSrc.indexOf('`', cssStart + 'const CSS = `'.length);
      const css = clientSrc.slice(cssStart, cssEnd);
      const actions = /\.om-actions \.om-btn\{([^}]*)\}/.exec(css);
      assert.ok(actions, '.om-actions .om-btn rule present');
      assert.ok(/font-weight:600/.test(actions[1]),
        'row action labels are semibold in the reference');
    });
    ok('every class emitted by the JSX has a CSS rule', () => {
      const cssStart = clientSrc.indexOf('const CSS = `');
      const cssEnd = clientSrc.indexOf('`', cssStart + 'const CSS = `'.length);
      const css = clientSrc.slice(cssStart, cssEnd);
      const defined = new Set((css.match(/\.[a-z][a-z0-9-]+/g) || []).map((s) => s.slice(1)));
      const used = new Set(clientSrc.match(/om-[a-z0-9-]+/g) || []);
      const missing = [...used].filter((c) => !defined.has(c)).sort();
      assert.deepStrictEqual(missing, [], 'classes with no CSS rule: ' + missing.join(', '));
    });
    ok('select-all checkbox reflects indeterminate state', () => {
      assert.ok(/indeterminate/.test(clientSrc));
      assert.ok(/const \[selected, setSelected\] = useState\(\(\) => new Set\(\)\)/.test(clientSrc));
    });
    ok('row buttons are only 禁用/启用 and 卸载', () => {
      const labels = ['禁用', '启用', '卸载'];
      const at = labels.map((label) => clientSrc.indexOf("'" + label + "'"));
      for (let i = 0; i < labels.length; i++) {
        assert.ok(at[i] >= 0, 'missing ' + labels[i]);
        assert.ok(i === 0 || at[i] > at[i - 1], labels[i] + ' out of order');
      }
      for (const text of ['禁用更新', '启用更新', '删除文件', '更新']) {
        assert.strictEqual(clientSrc.indexOf(text), -1, 'leftover row action: ' + text);
      }
    });
    ok('row second line shows only 已启用/已禁用 status', () => {
      assert.ok(/row\.enabled \? '已启用' : '已禁用'/.test(clientSrc));
      assert.ok(!/可更新|未安装|已最新|已禁用更新/.test(clientSrc));
    });
    ok('rows are selectable via a checkbox', () => {
      assert.ok(/type: 'checkbox'/.test(clientSrc));
      assert.ok(/selected\.has\(row\.name\)/.test(clientSrc));
    });
    ok('only /bundles, /enable and /remove are called by the client', () => {
      for (const ep of ['/bundles', '/enable', '/remove', '/batch']) {
        assert.ok(clientSrc.indexOf("'" + ep + "'") >= 0, 'missing endpoint ' + ep);
      }
      for (const ep of ['/ignore', '/upgrade', '/install', '/install-url', '/install-npm', '/delete-file', '/config']) {
        assert.strictEqual(clientSrc.indexOf("'" + ep + "'"), -1, 'leftover endpoint ' + ep);
      }
    });
    ok('enable row action toggles the flag and refreshes', () => {
      assert.ok(/'\/enable'/.test(clientSrc), 'enable endpoint');
      assert.ok(/enabled: !row\.enabled/.test(clientSrc), 'enabled toggled');
      assert.ok(/row\.enabled \? ' 已禁用。' : ' 已启用。'/.test(clientSrc), 'enable feedback');
    });
    ok('uninstall renders only for removable rows', () => {
      assert.ok(/row\.removable \?/.test(clientSrc), 'removable gate');
    });
    ok('batch actions always require an explicit selection', () => {
      assert.ok(/const canRemove = chosen\.some/.test(clientSrc), 'remove needs a selection');
      assert.ok(!/canUpdate|canDeleteFile/.test(clientSrc), 'removed batch buttons have no leftover gate');
      const start = clientSrc.indexOf('const runBatch = useCallback(');
      const end = clientSrc.indexOf('}, [rows, selected, batchBusy, refresh])', start);
      const body = clientSrc.slice(start, end);
      assert.ok(/const names = rows\.filter\(\(r\) => selected\.has\(r\.name\)\)\.map\(\(r\) => r\.name\)/.test(body),
        'targets come only from the selected rows');
    });
    ok('batch failures name every package that failed, not just the first', () => {
      const start = clientSrc.indexOf('const runBatch = useCallback(');
      const end = clientSrc.indexOf('}, [rows, selected, batchBusy, refresh])', start);
      const body = clientSrc.slice(start, end);
      assert.ok(/\.filter\(\(r\) => r && !r\.ok\)/.test(body),
        'all failed results must be collected');
      assert.ok(/text\.includes\(r\.name\) \? '' : r\.name \+ '：'/.test(body),
        'each failure must be prefixed with its package name unless it already names it');
      assert.ok(!/\.find\(\(r\) => r && !r\.ok\)/.test(body),
        'a single .find() drops every failure but the first');
    });
    ok('no install/update handler functions remain', () => {
      for (const fn of ['runUpgrade', 'runInstall', 'runIgnore', 'runDeleteFile', 'saveDir', 'installFromUrl', 'saveRegistry', 'installFromNpm', 'versionLine', 'statusLabel']) {
        assert.strictEqual(clientSrc.indexOf(fn), -1, 'leftover function ' + fn);
      }
    });
    ok('client.js syntax valid', () => { new Function(clientSrc.replace(/^window\.__ModuleLoader__\.load\(/, 'return (').replace(/\}\);\s*$/, '};')); });
    ok('styles only use the 14 authoritative tokens', () => {
      const used = new Set(clientSrc.match(/--dsw-[a-z0-9-]+/g) || []);
      const allowed = new Set([
        '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2',
        '--dsw-alias-bg-overlay', '--dsw-alias-border-l1', '--dsw-alias-border-l2',
        '--dsw-alias-brand-primary', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
        '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
        '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
        '--dsw-specific-sidebar-fill',
      ]);
      for (const token of used) assert.ok(allowed.has(token), 'unknown token ' + token);
    });
    ok('no hardcoded hex colors in the stylesheet', () => {
      const start = clientSrc.indexOf('const CSS = `');
      assert.ok(start > 0, 'CSS block located');
      const end = clientSrc.indexOf('`', start + 'const CSS = `'.length);
      assert.ok(end > start, 'CSS block terminated');
      const css = clientSrc.slice(start, end);
      assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'hex color found: ' + (css.match(/#[0-9a-fA-F]{3,8}\b/) || [''])[0]);
    });

    console.log('\n' + passed + ' passed, ' + failed + ' failed');
    process.exitCode = failed ? 1 : 0;
  } catch (e) {
    console.error('\nFATAL: ' + (e && e.stack || e));
    process.exitCode = 1;
  }
})();
