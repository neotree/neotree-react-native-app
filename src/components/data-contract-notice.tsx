import { useCallback, useEffect, useState } from 'react';
import { Alert, TouchableOpacity } from 'react-native';

import { Box, Text } from '@/src/components';
import { useAppContext } from '@/src/AppContext';
import { describeContractChange, updatedScripts, type ContractUpdate } from '@/src/data/dataContract';
import {
    countSessionsAffectedBy,
    getScriptTitles,
    getUnseenContractUpdate,
    markContractUpdateSeen,
} from '@/src/data/dataContractStore';

const MAX_LINES = 10;

/**
 * Shown after a sync brings script changes that affect data already collected:
 * breaking changes (removed scripts, keys or options, changed types) and rule
 * changes (required, limits, conditions). Never blocks the health worker.
 */
export function DataContractNotice() {
    const { application } = useAppContext() || {};
    const [update, setUpdate] = useState<ContractUpdate | null>(null);
    const [sessions, setSessions] = useState({ drafts: 0, unexported: 0 });
    const [titles, setTitles] = useState<Record<string, string>>({});

    // Re-read after every sync: each one sets a new application.
    const init = useCallback(async () => {
        try {
            const update = await getUnseenContractUpdate();
            setUpdate(update);
            if (!update) return;
            setSessions(await countSessionsAffectedBy(update));
            setTitles(await getScriptTitles(updatedScripts(update)));
        } catch {
            // The notice is advisory; never break the screen over it.
        }
    }, []);

    useEffect(() => { init(); }, [init, application]);

    const dismiss = useCallback(() => {
        setUpdate(null);
        markContractUpdateSeen().catch(() => {});
    }, []);

    const showDetails = useCallback(() => {
        if (!update) return;
        const changes = [...update.breaking, ...update.rules];
        const lines = changes.slice(0, MAX_LINES).map(c => describeContractChange(c, titles[c.scriptId]));
        if (changes.length > MAX_LINES) lines.push(`• …and ${changes.length - MAX_LINES} more`);

        const onDevice = [
            sessions.drafts ? `${sessions.drafts} unfinished session${sessions.drafts === 1 ? '' : 's'}` : '',
            sessions.unexported ? `${sessions.unexported} session${sessions.unexported === 1 ? '' : 's'} not yet exported` : '',
        ].filter(Boolean).join(' and ');

        Alert.alert(
            'Scripts have changed',
            [
                ...(update.breaking.length ? ['Data already collected may no longer match:'] : []),
                ...lines,
                ...(onDevice ? ['', `This device has ${onDevice} collected before these changes. They are kept and exported as collected; check unfinished sessions when you reopen them.`] : []),
            ].join('\n'),
            [
                { text: 'Close', style: 'cancel' },
                { text: 'Dismiss', onPress: dismiss },
            ],
        );
    }, [update, sessions, titles, dismiss]);

    if (!update) return null;

    const count = update.breaking.length + update.rules.length;

    return (
        <Box
            bg="warning"
            columnGap="l"
            flexDirection="row"
            justifyContent="center"
            alignItems="center"
            style={{ padding: 2, }}
        >
            <TouchableOpacity onPress={showDetails}>
                <Text variant="caption" color="warningContrastText">
                    {`Scripts changed: ${count} change${count === 1 ? '' : 's'} to data collection. Tap to see.`}
                </Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={dismiss}>
                <Text
                    variant="caption"
                    color="warningContrastText"
                    textTransform="uppercase"
                    fontWeight="bold"
                >
                    Dismiss
                </Text>
            </TouchableOpacity>
        </Box>
    );
}
