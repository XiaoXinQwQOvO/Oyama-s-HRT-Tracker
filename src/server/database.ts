export interface QueryResult<T = Record<string, unknown>> {
    results: T[];
    meta: { changes: number };
}

export interface Statement {
    bind(...values: unknown[]): Statement;
    first<T = Record<string, unknown>>(): Promise<T | null>;
    all<T = Record<string, unknown>>(): Promise<QueryResult<T>>;
    run(): Promise<QueryResult>;
}

export interface SqlClient {
    prepare(sql: string): Statement;
}

export type Database = SqlClient & {
    batch(statements: Statement[]): Promise<QueryResult[]>;
} & (
    | { dialect?: 'sqlite' }
    | { dialect: 'mysql'; transaction<T>(work: (tx: SqlClient) => Promise<T>): Promise<T> }
);

// MySQL 从左到右赋值。登录和分享密码都先按旧次数计算锁定时间，再增加失败次数。
export const MYSQL_BACKOFF = `
    locked_until = CASE WHEN failed_attempts >= 4
        THEN GREATEST(COALESCE(locked_until, 0), ? + (900 << LEAST(failed_attempts - 4, 2)))
        ELSE locked_until END,
    failed_attempts = failed_attempts + 1`;
