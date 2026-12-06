'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';

const formatDateValue = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  return match ? `${match[3]}/${match[2]}/${match[1].slice(-2)}` : '';
};

const parseDateValue = (value) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(value);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const shortYear = Number(match[3]);
  const year = shortYear >= 70 ? 1900 + shortYear : 2000 + shortYear;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }

  return `${year}-${match[2]}-${match[1]}`;
};

export default function DateInput({
  value = '',
  onChange,
  onBlur,
  className = '',
  min,
  max,
  openPickerOnClick = false,
  placeholder = 'DD/MM/YY',
  ...inputProps
}) {
  const [displayValue, setDisplayValue] = useState(formatDateValue(value));
  const pickerRef = useRef(null);

  useEffect(() => {
    setDisplayValue(formatDateValue(value));
  }, [value]);

  const updateValue = (nextValue) => {
    onChange?.({
      target: { value: nextValue },
      currentTarget: { value: nextValue }
    });
  };

  const handleChange = (event) => {
    const nextDisplayValue = event.target.value;
    setDisplayValue(nextDisplayValue);
    if (!nextDisplayValue) {
      updateValue('');
      return;
    }

    const parsedValue = parseDateValue(nextDisplayValue);
    if (parsedValue) updateValue(parsedValue);
  };

  const handleBlur = (event) => {
    const parsedValue = parseDateValue(displayValue);
    if (parsedValue) {
      setDisplayValue(formatDateValue(parsedValue));
      updateValue(parsedValue);
    } else {
      setDisplayValue(formatDateValue(value));
    }
    onBlur?.(event);
  };

  const openPicker = () => {
    if (typeof pickerRef.current?.showPicker === 'function') {
      pickerRef.current.showPicker();
    } else {
      pickerRef.current?.click();
    }
  };

  return (
    <div className="relative">
      <input
        {...inputProps}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        value={displayValue}
        onChange={handleChange}
        onBlur={handleBlur}
        onClick={openPickerOnClick ? openPicker : undefined}
        className={`${className} pr-9`}
      />
      <button
        type="button"
        aria-label="Pilih tanggal"
        disabled={inputProps.disabled}
        onClick={openPicker}
        className="absolute inset-y-0 right-0 z-10 flex w-9 items-center justify-center text-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <CalendarDays size={16} aria-hidden="true" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        aria-hidden="true"
        tabIndex={-1}
        value={value}
        min={min}
        max={max}
        disabled={inputProps.disabled}
        onChange={(event) => {
          setDisplayValue(formatDateValue(event.target.value));
          updateValue(event.target.value);
        }}
        className="pointer-events-none absolute right-0 top-1/2 h-8 w-8 -translate-y-1/2 opacity-0"
      />
    </div>
  );
}
