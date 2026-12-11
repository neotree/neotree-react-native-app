import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateDrugsScreen } from '../../src/utils/evaluate-drugs-screen';
import { evaluateFluidsScreen } from '../../src/utils/evaluate-fluids-screen';
import type { DrugsLibraryItem, Screen, ScreenEntry } from '../../src/types';

type Kind = 'drug' | 'fluid';

const entry = (key: string, value: unknown, calculateValue?: unknown): ScreenEntry => ({
    screen: { id: key, type: 'form' },
    values: [{ key, value, ...(calculateValue === undefined ? {} : { calculateValue }) }],
} as ScreenEntry);

const patient = (weight: unknown, age: unknown = 1, gestation: unknown = 38) => [
    entry('weight', weight), entry('age', age), entry('gestation', gestation),
];

function item(kind: Kind, key: string, overrides: Partial<DrugsLibraryItem> = {}): DrugsLibraryItem {
    return {
        id: kind === 'drug' ? 1 : 2,
        itemId: key,
        type: kind,
        key,
        drug: key,
        minWeight: 2500,
        maxWeight: 5000,
        minAge: 0,
        maxAge: 100,
        minGestation: 0,
        maxGestation: 50,
        dosage: kind === 'drug' ? 0.005 : 0.0025,
        dosageMultiplier: 1,
        hourlyFeed: 1,
        hourlyFeedDivider: 1,
        weightKey: 'weight',
        ageKey: 'age',
        gestationKey: 'gestation',
        diagnosisKey: '',
        condition: '',
        calculator_condition: '',
        validationType: 'default',
        drugUnit: kind === 'drug' ? 'mg' : 'ml',
        administrationFrequency: '',
        routeOfAdministration: '',
        dosageText: '',
        managementText: '',
        ...overrides,
    } as DrugsLibraryItem;
}

function advice(kind: Kind, entries: ScreenEntry[], library: DrugsLibraryItem[], options: {
    scriptType?: string;
    evaluateCondition?: (condition: string) => boolean;
} = {}): DrugsLibraryItem[] {
    const keys = library.filter(i => i.type === kind).map(i => ({ key: i.key }));
    const screen = {
        id: kind,
        type: kind === 'drug' ? 'drugs' : 'fluids',
        data: { metadata: kind === 'drug' ? { drugs: keys } : { fluids: keys } },
    } as Screen;
    const params = {
        entries,
        drugsLibrary: library,
        screen,
        scriptType: options.scriptType ?? 'dff_calculator',
        evaluateCondition: options.evaluateCondition ?? (() => true),
    };
    return kind === 'drug'
        ? evaluateDrugsScreen(params).data.metadata.drugs
        : evaluateFluidsScreen(params).data.metadata.fluids;
}

test('drugs and fluids select the correct inclusive weight band and recalculate amounts', () => {
    const library = [
        item('drug', 'standard'), item('drug', 'small', { id: 3, minWeight: 0, maxWeight: 2499, dosage: 0.004 }),
        item('fluid', 'fluid-standard'), item('fluid', 'fluid-small', { id: 4, minWeight: 0, maxWeight: 2499, dosage: 0.002 }),
    ];
    const expected = [
        { weight: 3200, drug: ['standard', 16], fluid: ['fluid-standard', 8] },
        { weight: 2700, drug: ['standard', 14], fluid: ['fluid-standard', 7] },
        { weight: 2500, drug: ['standard', 13], fluid: ['fluid-standard', 6] },
        { weight: 2499, drug: ['small', 10], fluid: ['fluid-small', 5] },
        { weight: 2300, drug: ['small', 9], fluid: ['fluid-small', 5] },
    ] as const;
    for (const { weight, drug, fluid } of expected) {
        const drugs = advice('drug', patient(weight), library);
        const fluids = advice('fluid', patient(weight), library);
        assert.deepEqual(drugs.map(i => [i.key, i.dosage]), [drug], `drug at ${weight} g`);
        assert.deepEqual(fluids.map(i => [i.key, i.hourlyDosage]), [fluid], `fluid at ${weight} g`);
    }
});

test('drug rounding, multipliers, and fluid hourly division use the calculated dose', () => {
    assert.equal(advice('drug', patient(3200), [item('drug', 'tiny', { dosage: 0.0002 })])[0].dosage, 0.64);
    assert.equal(advice('drug', patient(3200), [item('drug', 'scaled', { dosageMultiplier: 2 })])[0].dosage, 32);
    const fluid = advice('fluid', patient(3200), [item('fluid', 'divided', {
        dosage: 0.005, hourlyFeed: 2, hourlyFeedDivider: 2.5,
    })])[0];
    assert.equal(fluid.dosage, 16);
    assert.equal(fluid.hourlyDosage, 6);
    assert.equal(fluid.hourlyFeed, 2);
});

test('calculated input values and multiple weight keys determine the dose', () => {
    const entries = [entry('weight', 3200, 2700), entry('otherWeight', 2300), entry('age', 1), entry('gestation', 38)];
    const library = [item('drug', 'one', { weightKey: 'weight' }), item('fluid', 'one-fluid', { weightKey: 'weight' })];
    assert.equal(advice('drug', entries, library)[0].dosage, 14);
    assert.equal(advice('fluid', entries, library)[0].hourlyDosage, 7);

    const withTwoWeights = [item('drug', 'two', { weightKey: 'weight, otherWeight' })];
    assert.equal(advice('drug', [entry('weight', 2700), entry('otherWeight', 3200), entry('age', 1), entry('gestation', 38)], withTwoWeights)[0].dosage, 16);
});

test('missing or invalid clinical inputs do not produce weight-based advice', () => {
    const library = [item('drug', 'small', { minWeight: 0, maxWeight: 2499 }), item('fluid', 'small-fluid', { minWeight: 0, maxWeight: 2499 })];
    for (const weight of ['', '   ', null, undefined, 'not-a-number', 'Infinity', 0]) {
        for (const kind of ['drug', 'fluid'] as const) {
            assert.deepEqual(advice(kind, patient(weight), library), [], `${kind} for ${String(weight)}`);
        }
    }
    for (const kind of ['drug', 'fluid'] as const) {
        assert.deepEqual(advice(kind, [entry('weight', 3200), entry('age', 1)], [item(kind, kind)]), [], `${kind} without gestation`);
        assert.deepEqual(advice(kind, [entry('weight', 3200), entry('gestation', 38)], [item(kind, kind)]), [], `${kind} without age`);
        assert.deepEqual(advice(kind, patient(3200, ' ', 38), [item(kind, kind)]), [], `${kind} with blank age`);
        assert.deepEqual(advice(kind, patient(3200, 1, ' '), [item(kind, kind)]), [], `${kind} with blank gestation`);
        assert.deepEqual(advice(kind, [entry('weight', 3200, 0), entry('age', 1), entry('gestation', 38)], [item(kind, kind)]), [], `${kind} with zero calculated weight`);
    }
});

test('age and gestation range boundaries are inclusive', () => {
    const library = [item('drug', 'bounded', { minAge: 2, maxAge: 4, minGestation: 30, maxGestation: 40 })];
    assert.equal(advice('drug', patient(3200, 2, 30), library).length, 1);
    assert.equal(advice('drug', patient(3200, 4, 40), library).length, 1);
    assert.equal(advice('drug', patient(3200, 1, 30), library).length, 0);
    assert.equal(advice('drug', patient(3200, 2, 41), library).length, 0);
});

test('calculator conditions gate items and are evaluated once per shared expression', () => {
    const library = [
        item('drug', 'first', { calculator_condition: '$age > 0' }),
        item('drug', 'second', { id: 3, calculator_condition: '$age > 0' }),
        item('fluid', 'fluid', { calculator_condition: '$age > 0' }),
    ];
    const calls: string[] = [];
    const evaluateCondition = (condition: string) => { calls.push(condition); return true; };
    assert.deepEqual(advice('drug', patient(3200), library, { evaluateCondition }).map(i => i.key), ['first', 'second']);
    assert.deepEqual(calls, ['$age > 0']);
    assert.equal(advice('fluid', patient(3200), library, { evaluateCondition: () => false }).length, 0);
});

test('normal scripts require a matching diagnosis for drug bands; condition-validated items use fixed doses', () => {
    const diagnosis = { screen: { id: 'diagnosis', type: 'diagnosis' }, values: [{ key: 'diagnosis', diagnosis: { key: 'sepsis' } }] } as ScreenEntry;
    const drug = item('drug', 'diagnosed', { diagnosisKey: 'SEPSIS' });
    assert.equal(advice('drug', patient(3200), [drug], { scriptType: 'admission' }).length, 0);
    assert.equal(advice('drug', [...patient(3200), diagnosis], [drug], { scriptType: 'admission' })[0].dosage, 16);

    const fixedDrug = item('drug', 'fixed-drug', { validationType: 'condition', condition: '$diagnosis = sepsis', dosage: 1.234, dosageMultiplier: 2 });
    const fixedFluid = item('fluid', 'fixed-fluid', { validationType: 'condition', condition: '$diagnosis = sepsis', dosage: 3, hourlyFeedDivider: 2 });
    assert.equal(advice('drug', [], [fixedDrug], { scriptType: 'admission', evaluateCondition: () => true }).length, 0);
    assert.equal(advice('drug', [diagnosis], [fixedDrug], { scriptType: 'admission', evaluateCondition: () => true })[0].dosage, 2.47);
    const fluid = advice('fluid', [diagnosis], [fixedFluid], { scriptType: 'admission', evaluateCondition: () => true })[0];
    assert.equal(fluid.dosage, 3);
    assert.equal(fluid.hourlyDosage, 2);
});
