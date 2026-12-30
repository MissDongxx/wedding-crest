import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

import * as types from '../src/extensions/ai/types';

// Run the real provider and notifier with no network or production credentials.
function load(
  path: string,
  modules: Record<string, unknown>,
  globals: Record<string, unknown>
) {
  const context = vm.createContext({
    ...globals,
    exports: {},
    require: (id: string) => {
      assert.ok(id in modules, 'Unexpected dependency: ' + id);
      return modules[id];
    },
  });
  vm.runInContext(
    ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
    context
  );
  return context.exports;
}

async function main() {
  const messages: any[] = [];
  const pending: Promise<void>[] = [];
  const log: unknown[] = [];
  let offline = false;
  const { notifyWeddingGenerationFailure: notify } = load(
    'src/shared/services/wedding-monitor.ts',
    {
      '@opennextjs/cloudflare': {
        getCloudflareContext: () => ({
          ctx: { waitUntil: (job: Promise<void>) => pending.push(job) },
          env: {
            WEDDING_MONITOR: {
              report: async (event: unknown) => {
                if (offline) throw Error('PRIVATE');
                messages.push(event);
              },
            },
          },
        }),
      },
    },
    { console: { error: (...args: unknown[]) => log.push(args) } }
  );
  let status = 401;
  let code = 'invalidApiKey';
  const { RunwareProvider } = load(
    'src/extensions/ai/runware.ts',
    {
      '@/shared/lib/hash': { getUuid: () => 'id' },
      '.': {},
      './types': types,
    },
    {
      fetch: async () =>
        Response.json(
          {
            errors: [
              {
                code,
                message: 'PRIVATE prompt https://example.org/?token=PRIVATE',
              },
            ],
          },
          { status }
        ),
    }
  );
  const provider = new RunwareProvider({ apiKey: 'PRIVATE' });
  const info = {
    stage: '提交',
    projectId: 'p1',
    generationId: 'g1',
    model: 'google:nano-banana@2-lite',
    provider: 'runware',
  };
  for (const [http, reason, expected] of [
    [401, 'invalidApiKey', '鉴权'],
    [200, 'insufficientCredits', '额度'],
    [429, 'rateLimit', '限流'],
    [503, 'internalError', '服务器'],
  ] as const) {
    status = http;
    code = reason;
    const error = await provider
      .generate({
        params: { mediaType: 'image', model: info.model, prompt: 'PRIVATE' },
      })
      .catch((e: Error) => e);
    assert.doesNotMatch(error.message, /PRIVATE/);
    await notify({ ...info, error });
    await pending.at(-1);
    const msg = messages.at(-1)!;
    assert.equal(msg.code, code);
    assert.ok(msg.reason.includes(expected));
    assert.equal(msg.model, info.model);
    if (http !== 200) assert.equal(msg.status, http);
    if (http === 401) console.log('SIMULATION ' + JSON.stringify(msg));
  }
  assert.equal(pending.length, 4);
  status = 200;
  code = 'moderation_blocked';
  const result = await provider.query({ taskId: 'fixture' });
  assert.equal(result.taskStatus, 'failed');
  await notify({ ...info, stage: '查询结果', error: result.taskInfo });
  await pending.at(-1);
  assert.match(messages.at(-1)!.reason, /审核/);
  await notify({ ...info, error: { code: 'sk-PRIVATE', message: 'PRIVATE' } });
  await pending.at(-1);
  offline = true;
  await notify({ ...info, error: { status: 403 } });
  await pending.at(-1);
  assert.ok(JSON.stringify(log).includes('monitor delivery failed'));
  assert.doesNotMatch(JSON.stringify([log, messages]), /PRIVATE|example.org/);
  console.log(
    'PASS: Runware 401, 200 rejection, 429, 503, moderation, redaction, waitUntil and RPC failure isolation.'
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
