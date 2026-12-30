import { computed, signal } from '@angular/core';
import {
  DEFAULT_OPTIONS,
  FilterOption,
  GroupOption,
  OPTIONS,
  SORT_ORDER,
  SortOption,
} from './types';

/** Display options only. An owning view decides whether and where to persist them. */
export class TaskViewCustomizerState {
  readonly selectedSort = signal<SortOption>(DEFAULT_OPTIONS.sort);
  readonly selectedGroup = signal<GroupOption>(DEFAULT_OPTIONS.group);
  readonly selectedFilter = signal<FilterOption>(DEFAULT_OPTIONS.filter);
  readonly collapsedGroupIds = signal<string[]>([]);
  readonly availableGroupOptions = computed(() => OPTIONS.group.list);
  readonly isCustomized = computed(() =>
    [
      this.selectedSort().type,
      this.selectedGroup().type,
      this.selectedFilter().type,
    ].some((type) => type !== null),
  );

  toggleGroupExpansion(groupId: string): void {
    this.collapsedGroupIds.update((ids) =>
      ids.includes(groupId) ? ids.filter((id) => id !== groupId) : [...ids, groupId],
    );
  }

  setSort(val: SortOption): void {
    const current = this.selectedSort();
    this.selectedSort.set(
      val.type && val.type === current.type
        ? {
            ...val,
            order: current.order === SORT_ORDER.ASC ? SORT_ORDER.DESC : SORT_ORDER.ASC,
          }
        : val,
    );
  }

  setGroup(val: GroupOption): void {
    this.selectedGroup.set(val);
  }

  setFilter(val: FilterOption): void {
    this.selectedFilter.set(val);
  }

  resetAll(): void {
    this.setSort(DEFAULT_OPTIONS.sort);
    this.setGroup(DEFAULT_OPTIONS.group);
    this.setFilter(DEFAULT_OPTIONS.filter);
  }
}
