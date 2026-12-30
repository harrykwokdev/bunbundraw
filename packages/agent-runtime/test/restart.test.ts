import { expect, it } from 'bun:test';

for (const [index, stage] of ['diagnosis', 'search', 'answer', 'review'].entries()) {
  it('AC-10 restarts during ' + stage + ' without repeating a request or overwriting completed work', async () => {
    const path = (Bun.env.TMPDIR || '/tmp') + '/researchflow-restart-' + crypto.randomUUID() + '.sqlite';
    const start = (mode: string) => Bun.spawn([process.execPath, import.meta.dir + '/fixtures/restart.ts', mode], {
      env: { ...Bun.env, DATABASE_URL: path }, stdout: 'pipe', stderr: 'inherit',
    });
    try {
      expect(await start(String(index + 1)).exited).toBe(71);
      const restarted = start('resume');
      const text = await new Response(restarted.stdout).text();
      expect(await restarted.exited).toBe(0);
      const result = JSON.parse(text);
      expect(result).toMatchObject({ calls: 0, changed: 1, repeated: 0, count: 1, outcome: 'interrupted',
        original: true, last: { stage, status: 'interrupted' },
        spent: { models: Math.max(index, 1), searches: index ? 1 : 0 } });
      expect(result.endedAt).toBeGreaterThan(0);
      if (index >= 1) expect(result.search).toBe(index > 1 ? 'done' : 'cancelled');
      if (index >= 1) expect(result.answer).toBe(index === 3 ? 'done' : 'cancelled');
      if (index === 3) expect(result.retained).toBe(true);
    } finally {
      for (const suffix of ['', '-shm', '-wal']) await Bun.file(path + suffix).delete().catch(() => {});
    }
  });
}
