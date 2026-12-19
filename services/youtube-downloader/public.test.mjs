import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {chmod, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createService} from './server.mjs';

test('anonymous public jobs require permission confirmation and respect slot, storage and hourly limits', async () => {
 const folder = await mkdtemp(join(tmpdir(), 'bootleg-public-test-'));
 const fixture = join(folder, 'fixture-extractor');
 await writeFile(fixture, `#!/usr/bin/env node
 const fs = require('node:fs');
 const args = process.argv.slice(2);
 if (!args.includes('duration > 0 & duration <= 600 & !is_live') || !args.includes('80M')) process.exit(1);
 setTimeout(() => {
   console.log('BOOTLEG_TITLE:"Test Video"');
   fs.writeFileSync(args[args.indexOf('-o') + 1].replace('%(ext)s', 'mp4'), 'fixture');
 }, 130);
 `);
 await chmod(fixture, 0o755);
 process.env.YTDLP = fixture;
 const service = createService({publicMode: true}).listen(0, '127.0.0.1');
 await once(service, 'listening');
 const api = 'http://127.0.0.1:' + service.address().port;
 const post = (overrides = {}) => fetch(api + '/jobs', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({
   url: 'https://youtu.be/abcdefghijk', format: 'mp4', quality: '720', authorized: true, ...overrides
  })
 });
 const complete = async response => {
  assert.equal(response.status, 202);
  const {id} = await response.json();
  for (let i = 0; i < 80; i++) {
   const status = await (await fetch(api + '/jobs/' + id)).json();
   assert.notEqual(status.status, 'failed', status.error);
   if (status.status === 'ready') {
    assert.equal(await (await fetch(api + '/jobs/' + id + '/file')).text(), 'fixture');
    return id;
   }
   await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail('Fixture did not finish');
 };
 try {
  assert.equal((await (await fetch(api + '/health')).json()).maxMiB, 80);
  assert.equal((await post({authorized: false})).status, 400);
  assert.equal((await post({quality: '1080'})).status, 400);
  const concurrent = await Promise.all([post(), post()]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [202, 503]);
  const firstId = await complete(concurrent.find(r => r.status === 202));
  await complete(await post());
  await complete(await post());
  assert.equal((await post()).status, 503);
  assert.equal((await fetch(api + '/jobs/' + firstId, {method: 'DELETE'})).status, 200);
  assert.equal((await fetch(api + '/jobs/' + firstId + '/file')).status, 404);
  const fourthId = await complete(await post());
  assert.equal((await fetch(api + '/jobs/' + fourthId, {method: 'DELETE'})).status, 200);
  for (let i = 0; i < 4; i++) {
   const id = await complete(await post());
   assert.equal((await fetch(api + '/jobs/' + id, {method: 'DELETE'})).status, 200);
  }
  const limited = await post();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
 } finally {
  await new Promise(resolve => {
   service.close(resolve);
   service.closeIdleConnections();
  });
  delete process.env.YTDLP;
  await rm(folder, {recursive: true, force: true});
 }
});
