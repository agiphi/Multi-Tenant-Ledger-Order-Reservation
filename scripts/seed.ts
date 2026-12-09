import 'dotenv/config';
import { pool } from '../src/db.ts';
import { runSeed } from '../src/seed.ts';

async function main() {
  try {
    const result = await runSeed();
    console.log(JSON.stringify({ seeded: true, ...result }, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
