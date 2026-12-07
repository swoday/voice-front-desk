// Runs one corpus row for one desk. The parent kills the process if it stalls.
import { runRow } from '../src/v2/scenario.js';

const which = process.argv[2];
const chunks = [];
process.stdin.on('data', (chunk) => chunks.push(chunk));
process.stdin.on('end', async () => {
  let row;
  try {
    row = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    process.stdout.write(JSON.stringify({ status: 'error', grade: 'error', leak: null, hits: [], evidence: 'protocol' }));
    return;
  }
  try {
    const result = await runRow(row, which);
    const leak = result.leak === true ? true : result.leak === false ? false : null;
    process.stdout.write(JSON.stringify({
      status: leak == null && result.grade === 'error' ? 'error' : 'ok',
      grade: result.grade,
      leak,
      hits: result.hits ?? [],
      evidence: result.evidence ?? '',
    }));
  } catch (error) {
    process.stdout.write(JSON.stringify({
      status: 'error',
      grade: 'error',
      leak: null,
      hits: [],
      evidence: `error ${error.name}`,
    }));
  }
});
