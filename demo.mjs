import {run, localModel} from './orchestrator.mjs';

const tasks = [
  'Dịch sang tiếng Anh: Hẹn gặp lại.',
  'Tóm tắt: Nhóm đã hoàn thành bản thử nghiệm. Tuần tới nhóm sẽ đo tốc độ.',
  'Write Python code to reverse a list.',
  'What is a queue?'
];
const [mode, model] = process.argv.slice(2);
if (mode && (mode !== '--local' || !model)) {
  console.error('Usage: node demo.mjs [--local MODEL_ID]');
  process.exit(2);
}
const worker = mode ? localModel(model) : agent => 'Dry run: selected ' + agent;
const report = await run(tasks, worker);
console.log(JSON.stringify({mode: mode ? 'local' : 'dry-run', ...report}, null, 2));
if (report.metrics.failed) process.exitCode = 1;
