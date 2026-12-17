import React from 'react';
import { Alert, TouchableOpacity, View, FlatList } from 'react-native';

import { useScriptContext } from '@/src/contexts/script';
import { Box, Text, Modal, Card, Br, TextInput, CONTENT_STYLES } from '../../../../components';
import * as types from '../../../../types';
import { getSelectionConflictMessage, getSelectionConflicts } from '@/src/utils/selection-rules';
import { validateCustomFieldInput } from '@/src/utils/script-fields-and-items';

type SelectProblemsProps = types.ProblemSectionProps & {
    
};

export function SelectProblems({ 
    hcwProblems, 
    searchVal, 
    problems,
    acceptedProblems,
    rejectedProblems,
    getDefaultProblem, 
    setHcwProblems, 
    setProblems, 
}: SelectProblemsProps) {
    const {activeScreen,problems:allProblems,getFieldPreferences } = useScriptContext();

    const metadata = activeScreen?.data?.metadata;

    const [customValue, setCustomValue] = React.useState('');
    const [customValueModal, setCustomValueModal] = React.useState<null | { 
        min?: number;
        max?: number;
        onClose: (opts: { customValue: any; }) => void; 
    }>(null);
    const closeCustomValueModal = () => {
        if (customValueModal?.onClose) customValueModal.onClose({ customValue });
        setCustomValueModal(null);
        setCustomValue('');
    };
    const getCustomValueErrors = React.useCallback((value = customValue) => {
        return validateCustomFieldInput(value, {
            required: false,
            min: customValueModal?.min,
            max: customValueModal?.max,
        });
    }, [customValueModal, customValue]);

    const items: any[] = metadata.items.map((item: any) => {
        const d = allProblems.map(d => d.data).find(d => (d.key === item?.id) || (d.name === item?.id));

        let sevOrder = d?.severity_order || (d?.severity_order === 0) ? Number(d.severity_order) : null;
        if (isNaN(Number(sevOrder))) sevOrder = null;

        let itemSevOrder = item.severity_order || (item.severity_order === 0) ? Number(item.severity_order) : null;
        if (isNaN(Number(itemSevOrder))) itemSevOrder = null;

        return {
            ...item,
            key: item.key || item.id,
            severity_order: itemSevOrder,
            ...(!d ? null : {
                text1: d.text1,
                image1: d.image1,
                text2: d.text2,
                image2: d.image2,
                text3: d.text3,
                image3: d.image3,
                symptoms: d.symptoms || [],
                severity_order: itemSevOrder || sevOrder,
            }),
        };
    }).filter((p: types.Problem) => {
        const isAccpetedAndSuggested = acceptedProblems.find(ap => (ap.key === p.key) && ap?.suggested);
        const isRejectedAndSuggested = rejectedProblems.find(ap => (ap.key === p.key) && ap?.suggested);
        return !(isAccpetedAndSuggested || isRejectedAndSuggested);
    });


    const exclusiveIsSelected = items
        .filter(item => item.exclusive)
        .filter(item => hcwProblems.map(d => d.name).includes(item.label))[0];

    return (
        <>
            <Box>
                <FlatList 
                    data={items}
                    keyExtractor={(item, index) => `${item.key}${index}`}
                    ListHeaderComponent={(
                        <>
                            {!!activeScreen?.data?.instructions && (
                                <>
                                    <Box>
                                        <Text color="primary">Instructions</Text>
                                        <Text 
                                            variant="caption"
                                            style={getFieldPreferences('instructions')?.style}
                                        >{activeScreen?.data?.instructions}</Text>
                                    </Box>
                                </>
                            )}

                            <Br spacing="xl" />
                        </>
                    )}
                    centerContent
                    contentContainerStyle={{
                        ...CONTENT_STYLES,
                        marginLeft: 'auto',
                        marginRight: 'auto',
                        paddingBottom: 200,
                    }}
                    renderItem={({ item }) => {
                        const hide = searchVal ? !`${item.label}`.match(new RegExp(searchVal, 'gi')) : false;
                    
                        const isExclusive = item.exclusive;
                        const problem = hcwProblems.filter(d => d.name === item.label)[0];
                        const isSelected = !!problem;
                        const disabled = exclusiveIsSelected && !isExclusive;

                        const setValue = (val?: Partial<types.Diagnosis>) => {
                            setHcwProblems([
                                ...hcwProblems.filter(d => !isExclusive ? true : !items.map(item => item.label).includes(d.name))
                                .map(item => item?.key !== problem?.key ? item : {
                                    ...item,
                                    ...val,
                                }), 
                                ...(isSelected ? [] : [{
                                    ...getDefaultProblem({
                                        key: item.key,
                                        name: item.label,
                                        how_agree: 'Yes',
                                        priority: null, // hcwProblems.length,
                                        text1: item.text1,
                                        image1: item.image1,
                                        text2: item.text2,
                                        image2: item.image2,
                                        text3: item.text3,
                                        image3: item.image3,
                                        suggested: false,
                                        isHcwProblem: true,
                                        severity_order: item.severity_order,
                                        ...val,
                                    }),
                                }]),
                            ]);
                        };

                        return (
                            <View
                                style={hide ? { display: 'none' } : {}}
                            >
                                <TouchableOpacity                                
                                    onPress={() => {
                                        if (exclusiveIsSelected && !isExclusive) return;
                                        if (isSelected) {
                                            const matchKey = item.key || item.id || item.label;
                                            const matchName = item.label || item.id || item.key;
                                            setHcwProblems(hcwProblems.filter(d => d.key !== matchKey && d.name !== matchName));
                                            setProblems(problems.filter(d => d.key !== matchKey && d.name !== matchName));
                                        } else {
                                            const selectedValues = items
                                                .filter(i => hcwProblems.some(d => d.name === i.label))
                                                .map(i => i.key || i.id || i.label);

                                            const conflicts = getSelectionConflicts({
                                                items,
                                                selectedValues: [...selectedValues, item.key || item.id || item.label],
                                            });

                                            if (conflicts.length) {
                                                Alert.alert('Selection not allowed', getSelectionConflictMessage(conflicts));
                                                return;
                                            }

                                            if (item.enterValueManually) {
                                                setCustomValueModal({ 
                                                    onClose: setValue,
                                                    min: item.min ? Number(item.min) : undefined,
                                                    max: item.max ? Number(item.max) : undefined, 
                                                });
                                            } else {
                                                setValue();
                                            }
                                        }
                                    }}
                                >  
                                    <Card
                                        backgroundColor={(() => {
                                            if (isSelected) return 'primary';
                                            if (disabled) return 'disabledBackground';
                                            return;
                                        })()}
                                    >
                                        <Text
                                            variant="title3"
                                            color={(() => {
                                                if (isSelected) return 'primaryContrastText';
                                                if (disabled) return 'textDisabled';
                                                return;
                                            })()}
                                        >{item.label}</Text>

                                        {!!(problem && problem.customValue) && (
                                            <Text
                                                variant="caption"
                                                color={(() => {
                                                    if (isSelected) return 'primaryContrastText';
                                                    if (disabled) return 'textDisabled';
                                                    return;
                                                })()}
                                            >{problem.customValue}</Text>
                                        )}
                                    </Card>
                                </TouchableOpacity>

                                {problem && problem.customValue && (
                                    <TouchableOpacity 
                                        onPress={() => {
                                            setCustomValue(problem.customValue);
                                            setCustomValueModal({ 
                                                onClose: setValue,
                                                min: item.min ? Number(item.min) : undefined,
                                                max: item.max ? Number(item.max) : undefined,  
                                            });
                                        }}
                                    >
                                        <Text variant="caption">Edit value</Text>
                                    </TouchableOpacity>
                                )}

                                <Br spacing="m" />
                            </View>
                        );
                    }}
                />
            </Box>

            <Modal
                open={!!customValueModal}
                onClose={closeCustomValueModal}
                actions={[
                    {
                        label: 'Cancel',
                        onPress: () => closeCustomValueModal(),
                    },
                    {
                        label: 'Save',
                        onPress: () => closeCustomValueModal(),
                        disabled: !!getCustomValueErrors()?.length,
                    },
                ]}
            >
                <Box>
                    <TextInput
                        value={customValue}
                        onChangeText={val => setCustomValue(val)}
                        placeholder="Custom value"
                        errors={getCustomValueErrors()}
                        maxLength={customValueModal?.max}
                    />
                    {!!customValueModal?.max && <Text variant="caption" color="textSecondary">{`max characters: ${customValueModal.max}`}</Text>}
                </Box>
            </Modal>
        </>
    );
}
