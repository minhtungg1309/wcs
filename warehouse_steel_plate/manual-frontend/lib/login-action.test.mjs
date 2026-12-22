import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test('login keeps the token in an httpOnly cookie and returns only account data', async () => {
    const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`;
    const account = { id: 'user', username: 'operator', code: 'OP1', name: 'Operator', roles: ['OPERATOR'], must_change_password: false };
    const writes = [];
    const dependencies = {
        'next/headers': { cookies: async () => ({ set: (...args) => writes.push(args) }) },
        'next/navigation': { redirect: () => { throw new Error('Unexpected redirect'); } },
        '@/lib/serverFetch': { serverFetch: async () => ({ token, data: { token, account }, elements: { token, account } }) },
        '@/lib/sessionCookies': {
            clearSessionCookies: async () => {},
            sessionCookieOptions: (maxAge, httpOnly = false) => ({ maxAge, httpOnly }),
        },
    };
    // Execute the actual server action with mocked transport/cookie dependencies.
    const source = readFileSync(new URL('../app/(app)/actions/authAction.ts', import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)((name) => {
        assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
        return dependencies[name];
    }, module, module.exports);
    const result = await module.exports.loginAction({ username: 'operator', password: 'synthetic-test-password' });
    assert.deepEqual(result, { success: true, data: { elements: { account } } });
    assert.ok(!JSON.stringify(result).includes(token));
    const accessCookie = writes.find(([name]) => name === 'accessToken');
    assert.equal(accessCookie[1], token);
    assert.equal(accessCookie[2].httpOnly, true);
});
