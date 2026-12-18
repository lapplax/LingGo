import { Tabs, type TabsProps } from '@mantine/core';
import type { ReactNode } from 'react';

export interface LangItem {
  code: string;
  label: string;
}

export const DEFAULT_MULTI_LANG_LIST: LangItem[] = [
  { code: 'CN', label: '简体中文' },
  { code: 'TW', label: '繁体中文' },
  { code: 'EN', label: '英文' },
  { code: 'JP', label: '日文' },
  { code: 'KR', label: '韩文' },
];

export type MultiLangValue = Record<string, string>;

export function validateMultiLangValues(
  values: MultiLangValue,
  langs: LangItem[] = DEFAULT_MULTI_LANG_LIST,
  fieldLabel?: string,
): string | null {
  for (const lang of langs) {
    if (!values[lang.code]?.trim()) {
      return fieldLabel ? `${lang.label} - ${fieldLabel} 不能为空` : `${lang.label}内容不能为空`;
    }
  }
  return null;
}

export interface MultiLangTabsProps extends Omit<TabsProps, 'children' | 'value' | 'onChange'> {
  value: MultiLangValue;
  onChange: (next: MultiLangValue) => void;
  langs?: LangItem[];
  renderField: (lang: LangItem, fieldValue: string, onFieldChange: (nextVal: string) => void) => ReactNode;
}

export function MultiLangTabs({
  value,
  onChange,
  langs = DEFAULT_MULTI_LANG_LIST,
  renderField,
  ...rest
}: MultiLangTabsProps) {
  return (
    <Tabs defaultValue={langs[0]?.code ?? 'CN'} variant="default" {...rest}>
      <Tabs.List>
        {langs.map((lang) => {
          const filled = Boolean(value[lang.code]?.trim());
          return (
            <Tabs.Tab key={lang.code} value={lang.code}>
              <span className="flex items-center gap-1.5 text-xs">
                <span>{lang.label}</span>
                {filled && <span className="h-1.5 w-1.5 rounded-full bg-[var(--bbg-mtai-filled-bg)]" />}
              </span>
            </Tabs.Tab>
          );
        })}
      </Tabs.List>
      {langs.map((lang) => (
        <Tabs.Panel key={lang.code} value={lang.code} pt="xs">
          {renderField(lang, value[lang.code] ?? '', (nextVal) =>
            onChange({ ...value, [lang.code]: nextVal }),
          )}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
