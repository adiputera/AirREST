import React from 'react';
import { Loader2, Search, Shield, X } from 'lucide-react';
import { t } from '@airrest/common/i18n';

export interface MemberPickerItem {
  id: string;
  name: string;
  email?: string;
  disabled?: boolean;
  checked: boolean;
  badge?: {
    label: string;
    tone: 'superadmin' | 'uam' | 'assigned';
    title?: string;
  };
  subtitleBadge?: string;
}

export interface SelectedMemberChip {
  id: string;
  name: string;
}

export interface MemberMultiSelectPickerProps {
  searchLabel: string;
  searchPlaceholder: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  isSearching?: boolean;
  showList?: boolean;
  listItems: MemberPickerItem[];
  eligibleCount: number;
  allEligibleSelected: boolean;
  onToggleSelectAll: () => void;
  selectAllLabel: string;
  deselectAllLabel: string;
  unavailableCountLabel: string;
  emptyListMessage: string;
  onToggleItem: (id: string) => void;
  selectedChips: SelectedMemberChip[];
  onRemoveChip: (id: string) => void;
  onClearSelected: () => void;
  emptySelectionMessage: string;
}

export function renderMemberMultiSelectPicker({
  searchLabel,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  isSearching = false,
  showList = true,
  listItems,
  eligibleCount,
  allEligibleSelected,
  onToggleSelectAll,
  selectAllLabel,
  deselectAllLabel,
  unavailableCountLabel,
  emptyListMessage,
  onToggleItem,
  selectedChips,
  onRemoveChip,
  onClearSelected,
  emptySelectionMessage,
}: MemberMultiSelectPickerProps): React.ReactNode {
  return (
    <>
      <div>
        <label className="block text-xs font-semibold text-zinc-300 mb-1">{searchLabel}</label>
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-8 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
          />
          {isSearching ? (
            <Loader2 className="absolute right-3 top-2.5 h-3.5 w-3.5 animate-spin text-zinc-400" />
          ) : searchValue ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-2 text-zinc-500 hover:text-zinc-300 p-0.5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {showList && (
        <div className="flex flex-col flex-1 min-h-[140px] max-h-52 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/60">
          {listItems.length === 0 && !isSearching ? (
            <div className="p-4 text-center text-xs text-zinc-500">{emptyListMessage}</div>
          ) : (
            <>
              <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800 bg-zinc-900/90 text-[11px] text-zinc-400">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={eligibleCount === 0}
                    checked={allEligibleSelected}
                    onChange={onToggleSelectAll}
                    className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-800 text-sky-500 focus:ring-sky-500 focus:ring-offset-zinc-950 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span className="font-medium text-zinc-300">
                    {allEligibleSelected ? deselectAllLabel : selectAllLabel}
                  </span>
                </label>
                <span>{unavailableCountLabel}</span>
              </div>

              <div className="overflow-y-auto divide-y divide-zinc-800/60 p-1">
                {listItems.map((item) => (
                  <label
                    key={item.id}
                    className={`flex items-center justify-between px-3 py-2 rounded-md transition select-none ${
                      item.disabled
                        ? 'opacity-40 cursor-not-allowed bg-zinc-900/30'
                        : item.checked
                        ? 'bg-sky-500/10 cursor-pointer hover:bg-sky-500/15'
                        : 'hover:bg-zinc-800/60 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        disabled={item.disabled}
                        checked={item.checked}
                        onChange={() => !item.disabled && onToggleItem(item.id)}
                        className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-800 text-sky-500 focus:ring-sky-500 focus:ring-offset-zinc-950 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <div className="truncate">
                        <div className="text-xs font-semibold text-zinc-200 truncate">{item.name}</div>
                        {item.email && <div className="text-[11px] text-zinc-400 truncate">{item.email}</div>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.badge?.tone === 'superadmin' ? (
                        <span
                          className="text-[10px] uppercase font-bold tracking-wider text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded border border-amber-400/20 inline-flex items-center gap-1"
                          title={item.badge.title}
                        >
                          <Shield className="h-2.5 w-2.5" />
                          {item.badge.label}
                        </span>
                      ) : item.badge?.tone === 'uam' ? (
                        <span className="text-[10px] uppercase font-semibold tracking-wider text-indigo-300 bg-indigo-500/10 px-1.5 py-0.5 rounded border border-indigo-500/20 shrink-0">
                          {item.badge.label}
                        </span>
                      ) : item.badge?.tone === 'assigned' ? (
                        <span className="text-[10px] uppercase font-semibold tracking-wider text-amber-400/80 bg-amber-400/10 px-1.5 py-0.5 rounded border border-amber-400/20 shrink-0">
                          {item.badge.label}
                        </span>
                      ) : item.subtitleBadge ? (
                        <span className="text-[10px] text-zinc-500 capitalize">{item.subtitleBadge}</span>
                      ) : null}
                    </div>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs font-semibold text-zinc-300">
            {t('hub.memberPicker.selectedCount', { count: selectedChips.length })}
          </label>
          {selectedChips.length > 0 && (
            <button
              type="button"
              onClick={onClearSelected}
              className="text-[11px] text-zinc-400 hover:text-red-400 transition"
            >
              {t('hub.memberPicker.clearAll')}
            </button>
          )}
        </div>

        {selectedChips.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 p-3 text-center text-xs text-zinc-500">
            {emptySelectionMessage}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-lg border border-zinc-800 bg-zinc-900/50">
            {selectedChips.map((chip) => (
              <span
                key={chip.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-[11px] text-sky-200"
              >
                <span className="font-medium truncate max-w-[120px]">{chip.name}</span>
                <button
                  type="button"
                  onClick={() => onRemoveChip(chip.id)}
                  className="text-sky-400 hover:text-white transition"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export const MemberMultiSelectPicker: React.FC<MemberMultiSelectPickerProps> = (props) =>
  renderMemberMultiSelectPicker(props);
