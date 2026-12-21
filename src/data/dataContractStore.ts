/**
 * The device's copy of the data contract (see dataContract.ts), in the
 * data_contract table.
 */
import { dbTransaction } from './db';
import { makeApiCall } from './api';
import {
    checkSession,
    contractUpdate,
    describeContractChange,
    mergeContractUpdates,
    parsePublishedContract,
    updatedScripts,
    type ContractProblem,
    type ContractUpdate,
    type PublishedContract,
} from './dataContract';
import { logWarning } from '@/src/utils/logError';

export async function getDataContract(): Promise<PublishedContract | null> {
    try {
        const rows = await dbTransaction('select data_version, contract from data_contract where id=1;');
        if (!rows?.[0]?.contract) return null;
        return { dataVersion: rows[0].data_version ?? null, contract: JSON.parse(rows[0].contract) };
    } catch {
        return null;
    }
}

/**
 * The published contract, or null when the editor can't give one (older editor, offline).
 * Its own circuit: failures here must not hold up syncs.
 */
export async function fetchDataContract(): Promise<PublishedContract | null> {
    try {
        const res = await makeApiCall('webeditor', '/data-contract', undefined, { circuitScope: 'data-contract' });
        if (!res.ok) throw new Error(`data-contract request failed with status ${res.status}`);
        const contract = parsePublishedContract(await res.json());
        if (!contract) throw new Error('data-contract response has an unexpected shape');
        return contract;
    } catch (e) {
        logWarning('dataContract.fetch', e);
        return null;
    }
}

/**
 * Stores a fetched contract, inside the sync's transaction when `txn` is given.
 *
 * `previous` is the stored contract and `unseen` the changes not yet dismissed,
 * both read before the transaction. Returns the breaking and rule changes the
 * fetched contract brings; they are added to the unseen ones, which stay until
 * dismissed.
 */
export async function saveDataContract(
    fetched: PublishedContract,
    { previous, unseen }: { previous: PublishedContract | null; unseen: ContractUpdate | null },
    txn?: any,
): Promise<ContractUpdate | null> {
    const update = contractUpdate(previous, fetched);
    const now = new Date().toISOString();

    if (update) {
        await dbTransaction(
            `insert or replace into data_contract (id, data_version, contract, changes, changes_seen, updatedAt) values (1, ?, ?, ?, 0, ?);`,
            [fetched.dataVersion, JSON.stringify(fetched.contract), JSON.stringify(mergeContractUpdates(unseen, update)), now],
            undefined,
            txn,
        );
    } else {
        await dbTransaction(
            `insert into data_contract (id, data_version, contract, changes_seen, updatedAt) values (1, ?, ?, 1, ?)
                on conflict(id) do update set data_version=excluded.data_version, contract=excluded.contract, updatedAt=excluded.updatedAt;`,
            [fetched.dataVersion, JSON.stringify(fetched.contract), now],
            undefined,
            txn,
        );
    }

    return update;
}

/** Sends each change to the editor with the device's other reports. */
export function reportContractUpdate(update: ContractUpdate) {
    for (const change of [...update.breaking, ...update.rules]) {
        logWarning('dataContract.change', describeContractChange(change), {
            scriptId: change.scriptId,
            key: change.key,
            kind: change.kind,
            fromVersion: update.fromVersion,
            toVersion: update.toVersion,
        });
    }
}

export async function getUnseenContractUpdate(): Promise<ContractUpdate | null> {
    try {
        const rows = await dbTransaction('select changes from data_contract where id=1 and changes_seen = 0;');
        return rows?.[0]?.changes ? JSON.parse(rows[0].changes) : null;
    } catch {
        return null;
    }
}

export async function markContractUpdateSeen() {
    await dbTransaction('update data_contract set changes_seen = 1 where id=1;');
}

/**
 * Sessions on this device that were collected under the scripts an update
 * touches: drafts, and completed sessions not yet exported.
 */
export async function countSessionsAffectedBy(update: ContractUpdate): Promise<{ drafts: number; unexported: number }> {
    const scripts = updatedScripts(update);
    if (!scripts.length) return { drafts: 0, unexported: 0 };
    const rows = await dbTransaction(
        `select
            sum(case when json_extract(data, '$.completed_at') is null then 1 else 0 end) as drafts,
            sum(case when json_extract(data, '$.completed_at') is not null and exported is not 1 then 1 else 0 end) as unexported
         from sessions
         where json_valid(data)
           and json_extract(data, '$.canceled_at') is null
           and script_id in (${scripts.map(() => '?').join(',')});`,
        scripts,
    );
    return { drafts: rows?.[0]?.drafts || 0, unexported: rows?.[0]?.unexported || 0 };
}

/** Script titles by script id, for messages. */
export async function getScriptTitles(scriptIds: string[]): Promise<Record<string, string>> {
    if (!scriptIds.length) return {};
    try {
        const rows = await dbTransaction(
            `select script_id, json_extract(data, '$.title') as title from scripts where script_id in (${scriptIds.map(() => '?').join(',')});`,
            scriptIds,
        );
        return Object.fromEntries((rows || []).filter(r => r.title).map(r => [r.script_id, r.title]));
    } catch {
        return {};
    }
}

/**
 * Checks a session against the stored contract and reports what does not match.
 * Reports name the script, key, screen and kind of problem, never the value.
 * Returns the problems, or none when the device has no contract yet.
 */
export async function checkSessionOnDevice(
    session: { script_id?: string; data: any },
    { when, required }: { when: 'completed' | 'resumed'; required: boolean },
): Promise<ContractProblem[]> {
    const published = await getDataContract();
    if (!published) return [];

    const problems = checkSession(session, published.contract, { required });
    for (const p of problems) {
        logWarning('dataContract.session', `${p.scriptId} ${p.key || ''} on ${p.screenId || ''}: ${p.kind}`, {
            when,
            scriptId: p.scriptId,
            key: p.key,
            screenId: p.screenId,
            kind: p.kind,
            dataVersion: published.dataVersion,
        });
    }
    return problems;
}
