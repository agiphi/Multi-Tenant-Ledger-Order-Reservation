import { Pool } from 'pg';

const connectionString = process.env.DATABASE_URL;
const disableSsl =
  !connectionString ||
  connectionString.includes('localhost') ||
  connectionString.includes('127.0.0.1') ||
  connectionString.includes('sslmode=disable');

export const pool = new Pool({
  connectionString,
  max: 100,
  ssl: disableSsl ? false : { rejectUnauthorized: false },
});
