/**
 * The data contract the editor publishes (GET /api/data-contract): the shape of
 * the data each script produces.
 *
 *   { [scriptId]: { [dataKey]: { [screenId]: { type, options?, required?, min?, max?, condition? } } } }
 *
 * The device keeps the latest contract it synced, checks sessions against it,
 * and compares each new contract with the last one to find the changes that
 * affect data already on the device. Nothing here changes a session or what is
 * exported.
 *
 * The comparison matches diffDataContracts in the editor's lib/data-contract.ts:
 * keep the two in step.
 */

export type ContractEntry = {
    type: string;
    options?: string[];
    required?: boolean;
    min?: string;
    max?: string;
    condition?: string;
};

export type DataContract = Record<string, Record<string, Record<string, ContractEntry>>>;

export type PublishedContract = { dataVersion: number | null; contract: DataContract };

// --- Checking a session --------------------------------------------------------

export type ContractProblemKind =
    | 'script_unknown'
    | 'key_unknown'
    | 'key_not_on_screen'
    | 'option_not_allowed'
    | 'not_a_number'
    | 'below_min'
    | 'above_max'
    | 'not_a_date'
    | 'too_long'
    | 'not_boolean'
    | 'required_empty';

export type ContractProblem = {
    kind: ContractProblemKind;
    scriptId: string;
    key?: string;
    screenId?: string;
    /** The field's label, for messages on the device. */
    label?: string;
    /** The value as collected. Stays on the device: never put it in a report. */
    value?: any;
    /** The contract's side: options, min or max. */
    expected?: string;
};

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

const asNumber = (v: unknown) => (isEmpty(v) ? NaN : Number(v));

/** The screen types the editor's contract describes. Others (drugs, diagnoses, timers…) are not checked. */
export const CONTRACT_SCREEN_TYPES = ['form', 'single_select', 'multi_select', 'checklist', 'yesno'];

/** The raw values one entry value holds: one, or one per selected item. */
function rawValues(v: any): any[] {
    if (Array.isArray(v.value)) return v.value.map((item: any) => item?.value).filter((x: any) => !isEmpty(x));
    return isEmpty(v.value) ? [] : [v.value];
}

function valueProblems(c: ContractEntry, values: any[], at: Omit<ContractProblem, 'kind'>): ContractProblem[] {
    const problems: ContractProblem[] = [];
    const add = (kind: ContractProblemKind, value: any, expected?: string) => problems.push({ ...at, kind, value, expected });
    const min = asNumber(c.min);
    const max = asNumber(c.max);

    for (const value of values) {
        if (c.options && !c.options.includes(`${value}`)) add('option_not_allowed', value, c.options.join(', '));

        switch (c.type) {
            case 'number': {
                const n = asNumber(value);
                if (!Number.isFinite(n)) add('not_a_number', value);
                else if (n < min) add('below_min', n, c.min);
                else if (n > max) add('above_max', n, c.max);
                break;
            }
            case 'date':
            case 'datetime':
                if (Number.isNaN(Date.parse(`${value}`))) add('not_a_date', value);
                break;
            case 'text':
                if (`${value}`.length > max) add('too_long', value, c.max);
                break;
            case 'boolean':
                if (!['true', 'false'].includes(`${value}`)) add('not_boolean', value);
                break;
        }
    }

    return problems;
}

/**
 * Checks a session's collected values against a contract.
 *
 * `required: false` skips the required check, for drafts that are not finished.
 */
export function checkSession(
    session: { script_id?: string; data: any },
    contract: DataContract,
    opts: { required?: boolean } = {},
): ContractProblem[] {
    const { required = true } = opts;
    const scriptId = `${session.script_id || session.data?.script?.script_id}`;
    const keys = contract[scriptId];
    if (!keys) return [{ kind: 'script_unknown', scriptId }];

    const problems: ContractProblem[] = [];
    const form: any[] = Array.isArray(session.data?.form) ? session.data.form : [];

    for (const entry of form) {
        if (!CONTRACT_SCREEN_TYPES.includes(entry?.screen?.type)) continue;
        const screenId = `${entry?.screen?.screen_id}`;
        const values: any[] = Array.isArray(entry?.values) ? entry.values : [];

        for (const v of values) {
            if (!v?.key) continue;
            const at = { scriptId, key: v.key, screenId, label: v.label };
            const c = keys[v.key]?.[screenId];
            if (!keys[v.key]) problems.push({ ...at, kind: 'key_unknown' });
            else if (!c) problems.push({ ...at, kind: 'key_not_on_screen' });
            else problems.push(...valueProblems(c, rawValues(v), at));
        }

        if (!required) continue;

        // A conditional field can be hidden, so only unconditional ones must have a value.
        for (const [key, byScreen] of Object.entries(keys)) {
            const c = byScreen[screenId];
            if (!c?.required || c.condition) continue;
            const v = values.find(v => v?.key === key);
            if (!v || !rawValues(v).length) problems.push({ kind: 'required_empty', scriptId, key, screenId, label: v?.label });
        }
    }

    return problems;
}

/**
 * The problems a health worker can act on when they reopen a draft: an answer
 * the script no longer accepts. Keys or scripts missing from the contract are
 * reported, not shown: there is nothing on the screen to change.
 */
export function problemsForUser(problems: ContractProblem[]): ContractProblem[] {
    const kinds: ContractProblemKind[] = ['option_not_allowed', 'not_a_number', 'below_min', 'above_max', 'not_a_date', 'too_long', 'not_boolean', 'required_empty'];
    return problems.filter(p => kinds.includes(p.kind));
}

/** What a health worker is told about an answer in a draft they reopen. */
export function describeProblemForUser(p: ContractProblem): string {
    const field = p.label || p.key || '';
    switch (p.kind) {
        case 'script_unknown':
            return 'This script is no longer published. Check with your administrator before you continue.';
        case 'key_unknown':
        case 'key_not_on_screen':
            return `${field}: this question is no longer in the script.`;
        case 'option_not_allowed':
            return `${field}: this answer is no longer an option. Please choose again.`;
        case 'below_min':
            return `${field}: ${p.value} is now below the minimum (${p.expected}). Please check it.`;
        case 'above_max':
            return `${field}: ${p.value} is now above the maximum (${p.expected}). Please check it.`;
        case 'too_long':
            return `${field}: the text is now longer than ${p.expected} characters.`;
        case 'required_empty':
            return `${field}: this answer is now required.`;
        default:
            return `${field}: this answer no longer matches the script. Please check it.`;
    }
}

// --- Comparing contracts --------------------------------------------------------

export type ContractChange = {
    scriptId: string;
    key?: string;
    kind:
        | 'script_removed'
        | 'key_removed'
        | 'type_changed'
        | 'option_removed' // breaking
        | 'rule_changed' // rules
        | 'key_added'
        | 'option_added'; // additive
    detail?: string;
};

export type ContractDiff = { breaking: ContractChange[]; rules: ContractChange[]; additive: ContractChange[] };

const show = (v: unknown) => (v === undefined || v === '' ? 'none' : `${v}`);

function ruleChanges(was: ContractEntry, now: ContractEntry) {
    const changes: string[] = [];
    if (!!was.required !== !!now.required) changes.push(was.required ? 'required → optional' : 'optional → required');
    if (was.min !== now.min) changes.push(`min ${show(was.min)} → ${show(now.min)}`);
    if (was.max !== now.max) changes.push(`max ${show(was.max)} → ${show(now.max)}`);
    if (was.condition !== now.condition) changes.push('condition changed');
    return changes;
}

/**
 * Pairs a key's entries before and after by screen. When the key moved to other screens
 * (no screen in common), compares the first entry of each side, by screen id.
 */
function matchingEntries(was: Record<string, ContractEntry>, now: Record<string, ContractEntry>) {
    const common = Object.keys(was).filter(screenId => now[screenId]);
    if (common.length) return common.map(screenId => [was[screenId], now[screenId]] as const);
    const first = (byScreen: Record<string, ContractEntry>) => byScreen[Object.keys(byScreen).sort()[0]];
    return [[first(was), first(now)] as const];
}

/**
 * breaking: data that already exists loses its meaning (key/type/option gone).
 * rules:    the data is still valid but collected differently (required, limits, conditions).
 * additive: new data only.
 */
export function diffDataContracts(before: DataContract, after: DataContract): ContractDiff {
    const diff: ContractDiff = { breaking: [], rules: [], additive: [] };
    // A key on several screens can give the same change more than once: report it once.
    const seen = new Set<string>();
    const push = (into: ContractChange[], change: ContractChange) => {
        const id = JSON.stringify(change);
        if (seen.has(id)) return;
        seen.add(id);
        into.push(change);
    };

    for (const [scriptId, beforeKeys] of Object.entries(before)) {
        const afterKeys = after[scriptId];
        if (!afterKeys) {
            push(diff.breaking, { scriptId, kind: 'script_removed' });
            continue;
        }

        for (const [key, wasByScreen] of Object.entries(beforeKeys)) {
            const nowByScreen = afterKeys[key];
            if (!nowByScreen) {
                push(diff.breaking, { scriptId, key, kind: 'key_removed' });
                continue;
            }

            for (const [was, now] of matchingEntries(wasByScreen, nowByScreen)) {
                if (now.type !== was.type) push(diff.breaking, { scriptId, key, kind: 'type_changed', detail: `${was.type} → ${now.type}` });

                const removed = (was.options || []).filter(o => !now.options?.includes(o));
                const added = (now.options || []).filter(o => !was.options?.includes(o));
                if (removed.length) push(diff.breaking, { scriptId, key, kind: 'option_removed', detail: removed.join(', ') });
                if (added.length) push(diff.additive, { scriptId, key, kind: 'option_added', detail: added.join(', ') });

                const changedRules = ruleChanges(was, now);
                if (changedRules.length) push(diff.rules, { scriptId, key, kind: 'rule_changed', detail: changedRules.join(', ') });
            }
        }
    }

    for (const [scriptId, afterKeys] of Object.entries(after)) {
        for (const key of Object.keys(afterKeys)) {
            if (!before[scriptId]?.[key]) push(diff.additive, { scriptId, key, kind: 'key_added' });
        }
    }

    return diff;
}

/**
 * The changes a newly synced contract brings, for warnings and reports: breaking
 * and rule changes only. None when there was no contract before or the version
 * did not change.
 */
export type ContractUpdate = {
    fromVersion: number | null;
    toVersion: number | null;
    breaking: ContractChange[];
    rules: ContractChange[];
};

export function contractUpdate(previous: PublishedContract | null, next: PublishedContract): ContractUpdate | null {
    if (!previous || previous.dataVersion === next.dataVersion) return null;
    const { breaking, rules } = diffDataContracts(previous.contract, next.contract);
    if (!breaking.length && !rules.length) return null;
    return { fromVersion: previous.dataVersion, toVersion: next.dataVersion, breaking, rules };
}

/** An update not yet dismissed, followed by a newer one: one update from the older version. */
export function mergeContractUpdates(older: ContractUpdate | null, newer: ContractUpdate | null): ContractUpdate | null {
    if (!older || !newer) return newer || older;
    const unique = (changes: ContractChange[]) => {
        const seen = new Set<string>();
        return changes.filter(c => {
            const id = JSON.stringify(c);
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
        });
    };
    return {
        fromVersion: older.fromVersion,
        toVersion: newer.toVersion,
        breaking: unique([...older.breaking, ...newer.breaking]),
        rules: unique([...older.rules, ...newer.rules]),
    };
}

const LABELS: Record<ContractChange['kind'], string> = {
    script_removed: 'script removed',
    key_removed: 'key removed',
    type_changed: 'type changed',
    option_removed: 'option removed',
    rule_changed: 'rule changed',
    key_added: 'key added',
    option_added: 'option added',
};

/** Same wording as the editor's warnings, as plain text. */
export function describeContractChange(c: ContractChange, scriptTitle = c.scriptId): string {
    return `• ${scriptTitle}${c.key ? ` › ${c.key}` : ''}: ${LABELS[c.kind]}${c.detail ? ` (${c.detail})` : ''}`;
}

/** The scripts a contract update touches. */
export function updatedScripts(update: ContractUpdate): string[] {
    return [...new Set([...update.breaking, ...update.rules].map(c => c.scriptId))];
}

/** A useful contract response, or null. */
export function parsePublishedContract(body: unknown): PublishedContract | null {
    const b = body as any;
    if (!b || typeof b !== 'object' || !b.contract || typeof b.contract !== 'object' || Array.isArray(b.contract)) return null;
    return { dataVersion: b.dataVersion ?? null, contract: b.contract };
}
