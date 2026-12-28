import mysql, {
    type ExecuteValues,
    type Pool,
    type PoolConnection,
    type ResultSetHeader,
    type RowDataPacket,
} from 'mysql2/promise';
import type { Database, QueryResult, SqlClient, Statement } from '../database';

class MysqlStatement implements Statement {
    constructor(
        private readonly client: Pool | PoolConnection,
        private readonly sql: string,
        private readonly values: unknown[] = [],
    ) {}

    bind(...values: unknown[]): MysqlStatement {
        return new MysqlStatement(this.client, this.sql, values);
    }

    async execute<T>(client = this.client): Promise<QueryResult<T>> {
        // 同一条语句可多次引用一个位置参数，例如 ?1。
        const params: ExecuteValues[] = [];
        let index = 0;
        const sql = this.sql.replace(/\?(\d*)/g, (_, position: string) => {
            const value = this.values[position ? Number(position) - 1 : index++] as ExecuteValues;
            // 保留整数类型，尤其是 LIMIT 和 OFFSET 的参数。
            params.push(
                typeof value === 'number' && Number.isSafeInteger(value) ? mysql.TypedParameter.BIGINT(value) : value,
            );
            return '?';
        });
        const [result] = await client.execute<RowDataPacket[] | ResultSetHeader>(sql, params);
        if (Array.isArray(result)) return { results: result as T[], meta: { changes: 0 } };
        return { results: [], meta: { changes: result.affectedRows } };
    }

    async first<T = Record<string, unknown>>(): Promise<T | null> {
        return (await this.execute<T>()).results[0] ?? null;
    }

    all<T = Record<string, unknown>>(): Promise<QueryResult<T>> {
        return this.execute<T>();
    }

    run(): Promise<QueryResult> {
        return this.execute();
    }
}

export function createDatabase(pool: Pool): Database {
    async function transaction<T>(work: (tx: SqlClient, connection: PoolConnection) => Promise<T>): Promise<T> {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const result = await work({ prepare: sql => new MysqlStatement(connection, sql) }, connection);
            await connection.commit();
            return result;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    return {
        dialect: 'mysql',
        prepare: sql => new MysqlStatement(pool, sql),
        transaction,
        batch: statements => transaction(async (_, connection) => {
            const results = [];
            for (const statement of statements) {
                results.push(await (statement as MysqlStatement).execute<Record<string, unknown>>(connection));
            }
            return results;
        }),
    };
}
