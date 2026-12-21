/**
 * Checks that sessions stored by an earlier app version can still be read and
 * exported by this one. Nothing is changed: failures are only counted.
 */
import { buildExportableSession } from './exportableSession';

export type StoredSessionsCheck = {
    checked: number;
    /** Sessions whose stored data is not valid JSON. */
    unreadable: number[];
    /** Completed sessions the export can no longer be built for. */
    unexportable: number[];
};

export function checkStoredSessions(
    rows: { id: number; data: string | null }[],
    opts: { application: any; appVersion: string; appEnv: string },
): StoredSessionsCheck {
    const result: StoredSessionsCheck = { checked: 0, unreadable: [], unexportable: [] };

    for (const row of rows) {
        result.checked++;
        let data: any;
        try {
            data = JSON.parse(row.data || '');
            if (!data || typeof data !== 'object') throw new Error('not an object');
        } catch {
            result.unreadable.push(row.id);
            continue;
        }

        if (!data.completed_at || data.canceled_at) continue;
        try {
            buildExportableSession({ ...row, data }, opts);
        } catch {
            result.unexportable.push(row.id);
        }
    }

    return result;
}
