import { EntityState } from '@ngrx/entity';
import { WorkContextType } from '../work-context/work-context.model';

export interface SectionUnsectionedOrderHint {
  /** Visible no-section task the removed task was dropped after; null = top. */
  afterTaskId: string | null;
  /** Ordered ordinary no-section ids seen after the drop (includes the task). */
  visibleTaskIds: string[];
  /** Raw planner day ids at drop time. A changed day invalidates the hint. */
  baseDayIds: string[];
  /** Stable merge key for concurrent hints and same-anchor ties. */
  createdAt: number;
  /**
   * Optional planner-order generation token at drop time. A normal no-section
   * reorder writes a new token even when it restores the old day order, so
   * hints from before that user action cannot revive.
   */
  baseOrderToken?: string;
}

export interface Section {
  id: string;
  contextId: string;
  contextType: WorkContextType;
  title: string;
  isExpanded?: boolean;
  taskIds: string[];
  /** Per-task return positions for Tomorrow's unsectioned projection. */
  unsectionedOrderHints?: Record<string, SectionUnsectionedOrderHint>;
}

export interface SectionState extends EntityState<Section> {
  ids: string[];
}
