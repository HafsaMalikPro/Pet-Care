import { Logger } from '@nestjs/common';

/**
 * Row-level security does not apply to superusers or BYPASSRLS roles (docs/RLS.md). If production connects with such a
 * role, every tenant policy is silently inert. In production the API and worker therefore refuse to start unless the
 * runtime role is NOSUPERUSER NOBYPASSRLS. DATABASE_ALLOW_PRIVILEGED_ROLE=true is an explicit, logged escape hatch for
 * platforms that offer a single role; it should never be used in a normal deployment.
 */
export interface RoleQueryClient {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
}

export async function assertRuntimeRole(client: RoleQueryClient, env: NodeJS.ProcessEnv = process.env, logger = new Logger('DatabaseRole')): Promise<void> {
  const [role] = await client.$queryRaw<{ name: string; super: boolean; bypass: boolean }[]>`SELECT current_user AS name, rolsuper AS super, rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`;
  if (!role || (!role.super && !role.bypass)) return;
  const what = `database role "${role.name}" is ${role.super ? 'a superuser' : 'BYPASSRLS'}; row-level security is not enforced`;
  if (env.NODE_ENV !== 'production') {
    if (env.NODE_ENV !== 'test') logger.warn(`${what} (acceptable for local development only)`);
    return;
  }
  if (env.DATABASE_ALLOW_PRIVILEGED_ROLE === 'true') {
    logger.error(`${what}. Starting anyway because DATABASE_ALLOW_PRIVILEGED_ROLE=true. Use a NOSUPERUSER NOBYPASSRLS role (docs/RLS.md).`);
    return;
  }
  throw new Error(`Refusing to start in production: ${what}. Connect with a NOSUPERUSER NOBYPASSRLS role (docs/RLS.md) or set DATABASE_ALLOW_PRIVILEGED_ROLE=true deliberately.`);
}
