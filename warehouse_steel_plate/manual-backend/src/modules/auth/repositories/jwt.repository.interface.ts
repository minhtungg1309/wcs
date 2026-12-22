export const JWT_STRATEGY_REPOSITORY = Symbol('JWT_STRATEGY_REPOSITORY');

/** Everything a request needs to authenticate and authorize, read in one go. */
export interface AccountAccessRecord {
  id: string;
  code: string;
  username: string;
  name: string | null;
  email: string;
  is_active: boolean;
  is_deleted: boolean;
  /** Codes of the account's live roles. */
  roles: string[];
  /** Codes of live permissions granted through those roles. */
  permissions: string[];
}

export interface JwtStrategyRepository {
  findAccountForValidation(
    accountId: string,
  ): Promise<AccountAccessRecord | null>;
}
