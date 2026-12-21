/**
 * Runs once on the first start of each new app version: checks that the
 * sessions already on the device can still be read and exported.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { APP_ENV, APP_VERSION } from '@/src/constants';
import { ASYNC_STORAGE_KEYS } from '@/src/constants/async-storage';
import { logError } from '@/src/utils/logError';
import { dbTransaction } from './db';
import { getApplication } from './queries';
import { countPendingExports } from './exportSessions';
import { checkStoredSessions, type StoredSessionsCheck } from './storedSessionsCheck';

const PAGE_SIZE = 200;
// Enough ids to find the rows; the count says how many there are.
const MAX_IDS_REPORTED = 20;

export async function checkStoredSessionsAfterUpdate(): Promise<StoredSessionsCheck | null> {
    const checkedVersion = await AsyncStorage.getItem(ASYNC_STORAGE_KEYS.SESSIONS_CHECKED_APP_VERSION);
    if (checkedVersion === APP_VERSION) return null;

    // No application row means a fresh install: nothing stored to check.
    const application = await getApplication();
    if (!application) {
        await AsyncStorage.setItem(ASYNC_STORAGE_KEYS.SESSIONS_CHECKED_APP_VERSION, APP_VERSION);
        return null;
    }

    const opts = { application, appVersion: APP_VERSION, appEnv: APP_ENV };
    const total: StoredSessionsCheck = { checked: 0, unreadable: [], unexportable: [] };

    // In pages, so a device with many sessions never holds them all at once.
    let lastId = 0;
    for (;;) {
        const rows = await dbTransaction('select id, data from sessions where id > ? order by id limit ?;', [lastId, PAGE_SIZE]);
        if (!rows?.length) break;
        const page = checkStoredSessions(rows, opts);
        total.checked += page.checked;
        total.unreadable.push(...page.unreadable);
        total.unexportable.push(...page.unexportable);
        lastId = rows[rows.length - 1].id;
    }

    const versions = { fromVersion: checkedVersion, toVersion: APP_VERSION, checked: total.checked };
    if (total.unreadable.length) {
        logError('sessions.afterAppUpdate', 'stored sessions can no longer be read', {
            ...versions,
            count: total.unreadable.length,
            sessionIds: total.unreadable.slice(0, MAX_IDS_REPORTED),
        });
    }
    if (total.unexportable.length) {
        logError('sessions.afterAppUpdate', 'stored sessions can no longer be exported', {
            ...versions,
            count: total.unexportable.length,
            sessionIds: total.unexportable.slice(0, MAX_IDS_REPORTED),
        });
    }

    // The export sweep's own query must still run against the upgraded schema
    // (countPendingExports reports its own failure).
    await countPendingExports();

    await AsyncStorage.setItem(ASYNC_STORAGE_KEYS.SESSIONS_CHECKED_APP_VERSION, APP_VERSION);
    return total;
}
