import { randomUUID } from 'node:crypto';
import { PrismaClient } from '../src/generated/prisma-client/index.js';
import { PrismaAccountRepository } from '../src/modules/system/accounts/repositories/prisma-account.repository.js';
import type { PrismaService } from '../src/database/prisma.service.js';

describe('concurrent ADMIN account mutations in isolated PostgreSQL schema', () => {
  const owner = new PrismaClient();
  const schema = `auth_test_${randomUUID().replaceAll('-', '')}`;
  let db: PrismaClient;
  let created = false;
  let repository: PrismaAccountRepository;
  const ids = [randomUUID(), randomUUID()];
  const roleId = randomUUID();

  beforeAll(async () => {
    const [source] = await owner.$queryRaw<
      { name: string }[]
    >`SELECT current_schema() AS name`;
    const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';
    // Identifiers come only from our generated UUID and database metadata.
    await owner.$executeRawUnsafe(`CREATE SCHEMA ${quote(schema)}`);
    created = true;
    for (const table of ['Account', 'Role', 'account_role', 'RevokedToken']) {
      await owner.$executeRawUnsafe(
        `CREATE TABLE ${quote(schema)}.${quote(table)} (LIKE ${quote(source!.name)}.${quote(table)} INCLUDING ALL)`,
      );
    }
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set('schema', schema);
    db = new PrismaClient({ datasourceUrl: url.toString() });
    repository = new PrismaAccountRepository(db as PrismaService);
    await db.role.create({
      data: { id: roleId, code: 'ADMIN', name: 'Test ADMIN' },
    });
  });

  beforeEach(async () => {
    await db.accountRole.deleteMany();
    await db.account.deleteMany();
    for (const id of ids) {
      await db.account.create({
        data: {
          id,
          code: id,
          username: id,
          email: `${id}@test.invalid`,
          password: 'unused-test-hash',
          roles: { create: { role_id: roleId } },
        },
      });
    }
  });

  afterAll(async () => {
    await db?.$disconnect();
    if (created && /^auth_test_[a-f0-9]{32}$/.test(schema)) {
      await owner.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    }
    await owner.$disconnect();
  });

  it.each(['disable', 'delete', 'demote', 'admin-update'])(
    'keeps one ADMIN when two %s operations race',
    async (operation) => {
      const mutate = (id: string) => {
        if (operation === 'disable') return repository.setActive(id, false);
        if (operation === 'delete') return repository.softDelete(id);
        if (operation === 'demote') return repository.syncRoles(id, []);
        return repository.updateAdmin(id, { name: 'Changed' }, []);
      };
      const results = await Promise.allSettled(ids.map(mutate));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const failure = results.find(
        (r) => r.status === 'rejected',
      ) as PromiseRejectedResult;
      expect(failure.reason.message).toContain('ít nhất một tài khoản ADMIN');
      expect(
        await db.account.count({
          where: {
            is_active: true,
            is_deleted: false,
            roles: {
              some: {
                role: { code: 'ADMIN', is_deleted: false },
              },
            },
          },
        }),
      ).toBe(1);
      if (operation === 'admin-update') {
        const unchanged = await db.account.findFirst({
          where: { roles: { some: { role_id: roleId } } },
        });
        expect(unchanged?.name).toBeNull();
      }
    },
  );
});
