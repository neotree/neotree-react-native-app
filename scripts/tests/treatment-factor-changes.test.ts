import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findTreatmentRevalidation, isScreenConditionMet } from '../../src/utils/stale-treatment-answers';
import { evaluateDrugsScreen } from '../../src/utils/evaluate-drugs-screen';
import { evaluateFluidsScreen } from '../../src/utils/evaluate-fluids-screen';
import { evaluateExpression } from '../../src/utils/safe-eval';
import type { DrugsLibraryItem, Screen, ScreenEntry } from '../../src/types';

/**
 * Rules shaped like the real ones: a per-kg drug whose rate changes at 2500 g and at
 * 7 days, a drug gated by gestation, a drug that uses the larger of birth and admission
 * weight, a fixed-dose drug chosen by a condition, and a fluid chosen by a feeding answer.
 */
const drugScreen = { id: 10, type: 'drugs', data: { metadata: { drugs: [
    { key: 'GentNBW' }, { key: 'GentLBW' }, { key: 'GentNBWWk2' }, { key: 'Caf' }, { key: 'Single' }, { key: 'NVP' },
] } } } as unknown as Screen;
const fluidScreen = { id: 11, type: 'fluids', data: { metadata: { fluids: [{ key: 'EBM' }, { key: 'Dex' }] } } } as unknown as Screen;
const screens = [drugScreen, fluidScreen];

type Rule = Partial<DrugsLibraryItem> & { key: string; type: 'drug' | 'fluid'; dosage: number };
const rule = (r: Rule): DrugsLibraryItem => ({
    id: 1, itemId: r.key, drug: r.key, minWeight: 0, maxWeight: 9999, minAge: 0, maxAge: 9999,
    minGestation: 0, maxGestation: 100, dosageMultiplier: 0.001, hourlyFeed: 1, hourlyFeedDivider: 1,
    weightKey: 'BirthWeight', ageKey: 'Age', gestationKey: 'Gestation', diagnosisKey: '', condition: '',
    calculator_condition: '', validationType: 'default', drugUnit: 'mg', administrationFrequency: 'daily',
    routeOfAdministration: '', dosageText: '', managementText: '', ...r,
} as DrugsLibraryItem);

const library = [
    rule({ key: 'GentNBW', type: 'drug', dosage: 5, minWeight: 2500, maxAge: 167, diagnosisKey: 'NSep' }),
    rule({ key: 'GentLBW', type: 'drug', dosage: 3, maxWeight: 2499, maxAge: 167, diagnosisKey: 'NSep' }),
    rule({ key: 'GentNBWWk2', type: 'drug', dosage: 7.5, minWeight: 2500, minAge: 168, diagnosisKey: 'NSep' }),
    rule({ key: 'Caf', type: 'drug', dosage: 20, maxGestation: 34, diagnosisKey: 'Apn' }),
    rule({ key: 'Single', type: 'drug', dosage: 50000, diagnosisKey: 'SP', weightKey: 'BirthWeight,AdmissionWeight' }),
    rule({ key: 'NVP', type: 'drug', dosage: 1.5, dosageMultiplier: 1, validationType: 'condition', diagnosisKey: 'HIVHR', condition: "$HIV = 'HR'" }),
    rule({ key: 'EBM', type: 'fluid', dosage: 60, drugUnit: 'ml', hourlyFeedDivider: 12, condition: "$COIF = 'N'" }),
    rule({ key: 'Dex', type: 'fluid', dosage: 60, drugUnit: 'ml', hourlyFeedDivider: 24, condition: "$COIF = 'Y'" }),
];

type Patient = { bw: number; aw?: number; age: number; ga: number; dx?: string[]; answers?: Record<string, string> };
const base: Patient = { bw: 3000, age: 48, ga: 38, dx: ['NSep'] };

function entries(p: Patient): ScreenEntry[] {
    const values: any[] = [
        { key: 'BirthWeight', value: p.bw }, { key: 'AdmissionWeight', value: p.aw ?? p.bw },
        { key: 'Age', value: p.age }, { key: 'Gestation', value: p.ga },
        ...Object.entries(p.answers || {}).map(([key, value]) => ({ key, value })),
        ...(p.dx || []).map(d => ({ key: d, value: d, diagnosis: { key: d } })),
    ];
    return [{ screen: { id: 1, type: 'form' }, values, screenIndex: 1 } as unknown as ScreenEntry];
}
function condition(p: Patient) {
    const kv: Record<string, any> = { birthweight: p.bw, age: p.age, gestation: p.ga };
    Object.entries(p.answers || {}).forEach(([k, v]) => { kv[k.toLowerCase()] = v; });
    // Substitute each $Key with its value as a literal, then use the app's restricted evaluator
    // (no eval / new Function: the repository scanner blocks dynamic code execution).
    return (c: string) => !!evaluateExpression(
        c.replace(/\$(\w+)/g, (_, n) => {
            const v = kv[n.toLowerCase()];
            return v === undefined ? 'undefined' : JSON.stringify(v);
        }).replace(/(?<![<>=!])=(?!=)/g, '=='),
    );
}
function answered(kind: 'drugs' | 'fluids', p: Patient): ScreenEntry {
    const screen = kind === 'drugs' ? drugScreen : fluidScreen;
    const evaluate = kind === 'drugs' ? evaluateDrugsScreen : evaluateFluidsScreen;
    const list = (evaluate({ entries: entries(p), drugsLibrary: library, screen, scriptType: 'admission', evaluateCondition: condition(p) }) as any).data.metadata[kind];
    return { screen, screenIndex: screen.id, values: list.map((d: any) => ({ key: d.key, selected: true, data: d })) } as unknown as ScreenEntry;
}
function revalidate(kind: 'drugs' | 'fluids', before: Patient, after: Patient) {
    const all = [...entries(after), answered(kind, before)];
    return findTreatmentRevalidation({
        entries: all, cachedEntries: all, screens, drugsLibrary: library, scriptType: 'admission', evaluateCondition: condition(after),
    });
}
const screenId = (kind: 'drugs' | 'fluids') => `${kind === 'drugs' ? drugScreen.id : fluidScreen.id}`;

test('a gestation change that leaves the advice identical does not make the clinician re-confirm', () => {
    assert.equal(revalidate('drugs', base, { ...base, ga: 30 }).stale.size, 0);
    assert.equal(revalidate('drugs', base, { ...base, ga: 37 }).stale.size, 0);
});

test('a gestation change that brings in a different drug is flagged', () => {
    const apnoea = { bw: 2000, age: 48, ga: 36, dx: ['Apn'] };
    const r = revalidate('drugs', apnoea, { ...apnoea, ga: 33 });
    assert.ok(r.stale.has(screenId('drugs')));
    assert.ok(r.needsReconfirmation.has(screenId('drugs')));
    const back = revalidate('drugs', { ...apnoea, ga: 33 }, apnoea);
    assert.ok(back.stale.has(screenId('drugs')), 'a drug that no longer applies must not stay on the record');
});

test('age moving across a rule boundary is flagged, age within the rule is not', () => {
    assert.ok(revalidate('drugs', { ...base, age: 160 }, { ...base, age: 170 }).stale.has(screenId('drugs')));
    assert.equal(revalidate('drugs', base, { ...base, age: 60 }).stale.size, 0);
});

test('changing the diagnosis is flagged; removing it drops the answer without sending the user back', () => {
    const removed = revalidate('drugs', base, { ...base, dx: [] });
    assert.ok(removed.stale.has(screenId('drugs')));
    assert.equal(removed.needsReconfirmation.size, 0);
    const changed = revalidate('drugs', base, { ...base, dx: ['SP'] });
    assert.ok(changed.needsReconfirmation.has(screenId('drugs')));
});

test('changing only the admission weight matters only to rules that use the larger weight', () => {
    assert.equal(revalidate('drugs', { ...base, aw: 3000 }, { ...base, aw: 3300 }).stale.size, 0);
    const single = { bw: 3000, aw: 3000, age: 48, ga: 38, dx: ['SP'] };
    assert.ok(revalidate('drugs', single, { ...single, aw: 3300 }).stale.has(screenId('drugs')));
});

test('a fixed-dose drug chosen by a condition follows the answer that selects it', () => {
    const hiv = { bw: 2800, age: 48, ga: 38, dx: ['HIVHR'], answers: { HIV: 'HR' } };
    assert.ok(revalidate('drugs', hiv, { ...hiv, answers: { HIV: 'LR' } }).stale.has(screenId('drugs')));
    assert.equal(revalidate('drugs', hiv, hiv).stale.size, 0);
});

test('a feeding answer that swaps the fluid is flagged, and one that removes it needs no confirmation', () => {
    const feeds = { bw: 3000, age: 30, ga: 38, answers: { COIF: 'N' } };
    const swapped = revalidate('fluids', feeds, { ...feeds, answers: { COIF: 'Y' } });
    assert.ok(swapped.needsReconfirmation.has(screenId('fluids')));
    const none = revalidate('fluids', feeds, { ...feeds, answers: { COIF: 'X' } });
    assert.ok(none.stale.has(screenId('fluids')));
    assert.equal(none.needsReconfirmation.size, 0);
});

test('a stale screen whose own condition no longer holds is dropped, not sent back to', () => {
    // The drugs screen is only shown when COIF = 'Y' (the screen's own condition, not a drug's).
    const gated = { ...drugScreen, data: { ...drugScreen.data, condition: "$COIF = 'Y'" } } as unknown as Screen;
    const run = (after: Patient) => {
        const all = [...entries(after), answered('drugs', base)];
        return findTreatmentRevalidation({
            entries: all, cachedEntries: all, screens: [gated, fluidScreen], drugsLibrary: library,
            scriptType: 'admission', evaluateCondition: condition(after),
        });
    };
    const applicable = run({ ...base, dx: ['SP'], answers: { COIF: 'Y' } });
    assert.ok(applicable.needsReconfirmation.has(screenId('drugs')));
    const notApplicable = run({ ...base, dx: ['SP'], answers: { COIF: 'N' } });
    assert.ok(notApplicable.stale.has(screenId('drugs')), 'the outdated answer is still discarded');
    assert.equal(notApplicable.needsReconfirmation.size, 0, 'but the user is not sent to a screen that would not show');
});

test('isScreenConditionMet: no condition always holds, several lines must all hold', () => {
    const answers: Record<string, boolean> = { a: true, b: false };
    const evaluate = (c: string) => answers[c] ?? false;
    assert.equal(isScreenConditionMet('', evaluate), true);
    assert.equal(isScreenConditionMet(undefined, evaluate), true);
    assert.equal(isScreenConditionMet('a', evaluate), true);
    assert.equal(isScreenConditionMet('b', evaluate), false);
    assert.equal(isScreenConditionMet('a\n  a  \n', evaluate), true);
    assert.equal(isScreenConditionMet('a\nb', evaluate), false);
});
