import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateDrugsScreen } from '../../src/utils/evaluate-drugs-screen';
import { evaluateFluidsScreen } from '../../src/utils/evaluate-fluids-screen';
import { findStaleTreatmentScreenIds, withoutStaleTreatmentEntries } from '../../src/utils/stale-treatment-answers';
import type { DrugsLibraryItem, Screen, ScreenEntry } from '../../src/types';

const input = (id: number, key: string, value: number): ScreenEntry => ({
    screen: { id, type: 'form' },
    values: [{ key, value }],
    screenIndex: id,
} as ScreenEntry);

const drugScreen = { id: 10, type: 'drugs', data: { metadata: { drugs: [{ key: 'standard' }, { key: 'small' }] } } } as Screen;
const fluidScreen = { id: 11, type: 'fluids', data: { metadata: { fluids: [{ key: 'fluid-standard' }, { key: 'fluid-small' }] } } } as Screen;
const screens = [drugScreen, fluidScreen];

function libraryItem(id: number, key: string, type: 'drug' | 'fluid', minWeight: number, maxWeight: number, dosage: number): DrugsLibraryItem {
    return {
        id, itemId: key, key, type, drug: key,
        minWeight, maxWeight, minAge: 0, maxAge: 10000, minGestation: 0, maxGestation: 100,
        dosage, dosageMultiplier: 1, hourlyFeed: 1, hourlyFeedDivider: 1,
        weightKey: 'weight', ageKey: 'age', gestationKey: 'gestation',
        diagnosisKey: '', condition: '', calculator_condition: '', validationType: 'default',
        drugUnit: type === 'drug' ? 'mg' : 'ml', administrationFrequency: '',
        routeOfAdministration: '', dosageText: '', managementText: '',
    } as DrugsLibraryItem;
}

const drugsLibrary = [
    libraryItem(1, 'standard', 'drug', 2500, 5000, 0.005),
    libraryItem(2, 'small', 'drug', 0, 2499, 0.004),
    libraryItem(3, 'fluid-standard', 'fluid', 2500, 5000, 0.0025),
    libraryItem(4, 'fluid-small', 'fluid', 0, 2499, 0.002),
];
const patientEntries = (weight: number) => [input(1, 'weight', weight), input(2, 'age', 1), input(3, 'gestation', 38)];
const evaluateCondition = () => true;

function answeredTreatments(weight: number): ScreenEntry[] {
    const entries = patientEntries(weight);
    const drug = evaluateDrugsScreen({ entries, drugsLibrary, screen: drugScreen, scriptType: 'dff_calculator', evaluateCondition }).data.metadata.drugs[0];
    const fluid = evaluateFluidsScreen({ entries, drugsLibrary, screen: fluidScreen, scriptType: 'dff_calculator', evaluateCondition }).data.metadata.fluids[0];
    return [
        { screen: drugScreen, screenIndex: 10, values: [{ key: drug.key, selected: true, data: drug, extraLabels: [{ title: 'Dosage', label: `${drug.dosage} ${drug.drugUnit}` }] }] } as ScreenEntry,
        { screen: fluidScreen, screenIndex: 11, values: [{ key: fluid.key, selected: true, data: fluid, extraLabels: [{ title: 'Hourly volume', label: `${fluid.hourlyDosage} ${fluid.drugUnit} every ${fluid.hourlyFeed} hours` }] }] } as ScreenEntry,
    ];
}

function staleFor(weight: number, cachedEntries: ScreenEntry[], entries = patientEntries(weight)) {
    return findStaleTreatmentScreenIds({ entries, cachedEntries, screens, drugsLibrary, scriptType: 'dff_calculator', evaluateCondition });
}

test('same-band weight correction invalidates both cached treatment answers', () => {
    const cached = answeredTreatments(3200);
    assert.equal(cached[0].values[0].data.dosage, 16);
    assert.equal(cached[1].values[0].data.hourlyDosage, 8);
    const stale = staleFor(2700, cached);
    assert.deepEqual([...stale].sort(), ['10', '11']);
    assert.equal(evaluateDrugsScreen({ entries: patientEntries(2700), drugsLibrary, screen: drugScreen, scriptType: 'dff_calculator', evaluateCondition }).data.metadata.drugs[0].dosage, 14);
    assert.equal(evaluateFluidsScreen({ entries: patientEntries(2700), drugsLibrary, screen: fluidScreen, scriptType: 'dff_calculator', evaluateCondition }).data.metadata.fluids[0].hourlyDosage, 7);
    assert.deepEqual(withoutStaleTreatmentEntries([...patientEntries(2700), ...cached], stale).map(e => e.screen.id), [1, 2, 3]);
});

test('cross-band correction invalidates an old item even when its card is absent', () => {
    const stale = staleFor(2300, answeredTreatments(3200));
    assert.deepEqual([...stale].sort(), ['10', '11']);
});

test('a corrected input still requires confirmation when rounding leaves the displayed amount equal', () => {
    const stale = staleFor(3199, answeredTreatments(3200));
    assert.deepEqual([...stale].sort(), ['10', '11']);
});

test('review edits invalidate treatment entries already in the active session', () => {
    const cached = answeredTreatments(3200);
    const active = [...patientEntries(2700), ...cached];
    const stale = staleFor(2700, cached, active);
    assert.deepEqual([...stale].sort(), ['10', '11']);
    assert.deepEqual(withoutStaleTreatmentEntries(active, stale).map(entry => entry.screen.id), [1, 2, 3]);
});

test('a newly confirmed answer takes priority over an older cached answer', () => {
    const cached = answeredTreatments(3200);
    const active = [...patientEntries(2700), ...answeredTreatments(2700)];
    assert.equal(staleFor(2700, cached, active).size, 0);
});

test('unchanged advice keeps treatment answers and unrelated entries', () => {
    const cached = answeredTreatments(3200);
    const current = [...patientEntries(3200), ...cached];
    const stale = staleFor(3200, cached, current);
    assert.equal(stale.size, 0);
    assert.equal(withoutStaleTreatmentEntries(current, stale), current);
});

test('changing only non-advice data does not discard a treatment decision', () => {
    const cached = answeredTreatments(3200);
    const current = [...patientEntries(3200), input(4, 'unrelated', 9), ...cached];
    assert.equal(staleFor(3200, cached, current).size, 0);
});
