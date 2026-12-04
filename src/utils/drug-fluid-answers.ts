import * as types from '@/src/types';

// Answers on the Drugs and Fluids screens (NEOAPP-1617).
//
// Each answer is saved with a copy of the drug or fluid as it was worked out when the clinician answered: the dose
// or volume (from the baby's weight, age and gestation) is in `data` and in the `extraLabels` the printout uses.
// If the weight is corrected afterwards the screen recalculates, but the saved copy did not, so the session and the
// printout kept the old amount. These helpers rebuild saved answers from the current calculation, so what is saved
// is always what the screen shows.

export type DrugFluidKind = 'drug' | 'fluid';

type Answer = types.ScreenEntryValue & {
  data?: any;
  selected?: boolean;
  comments?: any[];
  extraLabels?: any[];
};

const sameKey = (a: any, b: any) => `${a ?? ''}`.toLowerCase() === `${b ?? ''}`.toLowerCase();

// Build the saved answer for one drug or fluid. Same shape the screens have always saved.
export function buildDrugFluidAnswer(
  kind: DrugFluidKind,
  item: types.DrugsLibraryItem,
  { selected, printable, comments }: { selected: boolean; printable: boolean; comments?: any[]; }
): Answer {
  const extraLabels = kind === 'drug'
    ? [
      { title: 'Dosage', label: `${item.dosage} ${item.drugUnit}`, },
      { title: 'Administration frequency', label: item.administrationFrequency, },
      { title: 'Route of Administration', label: item.routeOfAdministration, },
      { title: 'Dosage text', label: item.dosageText, printTitle: false, },
      { label: `${item.managementText}`, },
    ]
    : [
      { title: 'Hourly volume', label: `${item.hourlyDosage} ${item.drugUnit} every ${item.hourlyFeed} hours`, },
      { title: 'Administration frequency', label: item.administrationFrequency, },
      { title: 'Route of Administration', label: item.routeOfAdministration, },
      { title: 'Dosage text', label: item.dosageText, printTitle: false, },
      { label: item.managementText, },
    ];

  return {
    value: item.key,
    valueText: `${item.drug}`,
    label: item.drug,
    key: item.key,
    dataType: kind,
    exclusive: false,
    confidential: false,
    exportType: kind,
    data: item,
    printable: printable && selected,
    selected,
    extraLabels,
    ...(comments === undefined ? {} : { comments, }),
  } as Answer;
}

// Rebuild saved answers against the drugs or fluids the screen offers now. The clinician's choice (yes/no) and reason
// are kept; the amounts are taken from the current calculation. An answer for an item that is no longer offered is
// dropped, and `complete` is false when an item that is now offered has no answer yet.
export function refreshDrugFluidAnswers(
  kind: DrugFluidKind,
  saved: types.ScreenEntryValue[],
  items: types.DrugsLibraryItem[],
  printable: boolean
): { values: Answer[]; complete: boolean; } {
  const values = items
    .map(item => {
      const prev = (saved as Answer[]).find(v => sameKey(v?.key, item.key));
      if (!prev) return null;
      return buildDrugFluidAnswer(kind, item, {
        selected: prev.selected === true,
        printable,
        comments: prev.comments,
      });
    })
    .filter((v): v is Answer => !!v);

  return { values, complete: values.length === items.length, };
}

const keyOf = (v: Answer) => `${v?.key ?? ''}`.toLowerCase();

// The weight, age and gestation are compared as well as the amounts: a corrected weight can leave a rounded or fixed
// dose unchanged, and the saved copy (which is exported) must still carry the corrected details.
const amountsOf = (v: Answer) => JSON.stringify([
  v?.selected === true,
  v?.data?.dosage ?? null,
  v?.data?.hourlyDosage ?? null,
  v?.data?.weight ?? null,
  v?.data?.age ?? null,
  v?.data?.gestation ?? null,
  (v?.extraLabels || []).map((l: any) => l?.label ?? null),
]);

// True when the saved answers still match the current calculation: the same items, with the same amounts. Answers are
// matched by key, not position, so a change in the order the script lists them in does not count as a change.
export function drugFluidAnswersMatch(saved: types.ScreenEntryValue[], current: types.ScreenEntryValue[]) {
  const savedAnswers = (saved || []) as Answer[];
  const currentByKey = new Map(((current || []) as Answer[]).map(v => [keyOf(v), v]));
  if ((savedAnswers.length !== currentByKey.size) || (currentByKey.size !== (current || []).length)) return false;
  return savedAnswers.every(v => {
    const match = currentByKey.get(keyOf(v));
    return !!match && (amountsOf(v) === amountsOf(match));
  });
}

// The entries a Drugs or Fluids screen is worked out from: those of the screens before it. That is all there is when
// the screen is first shown, so working it out the same way later (going back, or checking at the end) gives the
// same drugs, rather than ones that depend on answers given after it, or on its own answers.
export function entriesBefore<T extends { screenIndex?: number | string; }>(entries: T[], screenIndex: number): T[] {
  return (entries || []).filter(e => {
    const i = Number(e?.screenIndex);
    // An entry that does not say where it came from is kept, as before.
    if ((e?.screenIndex === undefined) || (e?.screenIndex === null) || isNaN(i)) return true;
    return i < screenIndex;
  });
}
