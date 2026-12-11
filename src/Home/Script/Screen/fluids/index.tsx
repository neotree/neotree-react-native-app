import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { Alert } from 'react-native';

import { useScriptContext } from '@/src/contexts/script';
import { Box, Br, Card, Dropdown, Modal, Text, TextInput, Radio } from '../../../../components';
import * as types from '../../../../types';

type TypeFluidsProps = types.ScreenTypeProps & {
    
};

export function TypeFluids({ entry }: TypeFluidsProps) {
    const {
        activeScreen,
        setEntryValues
    } = useScriptContext();

    const { 
            reasons,
            printable,
            fluids,
    } = useMemo(() => {
        const reasons: { value: string; label: string; enterValueManually: boolean; enterValueManuallyLabel?: string; }[] = (activeScreen?.data?.reasons || []).map((item: any) => ({
            value: item.key,
            label: item.value,
            enterValueManually: !!item.enterValueManually,
            enterValueManuallyLabel: item.enterValueManuallyLabel,
        }));

        return {
            reasons,
            metadata: activeScreen?.data?.metadata,
            printable: activeScreen?.data?.printable !== false,
            fluids: (activeScreen?.data?.metadata?.fluids || []) as types.DrugsLibraryItem[],
        };
    }, [activeScreen]);

    const [values, setValues] = useState<types.ScreenEntryValue[]>(entry?.values || []);
    // Keep local values in step with the saved entry, but never reset them when the entry
    // disappears. Clearing one answer makes the screen incomplete, which removes the entry;
    // resetting to [] there would wipe every other answer on the screen. The component is
    // keyed by screen id, so a different screen always starts from its own entry.
    useEffect(() => {
        if (entry) setValues(entry.values || []);
    }, [entry]);
    const [currentDrug, setCurrentDrug] = useState<null | { 
        key: string; 
        other?: boolean;
        comment: { key?: string, label: string, }; 
    }>(null);

    const onSelect = useCallback((fluid: types.DrugsLibraryItem, isSelected: boolean) => {
        let _values: typeof values = []; 
        setValues(prev => {
            _values = [
                ...prev.filter(v => v.key !== fluid.key),
                {
                    value: fluid.key,
                    valueText: `${fluid.drug}`,
                    label: fluid.drug,
                    key: fluid.key,
                    dataType: 'fluid',
                    exclusive: false,
                    confidential: false,
                    exportType: 'fluid',
                    data: fluid,
                    printable: printable && isSelected,
                    selected: isSelected,
                    extraLabels: [
                        {
                            title: 'Hourly volume',
                            label: `${fluid.hourlyDosage} ${fluid.drugUnit} every ${fluid.hourlyFeed} hours`,
                        },
                        {
                            title: 'Administration frequency',
                            label: fluid.administrationFrequency,
                        },
                        {
                            title: 'Route of Administration',
                            label: fluid.routeOfAdministration,
                        },
                        {
                            title: 'Dosage text',
                            label: fluid.dosageText,
                            printTitle: false,
                        },
                        {
                            label: fluid.managementText,
                        },
                    ],
                },
            ];

            _values = _values.sort((a, b) => {
                const aPos = fluids.map(f => f.key).indexOf(a.key!);
                const bPos = fluids.map(f => f.key).indexOf(b.key!);
                return aPos - bPos;
            });

            return _values;
        });
        setTimeout(() => {
            const completed = fluids.length === _values.length;
            setEntryValues(completed ? _values : undefined);
        }, 0);
    }, [fluids, setEntryValues]);

    const clearSelection = useCallback((fluid: types.DrugsLibraryItem) => {
        let _values: typeof values = [];
        setValues(prev => {
            _values = prev.filter(v => v.key !== fluid.key);
            return _values;
        });
        setCurrentDrug(prev => prev?.key === fluid.key ? null : prev);
        setTimeout(() => {
            const completed = fluids.length === _values.length;
            setEntryValues(completed ? _values : undefined);
        }, 0);
    }, [fluids, setEntryValues]);

    const selectedReason = reasons.find(o => o.value === currentDrug?.comment?.key);
    const enterValueManually = !!selectedReason?.enterValueManually;
    const manualEntryLabel = `${selectedReason?.enterValueManuallyLabel || ''}`.trim() || 'Other';

    const closeModal = useCallback(() => {
        if (enterValueManually && !`${currentDrug?.comment?.label || ''}`.trim()) {
            Alert.alert('Value required', `Enter a value for "${manualEntryLabel}" before closing.`);
            return;
        }

        let _values: typeof values = []; 
        setValues(prev => {
            const comments = currentDrug?.comment?.label ? [currentDrug?.comment] : undefined;
            _values = prev
                .map(v => {
                    if (v.key !== currentDrug?.key) return v;
                    return { ...v, comments, };
                })
                .filter(v => v.selected ? true : !!v.comments?.length);
            return _values;
        });
        setCurrentDrug(null);
        setTimeout(() => {
            const completed = fluids.length === _values.length;
            setEntryValues(completed ? _values : undefined);
        }, 0);
    }, [currentDrug, enterValueManually, fluids, manualEntryLabel, setValues, setEntryValues]);

    return (
        <Box>
            <Modal
                open={!!currentDrug}
                title={<Text>Reason for not agreeing</Text>}
                onClose={closeModal}
                onRequestClose={closeModal}
                actions={[
                    {
                        label: 'Close',
                        onPress: () => closeModal(),
                    },
                ]}
            >
                <Box>
                    <Dropdown
                        disabled={!reasons.length}
                        label=""
                        title=""
                        searchable={false}
                        value={currentDrug?.comment?.key}
                        options={reasons}
                        onChange={(_, o) => {
                            const requiresManualEntry = !!(o as typeof reasons[number])?.enterValueManually;
                            setCurrentDrug(prev => ({ 
                                ...prev!, 
                                other: undefined,
                                comment: { key: `${o.value}`, label: requiresManualEntry ? '' : `${o.label}`, }, 
                            }));
                        }}
                    />

                    <Box mt="l">
                        {enterValueManually ? (
                            <>
                                <Box mt="l">
                                    <TextInput
                                        multiline
                                        label={`${manualEntryLabel} *`}
                                        value={currentDrug?.comment?.label || ''}
                                        numberOfLines={3}
                                        onChangeText={v => setCurrentDrug(prev => ({ ...prev!, comment: { ...prev?.comment, label: v, }, }))}
                                        errors={!`${currentDrug?.comment?.label || ''}`.trim() ? ['This field is required'] : []}
                                    />
                                </Box>
                            </>
                        ) : (
                            <>
                                {!!currentDrug?.other ? (
                                    <Box mt="l">
                                        <TextInput
                                            multiline
                                            label="Other (Optional)"
                                            value={currentDrug.comment?.label || ''}
                                            numberOfLines={3}
                                            onChangeText={v => setCurrentDrug(prev => ({ ...prev!, comment: { label: v, }, }))}
                                        />
                                    </Box>
                                ) : (
                                    <Radio
                                        label="Other"
                                        checked={currentDrug?.other}
                                        onChange={() => {
                                            setCurrentDrug(prev => ({ ...prev!, reason: '', other: true, }));
                                        }}
                                        disabled={false}
                                    />
                                )}
                            </>
                        )}
                    </Box>
                </Box>
            </Modal>

            {fluids.map(d => {
                const val = values.filter(v => v.key === d.key)[0];
                const isSelected = val?.selected === true;
                const isNotSelected = val?.selected === false;
                const comments = val?.comments || [];

                return (
                    <React.Fragment key={d.key}>
                        <Card>
                            <Text
                                variant="title3"
                            >{d.drug}</Text>

                            <Text
                                color="textSecondary"
                                mt="s"
                            >Volume: {`${d.hourlyDosage} ${d.drugUnit}${d.hourlyFeed ? ` every ${d.hourlyFeed} hours` : ''}`}</Text>

                            <Text
                                color="textSecondary"
                                mt="s"
                            >Administration frequency: {d.administrationFrequency}</Text>

                            <Text
                                color="textSecondary"
                                mt="s"
                            >Route of Administration: {d.routeOfAdministration}</Text>

                            <Text
                                color="textSecondary"
                                mt="s"
                            >{d.managementText}</Text>

                            <Text
                                color="textSecondary"
                                mt="s"
                            >{d.dosageText}</Text>

                            <Box mt="l">
                                <Text variant="title3">Do you agree with this fluid or feed advice?</Text>
    
                                <Br spacing='s'/>
    
                                <Box flexDirection="row" justifyContent="flex-end">
                                    <Box>
                                        <Radio
                                            label="Yes"
                                            checked={isSelected}
                                            onChange={() => onSelect(d, true)}
                                            onDeselect={() => clearSelection(d)}
                                            disabled={false}
                                        />
                                    </Box>
    
                                    <Box paddingLeft="xl">
                                        <Radio
                                            label="No"
                                            checked={isNotSelected}
                                            onChange={() => {
                                                onSelect(d, false);
                                                setCurrentDrug({ 
                                                    key: d.key, 
                                                    other: !reasons.length,
                                                    comment: comments[0] || { label: '', }, 
                                                });
                                            }}
                                            onDeselect={() => clearSelection(d)}
                                            disabled={false}
                                        />
                                    </Box>
                                </Box>

                                {!!comments.length && (
                                    <Box mt="s" alignItems="flex-end">
                                        <Text
                                            color="error"
                                        >{comments[0].label}</Text>
                                    </Box>
                                )}
                            </Box>
                        </Card>

                        <Br spacing="l" />
                    </React.Fragment>
                );
            })}
        </Box>
    );
}
