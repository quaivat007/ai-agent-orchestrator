import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {setTimeout as pause} from 'node:timers/promises';
import {route, run, localModel} from './orchestrator.mjs';

for (const [input, expected] of [
  ['DỊCH đoạn code', 'translate'], ['Tóm tắt Python'.normalize('NFD'), 'summarize'],
  ['LẬP TRÌNH', 'code'], ['debug this', 'code'], ['decode', 'general'],
  ['đcode', 'general'], ['summary!', 'summarize'], ['translate this', 'translate']
]) test(input, () => assert.equal(route(input), expected));

test('input limits', () => {
  for (const bad of [null, 3, {}, '', '  ', 'a'.repeat(8001)]) assert.throws(() => route(bad));
  assert.equal(route('a'.repeat(8000)), 'general');
});
test('invalid worker limits', async () => {
  for (const limit of [0, -1, 2.5, 17]) await assert.rejects(run([], String, limit));
});
test('empty batch', async () => {
  const {metrics} = await run([], String);
  assert.equal(metrics.p95Ms, null);
  assert.equal(metrics.completed, 0);
});
test('order, concurrency, failure isolation and redaction', async () => {
  let active = 0, peak = 0;
  const {results, metrics} = await run(['slow','fast',null,'fail','last'], async (_, text) => {
    peak = Math.max(peak, ++active);
    await pause(text === 'slow' ? 30 : 1);
    active--;
    if (text === 'fail') throw Error('sensitive detail');
    return text;
  }, 2);
  assert.equal(peak, 2);
  assert.deepEqual(results.map(r => r.output), ['slow','fast',undefined,undefined,'last']);
  assert.equal(results[2].error, 'invalid_input');
  assert.equal(results[3].error, 'worker_failed');
  assert.ok(!JSON.stringify(results).includes('sensitive detail'));
  assert.equal(metrics.completed, 3);
  assert.equal(metrics.failed, 2);
  assert.equal(metrics.p95Ms, Math.max(...results.filter(r=>r.ok).map(r=>r.ms)));
});

test('loopback chat protocol and error paths', async t => {
  const requests = [];
  const server = http.createServer(async (req,res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const body = JSON.parse(data);
    requests.push([req.method, req.url, body]);
    switch (body.messages[1].content) {
      case 'hang': return;
      case 'redirect': res.writeHead(302, {Location:'/unexpected'}); return res.end();
      case 'limit': res.writeHead(429); return res.end();
      case 'bad': return res.end('invalid');
      case 'empty': return res.end('{}');
      case 'large': return res.end('x'.repeat(1000001));
      default: res.end(JSON.stringify({choices:[{message:{content:'Xin chào'}}]}));
    }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const {port} = server.address();
  const worker = localModel('fixture', {port});
  assert.equal(await worker('translate','hello'), 'Xin chào');
  const [method,path,body] = requests[0];
  assert.equal(method, 'POST');
  assert.equal(path, '/v1/chat/completions');
  assert.equal(body.model, 'fixture');
  assert.match(body.messages[0].content, /Translate/);
  for (const input of ['redirect','limit','bad','empty','large'])
    await assert.rejects(worker('general',input));
  assert.equal(requests.length, 6);
  await assert.rejects(localModel('fixture',{port,timeout:100})('general','hang'), /Timeout/);
});
