import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommunityApi } from '../src/community-api.js';

function setup(signedIn = true) {
  const uploads = [], signed = [];
  const client = {
    rpc: async () => ({ data: null, error: null }),
    auth: { getSession: async () => ({ data: { session: signedIn ? { user: { id: 'student-a' } } : null }, error: null }) },
    storage: { from: bucket => ({
      upload: async (path, file, options) => { uploads.push({ bucket, path, file, options }); return { data: {}, error: null }; },
      createSignedUrls: async (paths, seconds) => { signed.push({ bucket, paths, seconds }); return { data: paths.map(path => ({ path, signedUrl: 'https://example.test/' + path })), error: null }; },
    }) },
  };
  return { api: createCommunityApi(client), uploads, signed };
}
const gif = size => new Blob([new Uint8Array(size)], { type: 'image/gif' });
test('GIF limits differ by use and accepted GIF bytes are uploaded unchanged', async () => {
  const { api, uploads } = setup();
  const limits = { avatar: 1024 * 1024, banner: 2 * 1024 * 1024, emoji: 512 * 1024, chat: 3 * 1024 * 1024, server: 1024 * 1024 };
  for (const [kind, limit] of Object.entries(limits)) {
    const image = gif(limit);
    await api.uploadMedia(image, kind);
    assert.strictEqual(uploads.at(-1).file, image);
    assert.match(uploads.at(-1).path, new RegExp('^student-a/' + kind + '/.+\\.gif$'));
    await assert.rejects(api.uploadMedia(gif(limit + 1), kind), /GIF.*limit/i);
  }
  assert.equal(uploads.length, 5);
  assert.deepEqual(uploads[0].options, { upsert: false, contentType: 'image/gif', cacheControl: '300' });
  assert.equal(uploads[0].bucket, 'community-media');
});
test('invalid uses, invalid inputs and unsigned users cannot upload', async () => {
  const { api, uploads } = setup(false);
  await assert.rejects(api.uploadMedia(gif(1), 'other'), /valid image use/i);
  await assert.rejects(api.uploadMedia(new Blob(['a'], {type:'image/svg+xml'}), 'avatar'), /JPG/);
  await assert.rejects(api.uploadMedia(gif(0), 'avatar'), /JPG/);
  await assert.rejects(api.uploadMedia(gif(1), 'avatar'), /sign in/i);
  assert.equal(uploads.length, 0);
});
test('private signed URLs retain the five minute authorization lifetime', async () => {
  const { api, signed } = setup();
  await api.signMedia(['one', 'one']);
  assert.deepEqual(signed, [{ bucket: 'community-media', paths: ['one'], seconds: 300 }]);
});
test('static uploads are resized and stored with the optimized content type', async () => {
  const { api, uploads } = setup();
  const oldBitmap = globalThis.createImageBitmap, oldDocument = globalThis.document;
  let drawn;
  globalThis.createImageBitmap = async () => ({ width: 2400, height: 1200, close() {} });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext() { return { drawImage: (...args) => { drawn = args; } }; }, toBlob(callback) { callback(new Blob(['optimized'], { type: 'image/webp' })); } }) };
  try {
    await api.uploadMedia(new Blob(['source'], { type: 'image/jpeg' }), 'avatar');
    assert.deepEqual(drawn.slice(1), [0, 0, 512, 256]);
    assert.equal(uploads[0].file.type, 'image/webp');
    assert.match(uploads[0].path, /\.webp$/);
    assert.equal(uploads[0].options.contentType, 'image/webp');
  } finally { globalThis.createImageBitmap = oldBitmap; globalThis.document = oldDocument; }
});

test('static input and encoded output limits prevent oversized uploads', async () => {
  const { api, uploads } = setup();
  await assert.rejects(api.uploadMedia(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type:'image/jpeg' }), 'chat'), /5 MB/);
  const oldBitmap = globalThis.createImageBitmap, oldDocument = globalThis.document;
  let attempts = 0, closed = false;
  globalThis.createImageBitmap = async () => ({ width: 1200, height: 1200, close() { closed = true; } });
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }), toBlob(callback) { attempts++; callback(new Blob([new Uint8Array(129 * 1024)], { type:'image/webp' })); } }) };
  try {
    await assert.rejects(api.uploadMedia(new Blob(['source'], {type:'image/jpeg'}), 'emoji'), /could not be optimized/i);
    assert.equal(attempts, 5); assert.equal(closed, true); assert.equal(uploads.length, 0);
  } finally { globalThis.createImageBitmap = oldBitmap; globalThis.document = oldDocument; }
});
test('animated PNG and WebP are rejected rather than silently flattened', async () => {
  const { api, uploads } = setup();
  const apng = new Uint8Array([137,80,78,71,13,10,26,10, 0,0,0,0, 97,99,84,76, 0,0,0,0]);
  const webp = new Uint8Array([82,73,70,70, 10,0,0,0, 87,69,66,80, 86,80,56,88, 1,0,0,0, 2,0]);
  for (const [bytes, type] of [[apng,'image/png'], [webp,'image/webp']]) {
    await assert.rejects(api.uploadMedia(new Blob([bytes], {type}), 'chat'), /GIF to preserve animation/);
  }
  assert.equal(uploads.length, 0);
});
