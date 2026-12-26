# AI Agent Orchestrator

Route English and Vietnamese tasks to four prompt-based agents, run a bounded queue, and measure completion latency. The default demo needs Node.js 22+ and no dependencies, account, GPU or network.

## Try it

~~~sh
node demo.mjs
node --test orchestrator.test.mjs
~~~

The dry run prints a JSON report. Its outputs are routing labels, not model answers. Tests use a temporary loopback HTTP server.

| Example | Selected agent |
| --- | --- |
| Dịch sang tiếng Anh: Hẹn gặp lại. | translate |
| Tóm tắt: Nhóm đã hoàn thành bản thử nghiệm. | summarize |
| Write Python code to reverse a list. | code |
| What is a queue? | general |

## How requests flow

~~~mermaid
flowchart LR
  A[Task list] --> B[Bounded queue]
  B --> C{Keyword router}
  C --> D[Translation]
  C --> E[Summary]
  C --> F[Code help]
  C --> G[General]
  D & E & F & G --> H[Dry run or local chat server]
  H --> I[Ordered results and metrics]
~~~

The router normalizes Unicode and matches keywords in table order. Translation wins for mixed requests like “translate this code”. It can miss paraphrases or classify quoted keywords incorrectly. Each agent uses a different system prompt with the same model. No agent runs generated code.

## Optional local inference

Start a trusted OpenAI-compatible server, such as vLLM on a supported ROCm system. Serve a chat model on 127.0.0.1:8000 without authentication. Replace MODEL_ID with its served name.

~~~sh
node demo.mjs --local MODEL_ID
~~~

The adapter sends only to the loopback chat completions endpoint, with a 30-second deadline and no retries. The server may log prompts or forward requests, so use synthetic inputs. The CLI prints outputs to your terminal.

## Custom batch

~~~js
import {run, localModel} from './orchestrator.mjs';

const worker = localModel('MODEL_ID', {port: 8000, timeout: 15000});
const report = await run(['Dịch sang tiếng Anh: Xin chào.', 'Explain a queue.'], worker, 2);
console.log(report.metrics);
~~~

Concurrency defaults to 2 and accepts 1–16. A failed task gets an error label while the queue continues. Results preserve input order. The CLI exits with status 1 if any task fails.

## Reading the measurements

- p50 and p95 use nearest ranks over successful tasks, including routing and inference but excluding queue wait.
- Throughput divides successful completions by total batch wall time, including failures.
- For comparisons, warm the server first and hold the model, prompts and concurrency constant. Four examples are a smoke test. Dry-run timing does not measure GPU speed.

The tests cover routing, validation, scheduling, HTTP request format, timeouts, redirects and invalid responses. They do not require or validate a real GPU.
