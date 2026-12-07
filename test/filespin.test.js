/**
 * Unit tests for the FileSpin n8n node. Runs against the compiled dist/
 * with a fake n8n context that records every HTTP request and answers with
 * canned FileSpin responses. Run: npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { FileSpin } = require('../dist/nodes/FileSpin/FileSpin.node.js');
const G = require('../dist/nodes/FileSpin/GenericFunctions.js');

const BASE = 'https://appdev.filespin.io/api/v1';

/** Fake IExecuteFunctions: params for one item, routes → responses. */
function fakeContext(params, routes, { continueOnFail = false } = {}) {
  const calls = [];
  const ctx = {
    calls,
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, _i, fallback) => (name in params ? params[name] : fallback),
    getCredentials: async () => ({ domain: 'appdev.filespin.io' }),
    getNode: () => ({ name: 'FileSpin', type: 'n8n-nodes-filespin.fileSpin', typeVersion: 1, position: [0, 0], parameters: {} }),
    continueOnFail: () => continueOnFail,
    helpers: {
      httpRequestWithAuthentication: async function (_cred, opts) {
        calls.push(opts);
        const key = `${opts.method} ${opts.url.replace(BASE, '')}`;
        const route = routes[key];
        if (route === undefined) throw new Error(`unexpected request ${key}`);
        const r = typeof route === 'function' ? route(opts, calls) : route;
        if (r && r.__error) {
          const e = new Error('Request failed');
          e.httpCode = String(r.__error);
          e.response = { body: r.body, headers: r.headers || {} };
          throw e;
        }
        return r;
      },
      assertBinaryData: () => ({ fileName: 'a.jpg', mimeType: 'image/jpeg' }),
      getBinaryDataBuffer: async () => Buffer.from('JPEGDATA'),
    },
  };
  return ctx;
}

async function run(params, routes, opts) {
  const ctx = fakeContext(params, routes, opts);
  const out = await new FileSpin().execute.call(ctx);
  return { out: out[0].map((x) => x.json), calls: ctx.calls };
}

// ── Pure helpers ──

test('share create body: watermark sends the Review & Approve preview and download options', () => {
  const b = G.buildShareCreateBody({ title: 'Summit - VIP', watermark: true, includeOriginal: true });
  assert.deepEqual(b.preview_options.image.odi_wm, { enabled: true });
  assert.equal(b.preview_options.image.odi.enabled, false);
  assert.equal(b.download_options.include_original, false, 'watermark wins over include original');
  assert.equal(b.download_options.image.odi.enabled, false, 'no clean resized downloads');
  assert.equal(b.download_options.image.odi_wm.enabled, true);
  assert.deepEqual(b.download_options.video, ['720p-wm-video']);
  assert.deepEqual(b.file_ids, []);
});

test('share create body: with a template, defaults are left to the template', () => {
  const b = G.buildShareCreateBody({ templateId: 'tpl1', title: 'X', expiry: '', enableOdi: true, includeOriginal: false });
  assert.equal(b.template_id, 'tpl1');
  assert.equal(b.access_control.expiry, undefined);
  assert.equal(b.allow_feedback, undefined);
  assert.equal(b.download_options, undefined);
});

test('share create body: without a template, sends downloads, expiry MONTH, branding', () => {
  const b = G.buildShareCreateBody({ assetIds: 'a, b', password: 'p', videoTranscodes: '720p-video', brandingLogoAssetId: 'logo' });
  assert.deepEqual(b.file_ids, ['a', 'b']);
  assert.equal(b.access_control.expiry, 'MONTH');
  assert.equal(b.access_control.password, 'p');
  assert.deepEqual(b.download_options, { include_original: false, image: { odi: { enabled: true } }, video: ['720p-video'], document: ['original'] });
  assert.deepEqual(b.branding, { logo_asset_id: 'logo', logo_source: 'asset' });
  assert.equal(b.allow_feedback, false);
});

test('share update body: release originals clears the watermark and allows originals', () => {
  const b = G.buildShareUpdateBody({ releaseOriginals: true, expiry: '2027-01-31T00:00:00.000Z' });
  assert.equal(b.preview_options.image.odi_wm.enabled, false);
  assert.equal(b.download_options.include_original, true);
  assert.equal(b.download_options.image.odi.enabled, true);
  assert.equal(b.expiry, '2027-01-31');
  assert.equal(b.title, undefined);
});

test('find shares: exact title first, case ignored, "VIP backstage" not matched', () => {
  const { shares } = G.sharesWithUrls({ status: 'OK', data: { baseURL: 'https://x/shared/', shares: [
    { id: '1', title: 'Summit - VIP backstage' }, { id: '2', title: 'summit - vip ' }] } });
  assert.equal(shares[0].url, 'https://x/shared/1');
  const m = G.filterSharesByTitle(shares, 'Summit - VIP', true);
  assert.deepEqual(m.map((s) => s.id), ['2']);
  assert.equal(G.filterSharesByTitle(shares, 'Summit - VIP', false).length, 2);
});

test('file request body: invite emails without open link sets send_to_list', () => {
  const b = G.buildFileRequestBody({ title: 'T', presetId: 'photos', inviteEmails: 'a@x.com', dueOn: '2027-01-15T10:00:00Z' });
  assert.equal(b.send_to_list, true);
  assert.equal(b.open_link, undefined);
  assert.equal(b.preset_id, 'photos');
  assert.equal(b.due_on, '2027-01-15');
  const t = G.buildFileRequestBody({ title: 'T', presetId: 'photos', templateId: 'tp' });
  assert.equal(t.preset_id, undefined, 'template wins over preset');
});

test('friendly errors: 401 reconnect, 402 credits, 403 plan', () => {
  assert.match(G.friendlyError(401, {}).message, /Reconnect/);
  assert.match(G.friendlyError(402, { message: 'no credits' }).message, /AI credits/);
  assert.match(G.friendlyError(403, { error: 'plan_upgrade_required' }).message, /higher FileSpin plan/);
  assert.match(G.friendlyError(400, { status: 'ERROR', error: { message: 'bad title' } }).message, /bad title/);
});

// ── Operations (bugs 1-9 from the handoff) ──

test('bug 1: Find Collection reads data.collections, one item each, id as string', async () => {
  const { out } = await run({ resource: 'collection', operation: 'find', collectionKeyword: 'Summit', collectionLimit: 50 },
    { 'POST /collections': (o) => { assert.equal(o.body.limit, 30); return { status: 'OK', data: { collections: [{ id: 5, name: 'A' }, { id: 6, name: 'B' }] } }; } });
  assert.deepEqual(out.map((c) => c.id), ['5', '6']);
});

test('bug 2: Create Collection always sends assets and unwraps the reply', async () => {
  const { out, calls } = await run({ resource: 'collection', operation: 'create', collectionName: 'C' },
    { 'POST /collection': { status: 'OK', data: { id: 77, name: 'C' } } });
  assert.deepEqual(calls[0].body.assets, []);
  assert.equal(out[0].id, '77');
});

test('bug 3: Update Metadata leaves data_schema_id out when 0, sends it when set', async () => {
  const routes = { 'POST /assets/abc/data/update': { message: 'Asset Data updated', metadata_revision: 4 } };
  const base = { resource: 'asset', operation: 'updateMetadata', assetId: 'abc', mode: 'APPEND', metadataFields: { field: [{ key: 'k', value: 'v' }] } };
  let r = await run(base, routes);
  assert.equal('data_schema_id' in r.calls[0].body, false);
  assert.equal(r.out[0].metadata_revision, 4);
  r = await run({ ...base, metadataSchemaId: 12 }, routes);
  assert.equal(r.calls[0].body.data_schema_id, 12);
});

test('bug 4: Remove Background always saves (old "return image" value becomes a new asset)', async () => {
  const routes = { 'GET /assets/abc/addons/bg_remove?mode=save_image&disposition=add_new_asset&metadata=inherit': { status: 'ok', new_asset_id: 'n1' } };
  const { out } = await run({ resource: 'addon', operation: 'removeBackground', addonAssetId: 'abc', bgSaveResultAs: 'return_image' }, routes);
  assert.equal(out[0].new_asset_id, 'n1');
  const conv = { 'GET /assets/abc/addons/bg_remove?mode=save_image&disposition=add_conversion&conversion_name=bg_removed': { status: 'ok' } };
  await run({ resource: 'addon', operation: 'removeBackground', addonAssetId: 'abc', bgSaveResultAs: 'add_conversion' }, conv);
});

test('bugs 5+6: Create Share Page sends every field and outputs url and share_url', async () => {
  const { out, calls } = await run({
    resource: 'share', operation: 'createSharePage', shareAssetIds: '', shareTitle: 'Summit - VIP', shareWatermark: true,
    sharePassword: 'code123', shareBrandingPrimaryColor: '#111111', shareAllowApproval: true, shareExpiry: 'YEAR',
  }, { 'PUT /assetshare': { id: 's1', url: 'https://x/shared/s1', status: 'IN_PROGRESS' } });
  const b = calls[0].body;
  assert.equal(b.access_control.password, 'code123');
  assert.equal(b.access_control.expiry, 'YEAR');
  assert.equal(b.branding.primary_color, '#111111');
  assert.equal(b.allow_approval, true);
  assert.equal(b.preview_options.image.odi_wm.enabled, true);
  assert.equal(out[0].url, 'https://x/shared/s1');
  assert.equal(out[0].share_url, 'https://x/shared/s1');
});

test('bug 7: Get Download Link handles a plain-text (and quoted) body', async () => {
  const { out } = await run({ resource: 'asset', operation: 'getDownloadLink', assetId: 'abc', key: 'original', delivery: 'download' },
    { 'GET /assets/abc/get_link': '"https://cdn/x?sig=1"\n' });
  assert.equal(out[0].url, 'https://cdn/x?sig=1');
});

test('bug 8: Upload File sends multipart and flattens {files:[...]}', async () => {
  const { out, calls } = await run({ resource: 'asset', operation: 'uploadFile', uploadBinaryProperty: 'data', uploadFilename: 'p.jpg' },
    { 'POST /assets/new/content/original/upload': { files: [{ id: 'f1', name: 'p.jpg', size: 8 }] } });
  assert.match(calls[0].headers['Content-Type'], /^multipart\/form-data; boundary=/);
  assert.match(calls[0].body.toString(), /name="file"; filename="p.jpg"/);
  assert.equal(out[0].id, 'f1');
});

test('bug 9: 429 is retried, then succeeds', async () => {
  let n = 0;
  const { out } = await run({ resource: 'asset', operation: 'getInfo', assetId: 'abc' },
    { 'GET /assets/abc/data': () => (++n < 2 ? { __error: 429, headers: { 'retry-after': '0.01' } } : { id: 'abc' }) });
  assert.equal(out[0].id, 'abc');
  assert.equal(n, 2);
});

test('bug 9: 402 becomes a clear credits message; continueOnFail returns it', async () => {
  const { out } = await run({ resource: 'addon', operation: 'getAutoTags', addonAssetId: 'abc' },
    { 'GET /assets/abc/addons/image_analysis': { __error: 402, body: { error: 'insufficient_credits' } } }, { continueOnFail: true });
  assert.match(out[0].error, /AI credits/);
});

// ── New event operations ──

test('Find or Create Share: reuses an exact match', async () => {
  const routes = {
    'POST /assetshares': (o) => ({ status: 'OK', data: { baseURL: 'https://x/shared/', shares: o.body.keyword
      ? [{ id: 'b', title: 'Summit - VIP backstage' }, { id: 'v', title: 'Summit - VIP' }] : [] } }),
    'GET /assetshare/v': { status: 'OK', data: { id: 'v', title: 'Summit - VIP', assets: [{ id: 'a1' }] } },
  };
  const { out, calls } = await run({ resource: 'share', operation: 'findOrCreate', shareTitle: 'Summit - VIP' }, routes);
  assert.equal(out[0].id, 'v');
  assert.equal(out[0].created, false);
  assert.equal(out[0].url, 'https://x/shared/v');
  assert.ok(!calls.some((c) => c.method === 'PUT'));
});

test('Find or Create Share: creates when there is no exact match', async () => {
  const routes = {
    'POST /assetshares': { status: 'OK', data: { baseURL: 'https://x/shared/', shares: [{ id: 'b', title: 'Summit - VIP backstage' }] } },
    'PUT /assetshare': { id: 'new', url: 'https://x/shared/new' },
    'GET /assetshare/new': { status: 'OK', data: { id: 'new', title: 'Summit - VIP', assets: [] } },
  };
  const { out } = await run({ resource: 'share', operation: 'findOrCreate', shareTitle: 'Summit - VIP', shareWatermark: true }, routes);
  assert.equal(out[0].id, 'new');
  assert.equal(out[0].created, true);
});

test('Add Assets to Share and Update Share (release originals)', async () => {
  let r = await run({ resource: 'share', operation: 'addAssets', shareId: 's1', shareAddAssetIds: 'a1,a2' },
    { 'PATCH /assetshare/s1': { status: 'OK', revision: 2 } });
  assert.deepEqual(r.calls[0].body, { file_ids: ['a1', 'a2'] });
  r = await run({ resource: 'share', operation: 'update', shareId: 's1', updateReleaseOriginals: true, shareUpdateFields: { expiry: '2027-02-01T00:00:00Z' } },
    { 'PATCH /assetshare/s1': { status: 'OK', revision: 3 } });
  assert.equal(r.calls[0].body.download_options.include_original, true);
  assert.equal(r.calls[0].body.expiry, '2027-02-01');
  assert.equal(r.out[0].revision, 3);
});

test('Get Share Analytics flattens views and downloads', async () => {
  const { out } = await run({ resource: 'share', operation: 'getAnalytics', shareId: 's1' },
    { 'GET /assetshares/s1/analytics': { status: 'OK', data: { events_by_type: { VIEW: 5 }, downloads_by_key: { original: 2 } } } });
  assert.equal(out[0].views, 5);
  assert.equal(out[0].downloads, 2);
});

test('Create File Request sends Idempotency-Key and invites people', async () => {
  const { out, calls } = await run({ resource: 'fileRequest', operation: 'create', frTitle: 'Summit - Photos', frPresetId: 'event-coverage',
    frOptions: { idempotencyKey: 'evt1-photos', inviteEmails: 'p@x.com' } }, {
    'POST /file_requests': { id: 'fr1', title: 'Summit - Photos', state: 'open' },
    'POST /file_requests/fr1/recipients': { summary: { accepted: 1 } },
  });
  assert.equal(calls[0].headers['Idempotency-Key'], 'evt1-photos');
  assert.equal(calls[0].body.send_to_list, true);
  assert.deepEqual(calls[1].body, { recipients: [{ email: 'p@x.com' }] });
  assert.equal(out[0].invited_accepted, 1);
});

test('Get File Request flattens counts', async () => {
  const { out } = await run({ resource: 'fileRequest', operation: 'get', fileRequestId: 'fr1' },
    { 'GET /file_requests/fr1': { id: 'fr1', title: 'Summit - Photos', counts: { files: { approved: 3 }, recipients: { not_yet: 1 } } } });
  assert.equal(out[0].files_approved, 3);
  assert.equal(out[0].people_not_yet, 1);
});
