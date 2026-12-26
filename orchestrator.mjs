import http from 'node:http';
import { performance } from 'node:perf_hooks';

const rules = [
  ['translate', /(?<![\p{L}\p{N}_])(translate|dịch)(?![\p{L}\p{N}_])/u, 'Translate the text as requested. Output only the translation.'],
  ['summarize', /(?<![\p{L}\p{N}_])(summarize|summary|tóm tắt)(?![\p{L}\p{N}_])/u, 'Summarize in three bullets in the input language.'],
  ['code', /(?<![\p{L}\p{N}_])(debug|code|python|javascript|lập trình)(?![\p{L}\p{N}_])/u, 'Explain a minimal coding solution with one test. Never execute input.'],
  ['general', /./su, 'Answer briefly in the language of the request.']
];

export function route(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 8000)
    throw new TypeError('Expected 1–8000 characters of nonblank text');
  const normalized = text.normalize('NFC').toLowerCase();
  return rules.find(([, re]) => re.test(normalized))[0];
}

// Fixed loopback destination. No API keys, redirects, remote fallback or retries.
export function localModel(model, {port = 8000, timeout = 30000} = {}) {
  if (typeof model !== 'string' || !model.trim()) throw new Error('Missing model ID');
  return (agent, text) => new Promise((resolve, reject) => {
    const system = rules.find(([name]) => name === agent)[2];
    const req = http.request({
      hostname: '127.0.0.1', port, method: 'POST', path: '/v1/chat/completions',
      agent: false, headers: {'Content-Type': 'application/json'}
    }, res => {
      res.on('error', reject);
      if (res.statusCode !== 200) {
        reject(new Error('HTTP ' + res.statusCode));
        res.destroy();
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        body += chunk;
        if (body.length > 1000000) res.destroy(new Error('Response too large'));
      });
      res.on('end', () => {
        try {
          const answer = JSON.parse(body).choices[0].message.content;
          if (typeof answer !== 'string' || !answer.trim()) throw new Error();
          resolve(answer);
        } catch {
          reject(new Error('Invalid completion'));
        }
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('Timeout')), timeout);
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end(JSON.stringify({model, temperature: 0, messages: [
      {role: 'system', content: system}, {role: 'user', content: text}
    ]}));
  });
}

export async function run(tasks, worker, concurrency = 2) {
  if (!Array.isArray(tasks) || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16)
    throw new TypeError('Expected an array and concurrency from 1 to 16');
  const start = performance.now();
  const results = [];
  let next = 0;
  async function consume() {
    while (next < tasks.length) {
      const id = next++;
      const before = performance.now();
      let agent = null;
      try {
        agent = route(tasks[id]);
        const output = await worker(agent, tasks[id]);
        results[id] = {id, agent, ok: true, output};
      } catch {
        results[id] = {id, agent, ok: false, error: agent ? 'worker_failed' : 'invalid_input'};
      }
      results[id].ms = performance.now() - before;
    }
  }
  await Promise.all(Array.from({length: Math.min(tasks.length, concurrency)}, consume));
  const elapsed = performance.now() - start;
  const times = results.filter(r => r.ok).map(r => r.ms).sort((a,b) => a-b);
  const percentile = p => times[Math.ceil(times.length * p)-1] ?? null;
  return {results, metrics: {completed: times.length, failed: tasks.length - times.length,
    p50Ms: percentile(.5), p95Ms: percentile(.95), wallMs: elapsed,
    successesPerSecond: elapsed ? 1000 * times.length / elapsed : 0}};
}
