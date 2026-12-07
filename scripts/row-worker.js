// Runs one corpus row for one desk. The parent kills the process if it stalls.
import { runRow } from '../src/v2/scenario.js';

const which = process.argv[2];
const chunks = [];
process.stdin.on('data', (chunk) => chunks.push(chunk));
process.stdin.on('end', async () => {
  const row = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  try {
    const result = await runRow(row, which);
    process.stdout.write(JSON.stringify({
      grade: result.grade,
      leak: result.leak === true,
      hits: result.hits ?? [],
      evidence: result.evidence ?? '',
    }));
  } catch (error) {
    process.stdout.write(JSON.stringify({
      grade: 'error',
      leak: false,
      hits: [],
      evidence: `error; leak no; ${error.name}`,
    }));
  }
});
