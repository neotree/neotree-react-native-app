import React, { useCallback, useMemo, useEffect, useState } from 'react';
import moment from 'moment';
import { Box, DatePicker } from '../../../../components';
import * as types from '../../../../types';
import { toLocalISOString } from '../../../../utils/toLocalISOString';
import { getDateLimits, getDateLimitErrors, parseToDate } from '../../../../utils/date-limits';

type DateFieldProps = types.ScreenFormTypeProps & {

};

type DateFieldType = 'date' | 'datetime';
type DefaultValueType = 'date_now' | 'date_noon' | 'date_midnight';

// Helper: Format date based on field type (for display only)
const formatDate = (date: Date, type: DateFieldType): string => {
  const format = type === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm';
  return moment(date).format(format);
};

// Helper: Create default date based on type
const createDefaultDate = (defaultValueType: DefaultValueType): Date => {
  const now = new Date();
  switch (defaultValueType) {
    case 'date_now':
      return now;
    case 'date_noon':
      return moment(now).startOf('day').hour(12).minute(0).toDate();
    case 'date_midnight':
      return moment(now).startOf('day').hour(0).minute(0).toDate();
    default:
      return now;
  }
};

export function DateField({
  field,
  conditionMet,
  entryValue,
  allValues,
  onChange,
  repeatable,
  editable,
}: DateFieldProps) {
  const [mounted, setMounted] = useState(false);
  const [value, setValue] = useState<Date | null>(() => parseToDate(entryValue?.value));
  
  const canEdit = repeatable ? editable : true;

  // Calculate min/max dates from related fields
  const { minDate, maxDate } = useMemo(
    () => getDateLimits(field, allValues),
    [field.minDateKey, field.maxDateKey, field.type, allValues]
  );

  // Get validation errors
  const getErrors = useCallback(
    (dateValue: string | null): string[] => getDateLimitErrors(dateValue, field.type, { minDate, maxDate }),
    [field.type, minDate, maxDate]
  );

  // Handle condition changes and default values
  useEffect(() => {
    if (!conditionMet) {
      onChange({ value: null, valueText: null, exportType: 'date' });
      setValue(null);
      return;
    }

    // Only apply default values on first mount
    if (!mounted && field.defaultValue) {
      const defaultValueType = field.defaultValue as DefaultValueType;
      const validDefaults: DefaultValueType[] = ['date_now', 'date_noon', 'date_midnight'];
      
      if (validDefaults.includes(defaultValueType)) {
        const date = createDefaultDate(defaultValueType);
        const normalizedValue = toLocalISOString(date);
        const formattedDate = formatDate(date, field.type as DateFieldType);

        onChange({
          exportType: 'date',
          value: normalizedValue,
          valueText: formattedDate,
          valueLabel: formattedDate,
          exportValue: formattedDate,
          exportLabel: formattedDate,
          label: field.label,
        });
        
        setValue(date);
      }
    }
  }, [
    conditionMet,
    mounted,
    field.defaultValue,
    field.type,
    field.label,
    onChange,
  ]);

  // Keep the stored error in step with the min/max dates (NEOAPP-1615). The form only blocks on a stored error,
  // and picking a date is not the only way a date gets here: a default (date_now…) is filled in without a pick,
  // and the date a min/max key points to (e.g. Date of Birth) may be entered or changed after this one.
  const entryError = entryValue?.error || null;
  useEffect(() => {
    if (!conditionMet) return;
    const error = getErrors(entryValue?.value || null)[0] || null;
    if (error !== entryError) onChange({ error });
  }, [conditionMet, entryValue?.value, entryError, getErrors, onChange]);

  // Set mounted flag
  useEffect(() => {
    setMounted(true);
  }, []);

  // Sync with external entry value changes
  useEffect(() => {
    if (!entryValue) {
      setValue(null);
      return;
    }

    const nextValue = parseToDate(entryValue.value);
    
    if (entryValue.value && !nextValue) {
      setValue(null);
      return;
    }

    setValue(nextValue);
  }, [entryValue?.value, entryValue?.valueText]);

  // Handle date changes
  const handleDateChange = useCallback(
    (pickedValue: Date | null) => {
      let date: Date | null = null;
      
      if (pickedValue) {
        const hour = moment(pickedValue).hours();
        const minute = moment(pickedValue).minutes();
        date = moment(pickedValue).startOf('day').add(hour, 'hour').add(minute, 'minute').toDate();
      }

      const validDate = date instanceof Date && !isNaN(date.getTime()) ? date : null;
      const normalizedValue = validDate ? toLocalISOString(validDate) : null;
      const valueText = validDate ? formatDate(validDate, field.type as DateFieldType) : null;
      const error = getErrors(normalizedValue)[0] || null;

      const payload = {
        label: field.label,
        error,
        exportType: 'date' as const,
        value: normalizedValue,
        valueText,
      };

      setValue(validDate);
      
      onChange(payload);
    },
    [field.label, field.type, getErrors, onChange]
  );

  return (
    <Box>
      <DatePicker
        errors={getErrors(entryValue?.value || null)}
        mode={field.type === 'date' ? 'date' : 'datetime'}
        value={value}
        valueText={entryValue?.valueText || undefined}
        disabled={!conditionMet || !canEdit}
        label={`${field.label}${field.optional ? '' : ' *'}`}
        fieldKey={field.key}
        onChange={handleDateChange}
        maxDate={maxDate || field.maxDate}
        minDate={minDate || field.minDate}
      />
    </Box>
  );
}