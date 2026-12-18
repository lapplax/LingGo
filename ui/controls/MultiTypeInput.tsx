import { SegmentedControl, TextInput } from '@mantine/core';

export interface MultiTypeOption {
  value: string;
  label: string;
}

export interface MultiTypeInputProps {
  options: MultiTypeOption[];
  value?: Record<string, string>;
  onChange?: (value: Record<string, string> | undefined) => void;
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  w?: number | string;
}

export function MultiTypeInput({
  options,
  value,
  onChange,
  label,
  size = 'sm',
  w,
}: MultiTypeInputProps) {
  const keys = Object.keys(value ?? {});
  const activeType = keys[0] ?? options[0]?.value ?? '';
  const activeText = activeType ? (value?.[activeType] ?? '') : '';
  const activeLabel = options.find((o) => o.value === activeType)?.label ?? '';

  return (
    <div className="flex flex-col gap-1" style={{ width: w }}>
      {label && <span className="text-[13px] font-medium text-[var(--bbg-text-primary)]">{label}</span>}
      <div className="flex items-center gap-1.5">
        {options.length > 1 && (
          <SegmentedControl
            size={size === 'md' ? 'sm' : 'xs'}
            value={activeType}
            onChange={(nextType) => {
              onChange?.(undefined);
              if (nextType && activeText.trim()) {
                onChange?.({ [nextType]: activeText });
              }
            }}
            data={options.map((o) => ({ value: o.value, label: o.label }))}
          />
        )}
        <TextInput
          size={size}
          className="flex-1"
          placeholder={`请输入${activeLabel}`}
          value={activeText}
          onChange={(e) => {
            const nextVal = e.currentTarget.value;
            if (!activeType || !nextVal.trim()) {
              onChange?.(undefined);
            } else {
              onChange?.({ [activeType]: nextVal });
            }
          }}
        />
      </div>
    </div>
  );
}
