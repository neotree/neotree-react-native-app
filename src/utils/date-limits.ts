import moment from 'moment';
import * as types from '@/src/types';

// Min/max date rules for date fields (minDateKey / maxDateKey). Shared by the date field, which checks as the user
// types, and the final check before a completed session is saved, so the two can never disagree (NEOAPP-1615).

type DateLimits = { minDate?: Date; maxDate?: Date; };

export type DateLimitViolation = {
  screenIndex: number;
  screenTitle: string;
  fieldKey: string;
  fieldLabel: string;
  message: string;
};

const DATE_FIELD_TYPES = ['date', 'datetime'];

// Parse a stored date value to a Date, handling both the ISO and the shortened "YYYY-MM-DD HH:mm" formats.
export const parseToDate = (value: any): Date | null => {
  if (!value) return null;
  if (value instanceof Date && !isNaN(value.getTime())) return value;

  try {
    if (typeof value === 'string') {
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) {
        value = `${value}:00`;
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        value = `${value}T00:00:00`;
      }
      value = value.replace(' ', 'T');
    }

    const parsed = new Date(value);
    return isNaN(parsed.getTime()) ? null : parsed;
  } catch {
    return null;
  }
};

// When either side is a date without a time, compare whole days.
export const normalizeDateBoundary = (
  date: Date,
  boundary: 'min' | 'max',
  currentFieldType?: string,
  relatedFieldType?: string
): Date => {
  const normalized = new Date(date);
  const compareByDay = currentFieldType === 'date' || relatedFieldType === 'date';

  if (compareByDay) {
    if (boundary === 'min') {
      normalized.setHours(0, 0, 0, 0);
    } else {
      normalized.setHours(23, 59, 59, 999);
    }
  }

  return normalized;
};

const findLimit = (
  key: string | undefined,
  boundary: 'min' | 'max',
  fieldType: string | undefined,
  allValues: types.ScreenEntryValue[]
): Date | undefined => {
  if (!key) return undefined;
  const limitKey = `${key}`.replace(/^\$/, '').toLowerCase();
  const limitField = allValues.find(v => `${v?.key || ''}`.toLowerCase() === limitKey);
  const limitDate = parseToDate(limitField?.value);
  return limitDate ? normalizeDateBoundary(limitDate, boundary, fieldType, limitField?.type) : undefined;
};

export const getDateLimits = (field: any, allValues?: types.ScreenEntryValue[] | null): DateLimits => {
  if (!allValues) return {};
  return {
    minDate: findLimit(field?.minDateKey, 'min', field?.type, allValues),
    maxDate: findLimit(field?.maxDateKey, 'max', field?.type, allValues),
  };
};

export const getDateLimitErrors = (
  dateValue: any,
  fieldType: string | undefined,
  { minDate, maxDate }: DateLimits
): string[] => {
  const errors: string[] = [];

  const date = parseToDate(dateValue);
  if (!date) return errors;

  const dateFormat = fieldType === 'date' ? 'LL' : 'LLL';

  if (minDate && date.getTime() < minDate.getTime()) {
    errors.push(`Date should be on or after the min date: ${moment(minDate).format(dateFormat)}`);
  }

  if (maxDate && date.getTime() > maxDate.getTime()) {
    errors.push(`Date should be on or before the max date: ${moment(maxDate).format(dateFormat)}`);
  }

  return errors;
};

// Check every answered date field in the session against its min/max dates, as they stand now. A screen is only
// re-checked while it is open, and the review screen can send the user back to change a date (e.g. Date of Birth)
// and return to the end without passing the screens that depend on it, so the session is checked once more here.
export const findDateLimitViolations = (
  entries: types.ScreenEntry[],
  screens: types.Screen[]
): DateLimitViolation[] => {
  const allValues = entries.reduce((acc: types.ScreenEntryValue[], e) => [...acc, ...(e?.values || [])], []);
  const violations: DateLimitViolation[] = [];

  entries.forEach(entry => {
    const screen = screens.find(s => `${s?.id}` === `${entry?.screen?.id}`);
    const fields: any[] = screen?.data?.metadata?.fields || [];

    fields.forEach(field => {
      if (!field?.minDateKey && !field?.maxDateKey) return;
      if (!DATE_FIELD_TYPES.includes(`${field?.type || ''}`.toLowerCase())) return;

      const entryValue = (entry.values || []).find(v => `${v?.key || ''}`.toLowerCase() === `${field.key || ''}`.toLowerCase());
      if (!entryValue?.value) return;

      const [message] = getDateLimitErrors(entryValue.value, field.type, getDateLimits(field, allValues));
      if (!message) return;

      violations.push({
        screenIndex: entry.screenIndex,
        screenTitle: `${entry.screen?.title || screen?.data?.title || ''}`,
        fieldKey: field.key,
        fieldLabel: `${field.label || field.key}`,
        message,
      });
    });
  });

  return violations;
};
