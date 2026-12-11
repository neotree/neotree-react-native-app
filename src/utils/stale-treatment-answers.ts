import type { DrugsLibraryItem, Screen, ScreenEntry, ScreenEntryValue } from '@/src/types';
import { evaluateDrugsScreen } from './evaluate-drugs-screen';
import { evaluateFluidsScreen } from './evaluate-fluids-screen';

type TreatmentType = 'drugs' | 'fluids';
type CalculatedAdvice = DrugsLibraryItem & { weight?: number | null; age?: number | null; gestation?: number | null };

// What the clinician is shown and signs off on. Weight is included because the dose is
// derived from it (a changed weight can round to the same amount). Age and gestation are
// deliberately left out: they only decide which rule applies, and when the rule changes
// the key, drug, dose or frequency changes with it. Comparing them would make clinicians
// re-confirm advice that is identical.
const adviceFields = [
    'id', 'itemId', 'key', 'drug', 'dosage', 'drugUnit', 'administrationFrequency',
    'routeOfAdministration', 'dosageText', 'managementText', 'hourlyDosage', 'hourlyFeed',
    'weight',
] as const;

function answerMatchesAdvice(answer: ScreenEntryValue, advice: CalculatedAdvice): boolean {
    const saved = answer.data as CalculatedAdvice | undefined;
    if (!saved || answer.key !== advice.key) return false;
    return adviceFields.every(field => saved[field] === advice[field]);
}

/**
 * Whether a screen's own `condition` is met. A multi-line condition is a list of
 * conditions that must all hold. This is the rule getScreen uses to decide if a screen
 * is shown, so anything that sends the user to a screen must apply it too.
 */
export function isScreenConditionMet(
    condition: string | undefined | null,
    evaluateCondition: (condition: string) => boolean,
): boolean {
    if (!condition) return true;
    const lines = condition.split('\n').map(c => c.trim()).filter(c => c);
    if (lines.length > 1) return lines.every(c => evaluateCondition(c));
    return evaluateCondition(condition);
}

export type TreatmentRevalidation = {
    /** Screens whose saved answers no longer match the current advice. */
    stale: Set<string>;
    /**
     * The subset that still has advice to show and whose screen is still applicable, so the
     * clinician must confirm it again. A screen whose condition no longer holds is only
     * dropped, because the user would never be shown it.
     */
    needsReconfirmation: Set<string>;
};

/** Return only treatment screen ids whose saved answers differ from current advice. */
export function findStaleTreatmentScreenIds(params: Parameters<typeof findTreatmentRevalidation>[0]): Set<string> {
    return findTreatmentRevalidation(params).stale;
}

/**
 * Like findStaleTreatmentScreenIds, but also says which stale screens still have advice
 * to show. A screen whose advice is now empty (for example the diagnosis was removed) has
 * nothing left to confirm, so it should be dropped without sending anyone back to it.
 */
export function findTreatmentRevalidation({
    entries,
    cachedEntries,
    screens,
    drugsLibrary,
    scriptType,
    evaluateCondition,
}: {
    entries: ScreenEntry[];
    cachedEntries: ScreenEntry[];
    screens: Screen[];
    drugsLibrary: DrugsLibraryItem[];
    scriptType?: string;
    evaluateCondition: (condition: string) => boolean;
}): TreatmentRevalidation {
    const stale = new Set<string>();
    const needsReconfirmation = new Set<string>();
    const candidates = new Map<string, ScreenEntry>();
    for (const entry of [...cachedEntries, ...entries]) {
        if (entry.screen?.type === 'drugs' || entry.screen?.type === 'fluids') {
            candidates.set(`${entry.screen.id}`, entry);
        }
    }

    if (!candidates.size) return { stale, needsReconfirmation };

    for (const [screenId, entry] of candidates) {
        const screen = screens.find(s => `${s.id}` === screenId);
        if (!screen || (screen.type !== 'drugs' && screen.type !== 'fluids')) {
            stale.add(screenId);
            continue;
        }

        const type = screen.type as TreatmentType;
        const evaluated = type === 'drugs'
            ? evaluateDrugsScreen({ entries, drugsLibrary, screen, scriptType, evaluateCondition })
            : evaluateFluidsScreen({ entries, drugsLibrary, screen, scriptType, evaluateCondition });
        const advice = (type === 'drugs'
            ? evaluated.data?.metadata?.drugs
            : evaluated.data?.metadata?.fluids) as CalculatedAdvice[] | undefined;
        const answers = entry.values || [];

        if (!advice || answers.length !== advice.length ||
            advice.some(item => !answers.some(answer => answerMatchesAdvice(answer, item)))) {
            stale.add(screenId);
            if (advice?.length && isScreenConditionMet(screen.data?.condition, evaluateCondition)) {
                needsReconfirmation.add(screenId);
            }
        }
    }
    return { stale, needsReconfirmation };
}

export function withoutStaleTreatmentEntries(entries: ScreenEntry[], staleIds: Set<string>): ScreenEntry[] {
    return staleIds.size ? entries.filter(entry => !staleIds.has(`${entry.screen.id}`)) : entries;
}
