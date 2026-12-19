export const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export async function allow(sql, scope, now, seconds, max) {
  const row = await sql(`INSERT INTO reset_limits VALUES(?,?,1)
    ON CONFLICT(scope) DO UPDATE SET n=CASE WHEN until_ts<=? THEN 1 ELSE n+1 END,
    until_ts=CASE WHEN until_ts<=? THEN excluded.until_ts ELSE until_ts END
    RETURNING n`, scope, now + seconds, now, now).first();
  return row.n <= max;
}

